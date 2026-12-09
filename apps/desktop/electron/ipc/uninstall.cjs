'use strict';

// "Uninstall NexusMD…" in Desktop settings. Works out how this copy was installed and removes it
// the way that install is removed:
//
//   rpm        pkexec dnf remove (the system's password prompt); on cancel, nothing changes
//   appimage   deletes the AppImage and the menu entries made for it
//   nsis       starts the Windows uninstaller, which takes over
//   portable   deletes the exe once NexusMD has exited
//
// Settings and data are deleted only when asked, and only after NexusMD has exited, so nothing it
// writes while quitting brings the folder back. On Linux the nexusmd:// handler that the app set
// with xdg-settings is taken out of mimeapps.list. Everything outside is injected for tests.

const path = require('path');

const SCHEME = 'nexusmd';
const NOT_INSTALLED = 'This copy of NexusMD was not installed in a way it can uninstall.';

const { moduleLogger, ignore, ignored } = require('@nexusmd/main-kit/logging');
const modLog = moduleLogger('core').scope('uninstall');

// The Windows uninstaller is "Uninstall <productName>.exe" beside the exe; found by its pattern, as
// the product name differs between the real and the test installer.
async function detectInstall({ platform, env, execPath, listDir, rpmPackage }) {
  if (env.APPIMAGE) return { kind: 'appimage', target: env.APPIMAGE };
  if (platform === 'win32') {
    if (env.PORTABLE_EXECUTABLE_FILE) return { kind: 'portable', target: env.PORTABLE_EXECUTABLE_FILE };
    const dir = path.win32.dirname(execPath);
    const name = (listDir(dir) || []).find(n => /^Uninstall .+\.exe$/i.test(n));
    return name ? { kind: 'nsis', target: path.win32.join(dir, name) } : null;
  }
  if (platform === 'linux') {
    const pkg = await rpmPackage(execPath);
    return pkg ? { kind: 'rpm', target: pkg } : null;
  }
  return null;
}

function stripSchemeHandler(text, scheme) {
  const key = `x-scheme-handler/${scheme}`;
  return text.split('\n').filter(line => line.split('=')[0].trim() !== key).join('\n');
}

// On Linux the data has lived in both ~/.config/NexusMD and ~/.config/nexusmd. The second is only
// taken when the data folder is the default one: a run with --user-data-dir deletes just that folder.
function dataDirsFor({ platform, userData, appData }) {
  const dirs = [userData];
  if (platform === 'linux' && userData === path.join(appData, 'NexusMD')) dirs.push(path.join(appData, 'nexusmd'));
  return [...new Set(dirs)];
}

async function removeSchemeHandler(deps) {
  const file = path.join(deps.configHome, 'mimeapps.list');
  let text;
  try { text = await deps.readFile(file, 'utf8'); } catch (err) {
    if (err.code === 'ENOENT') return ignore(modLog, 'no mimeapps.list, so no nexusmd:// handler to remove', err);
    throw err;
  }
  const stripped = stripSchemeHandler(text, SCHEME);
  if (stripped !== text) await deps.writeFile(file, stripped);
}

// Waits for this process to exit, then deletes the paths. The package is already gone by then, so a
// helper that cannot start only leaves the data behind: logged, not a failed uninstall.
async function afterExitLinux(deps, paths) {
  if (!paths.length) return;
  const script = 'pid=$1; shift; while kill -0 "$pid" 2>/dev/null; do sleep 0.2; done; rm -rf -- "$@"';
  await deps.spawnDetached('/bin/sh', ['-c', script, 'sh', String(deps.pid), ...paths], { hide: true })
    .catch(err => modLog.warn('could not start deleting the data folder after exit', err));
}

// PowerShell reads the curly single quotes as quotes too, so each is doubled like '.
const psQuote = s => `'${String(s).replace(/['\u2018\u2019\u201A\u201B]/g, m => m + m)}'`;

// Waits for NexusMD and for the portable build's launcher (its parent, which then removes the unpacked
// copy from %TEMP% and holds the exe until it has), then deletes; the exe is retried for up to 30 s.
function afterExitWindows(deps, { files = [], dirs = [] }) {
  const ids = [deps.pid, deps.ppid].filter(Boolean).join(',');
  const script = [
    `Wait-Process -Id ${ids} -ErrorAction SilentlyContinue`,
    ...files.map(f => `for ($i = 0; $i -lt 60; $i++) { if (-not (Test-Path -LiteralPath ${psQuote(f)})) { break }; Remove-Item -LiteralPath ${psQuote(f)} -Force -ErrorAction SilentlyContinue; Start-Sleep -Milliseconds 500 }`),
    ...dirs.map(d => `Remove-Item -LiteralPath ${psQuote(d)} -Recurse -Force -ErrorAction SilentlyContinue`),
  ].join('; ');
  return deps.spawnDetached('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', script], { hide: true });
}

const failed = err => ({ ok: false, reason: 'failed', message: String(err?.message ?? err).trim() });

async function uninstall(install, { deleteData = false } = {}, deps) {
  const data = deleteData ? deps.dataDirs : [];
  switch (install?.kind) {
    case 'rpm': {
      const { code, stderr } = await deps.execFile('pkexec', ['dnf', 'remove', '-y', install.target]);
      // 126: the password prompt was dismissed; 127: not authorised.
      if (code === 126 || code === 127) return { ok: false, reason: 'cancelled' };
      if (code !== 0) return failed(stderr || `dnf exited with ${code}`);
      await removeSchemeHandler(deps).catch(ignored(modLog, 'removing the nexusmd:// handler from mimeapps.list', 'warn'));
      await afterExitLinux(deps, data);
      return { ok: true };
    }
    case 'appimage': {
      try {
        await deps.rm(install.target, { force: true });
      } catch (err) { modLog.warn('could not delete the AppImage', err); return failed(err); }
      const apps = path.join(deps.home, '.local', 'share', 'applications');
      const entries = await deps.readdir(apps).catch(err => { ignore(modLog, 'no menu entries folder to clean', err); return []; });
      for (const name of entries.filter(n => /nexusmd/i.test(n) && n.endsWith('.desktop'))) {
        await deps.rm(path.join(apps, name), { force: true }).catch(ignored(modLog, `removing the menu entry ${name}`, 'warn'));
      }
      await removeSchemeHandler(deps).catch(ignored(modLog, 'removing the nexusmd:// handler from mimeapps.list', 'warn'));
      await afterExitLinux(deps, data);
      return { ok: true };
    }
    case 'nsis':
      // Not hidden: Windows would apply a hidden show state to the uninstaller's first window.
      try { await deps.spawnDetached(install.target, deleteData ? ['--delete-app-data'] : [], { hide: false }); } catch (err) {
        modLog.warn('could not start the uninstaller', err);
        return failed(err);
      }
      return { ok: true };
    case 'portable':
      try { deps.app.setLoginItemSettings({ openAtLogin: false, path: install.target }); } catch (err) { ignore(modLog, 'turning off sign-in start', err, 'warn'); }
      try { deps.app.removeAsDefaultProtocolClient(SCHEME); } catch (err) { ignore(modLog, 'removing the nexusmd:// link', err, 'warn'); }
      try { await afterExitWindows(deps, { files: [install.target], dirs: data }); } catch (err) {
        modLog.warn('could not start deleting the portable copy', err);
        return failed(err);
      }
      return { ok: true };
    default:
      return { ok: false, reason: 'failed', message: NOT_INSTALLED };
  }
}

function realDeps(app) {
  const fs = require('fs');
  const { execFile, spawn } = require('child_process');
  return {
    execFile: (cmd, args) => new Promise(resolve => {
      execFile(cmd, args, (err, _stdout, stderr) => {
        if (!err) return resolve({ code: 0, stderr: '' });
        resolve({ code: typeof err.code === 'number' ? err.code : 1, stderr: String(stderr || err.message) });
      });
    }),
    // Resolves once the program has started, rejects when it cannot be (missing, blocked).
    spawnDetached: (cmd, args, { hide = true } = {}) => new Promise((resolve, reject) => {
      const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: hide });
      child.once('error', reject);
      child.once('spawn', () => { child.unref(); resolve(); });
    }),
    rm: (p, opts) => fs.promises.rm(p, opts),
    readFile: (p, enc) => fs.promises.readFile(p, enc),
    writeFile: (p, text) => fs.promises.writeFile(p, text),
    readdir: p => fs.promises.readdir(p),
    configHome: app.getPath('appData'),
    home: app.getPath('home'),
    dataDirs: dataDirsFor({ platform: process.platform, userData: app.getPath('userData'), appData: app.getPath('appData') }),
    pid: process.pid,
    ppid: process.ppid,
    app,
  };
}

function rpmPackage(execPath) {
  const { execFile } = require('child_process');
  return new Promise(resolve => {
    execFile('rpm', ['-qf', '--qf', '%{NAME}', execPath], (err, stdout) => resolve(err ? null : String(stdout).trim() || null));
  });
}

// detect/run/quit/defer are injectable for tests; in the app they come from `app`.
function register(ipcMain, {
  app = require('electron').app,
  detect,
  run,
  quit = () => app.quit(),
  defer = fn => setImmediate(fn),
} = {}) {
  let found;
  const getInstall = detect ?? (() => {
    found ??= detectInstall({
      platform: process.platform, env: process.env, execPath: process.execPath,
      listDir: dir => { try { return require('fs').readdirSync(dir); } catch (err) { ignore(modLog, 'reading the install folder', err); return []; } }, rpmPackage,
    }).catch(err => { modLog.warn('could not tell how NexusMD was installed', err); return null; });
    return found;
  });
  const doRun = run ?? ((install, opts) => uninstall(install, opts, realDeps(app)));

  ipcMain.handle('uninstall:kind', async () => (await getInstall())?.kind ?? null);
  ipcMain.handle('uninstall:run', async (_e, { deleteData = false } = {}) => {
    const install = await getInstall();
    if (!install) return { ok: false, reason: 'failed', message: NOT_INSTALLED };
    modLog.info('uninstalling', install.kind, { deleteData });
    const result = await doRun(install, { deleteData: !!deleteData }).catch(failed);
    if (result.ok) defer(quit);
    else modLog.warn('uninstall did not finish', result);
    return result;
  });
}

module.exports = { detectInstall, stripSchemeHandler, dataDirsFor, uninstall, register };
