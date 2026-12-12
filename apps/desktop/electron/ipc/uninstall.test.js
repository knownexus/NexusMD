// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { detectInstall, stripSchemeHandler, dataDirsFor, uninstall, register } = require('./uninstall.cjs')

const noRpm = async () => null

describe('detectInstall', () => {
  it('finds an AppImage from APPIMAGE, ahead of anything else', async () => {
    expect(await detectInstall({ platform: 'linux', env: { APPIMAGE: '/home/me/Apps/NexusMD.AppImage' }, execPath: '/tmp/.mount_x/nexusmd', listDir: () => [], rpmPackage: async () => 'NexusMD' }))
      .toEqual({ kind: 'appimage', target: '/home/me/Apps/NexusMD.AppImage' })
  })

  it('finds an rpm install from the package that owns the exe', async () => {
    const rpmPackage = vi.fn(async () => 'NexusMD')
    expect(await detectInstall({ platform: 'linux', env: {}, execPath: '/opt/NexusMD/nexusmd', listDir: () => [], rpmPackage }))
      .toEqual({ kind: 'rpm', target: 'NexusMD' })
    expect(rpmPackage).toHaveBeenCalledWith('/opt/NexusMD/nexusmd')
  })

  it('finds nothing on Linux when no package owns the exe (unpacked by hand, or dev)', async () => {
    expect(await detectInstall({ platform: 'linux', env: {}, execPath: '/home/me/NexusMD/nexusmd', listDir: () => [], rpmPackage: noRpm })).toBeNull()
    expect(await detectInstall({ platform: 'linux', env: {}, execPath: '/repo/node_modules/electron/dist/electron', listDir: () => [], rpmPackage: noRpm })).toBeNull()
  })

  it('finds the Windows portable build from PORTABLE_EXECUTABLE_FILE', async () => {
    expect(await detectInstall({ platform: 'win32', env: { PORTABLE_EXECUTABLE_FILE: 'D:\\Tools\\NexusMD 1.2.56.exe' }, execPath: 'C:\\Temp\\x\\NexusMD.exe', listDir: () => ['Uninstall NexusMD.exe'], rpmPackage: noRpm }))
      .toEqual({ kind: 'portable', target: 'D:\\Tools\\NexusMD 1.2.56.exe' })
  })

  it('finds the Windows installer from the uninstaller beside the exe', async () => {
    const dir = 'C:\\Program Files\\NexusMD'
    const listDir = vi.fn(() => ['NexusMD.exe', 'resources', 'Uninstall NexusMD.exe'])
    expect(await detectInstall({ platform: 'win32', env: {}, execPath: `${dir}\\NexusMD.exe`, listDir, rpmPackage: noRpm }))
      .toEqual({ kind: 'nsis', target: `${dir}\\Uninstall NexusMD.exe` })
    expect(listDir).toHaveBeenCalledWith(dir)
  })

  it('finds nothing on Windows without an uninstaller (dev), or on macOS', async () => {
    expect(await detectInstall({ platform: 'win32', env: {}, execPath: 'C:\\repo\\node_modules\\electron\\dist\\electron.exe', listDir: () => [], rpmPackage: noRpm })).toBeNull()
    expect(await detectInstall({ platform: 'darwin', env: {}, execPath: '/Applications/NexusMD.app/Contents/MacOS/NexusMD', listDir: () => ['Uninstall NexusMD.exe'], rpmPackage: noRpm })).toBeNull()
  })
})

describe('stripSchemeHandler', () => {
  it('drops only the nexusmd:// handler lines, leaving every other line as it was', () => {
    const text = [
      '[Default Applications]',
      'text/markdown=org.gnome.TextEditor.desktop',
      'x-scheme-handler/nexusmd=nexusmd.desktop',
      'x-scheme-handler/nexusmdx=other.desktop',
      '',
      '[Added Associations]',
      'x-scheme-handler/nexusmd=nexusmd.desktop;',
      'text/plain=org.gnome.TextEditor.desktop;',
      '',
    ].join('\n')
    expect(stripSchemeHandler(text, 'nexusmd')).toBe([
      '[Default Applications]',
      'text/markdown=org.gnome.TextEditor.desktop',
      'x-scheme-handler/nexusmdx=other.desktop',
      '',
      '[Added Associations]',
      'text/plain=org.gnome.TextEditor.desktop;',
      '',
    ].join('\n'))
  })

  it('leaves an empty file empty', () => {
    expect(stripSchemeHandler('', 'nexusmd')).toBe('')
  })
})

describe('dataDirsFor', () => {
  it('takes both Linux config folders when the data folder is the default one', () => {
    expect(dataDirsFor({ platform: 'linux', userData: '/home/me/.config/NexusMD', appData: '/home/me/.config' }))
      .toEqual(['/home/me/.config/NexusMD', '/home/me/.config/nexusmd'])
  })

  it('takes only the given folder when the app runs with --user-data-dir', () => {
    expect(dataDirsFor({ platform: 'linux', userData: '/tmp/scratch', appData: '/home/me/.config' })).toEqual(['/tmp/scratch'])
  })

  it('takes the one folder on Windows', () => {
    expect(dataDirsFor({ platform: 'win32', userData: 'C:\\Users\\me\\AppData\\Roaming\\NexusMD', appData: 'C:\\Users\\me\\AppData\\Roaming' }))
      .toEqual(['C:\\Users\\me\\AppData\\Roaming\\NexusMD'])
  })
})

function makeDeps(over = {}) {
  const files = { '/home/me/.config/mimeapps.list': '[Default Applications]\nx-scheme-handler/nexusmd=nexusmd.desktop\ntext/plain=a.desktop\n' }
  return {
    files,
    execFile: vi.fn(async () => ({ code: 0, stderr: '' })),
    spawnDetached: vi.fn(async () => {}),
    rm: vi.fn(async () => {}),
    readFile: vi.fn(async p => { if (p in files) return files[p]; const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e }),
    writeFile: vi.fn(async (p, t) => { files[p] = t }),
    readdir: vi.fn(async () => ['appimagekit_abc-nexusmd.desktop', 'org.gnome.TextEditor.desktop', 'NexusMD.desktop']),
    configHome: '/home/me/.config',
    home: '/home/me',
    dataDirs: ['/home/me/.config/NexusMD', '/home/me/.config/nexusmd'],
    pid: 4242,
    ppid: 4241,
    app: { setLoginItemSettings: vi.fn(), removeAsDefaultProtocolClient: vi.fn() },
    ...over,
  }
}

const rpm = { kind: 'rpm', target: 'NexusMD' }

describe('uninstall: rpm', () => {
  it('removes the package with dnf behind the password prompt', async () => {
    const deps = makeDeps()
    expect(await uninstall(rpm, { deleteData: false }, deps)).toEqual({ ok: true })
    expect(deps.execFile).toHaveBeenCalledWith('pkexec', ['dnf', 'remove', '-y', 'NexusMD'])
    expect(deps.files['/home/me/.config/mimeapps.list']).toBe('[Default Applications]\ntext/plain=a.desktop\n')
    expect(deps.spawnDetached).not.toHaveBeenCalled()
  })

  it.each([126, 127])('stays installed, deletes nothing and says cancelled when pkexec exits %i', async code => {
    const deps = makeDeps({ execFile: vi.fn(async () => ({ code, stderr: '' })) })
    expect(await uninstall(rpm, { deleteData: true }, deps)).toEqual({ ok: false, reason: 'cancelled' })
    expect(deps.rm).not.toHaveBeenCalled()
    expect(deps.spawnDetached).not.toHaveBeenCalled()
    expect(deps.writeFile).not.toHaveBeenCalled()
  })

  it('says failed, with dnf\'s message, on any other error', async () => {
    const deps = makeDeps({ execFile: vi.fn(async () => ({ code: 1, stderr: 'Error: no package matched\n' })) })
    expect(await uninstall(rpm, { deleteData: true }, deps)).toEqual({ ok: false, reason: 'failed', message: 'Error: no package matched' })
    expect(deps.spawnDetached).not.toHaveBeenCalled()
  })

  it('deletes both data folders after NexusMD has exited, when asked', async () => {
    const deps = makeDeps()
    await uninstall(rpm, { deleteData: true }, deps)
    const [cmd, args] = deps.spawnDetached.mock.calls[0]
    expect(cmd).toBe('/bin/sh')
    expect(args[0]).toBe('-c')
    expect(args[1]).toContain('kill -0')
    expect(args[1]).toContain('rm -rf --')
    expect(args.slice(2)).toEqual(['sh', '4242', '/home/me/.config/NexusMD', '/home/me/.config/nexusmd'])
  })

  it('copes with a missing mimeapps.list', async () => {
    const deps = makeDeps()
    delete deps.files['/home/me/.config/mimeapps.list']
    expect(await uninstall(rpm, { deleteData: false }, deps)).toEqual({ ok: true })
    expect(deps.writeFile).not.toHaveBeenCalled()
  })
})

describe('uninstall: AppImage', () => {
  const appimage = { kind: 'appimage', target: '/home/me/Apps/NexusMD.AppImage' }

  it('deletes the AppImage and its menu entries and the nexusmd:// handler, and keeps data by default', async () => {
    const deps = makeDeps()
    expect(await uninstall(appimage, { deleteData: false }, deps)).toEqual({ ok: true })
    const removed = deps.rm.mock.calls.map(c => c[0])
    expect(removed).toEqual([
      '/home/me/Apps/NexusMD.AppImage',
      '/home/me/.local/share/applications/appimagekit_abc-nexusmd.desktop',
      '/home/me/.local/share/applications/NexusMD.desktop',
    ])
    for (const c of deps.rm.mock.calls) expect(c[1]).toEqual({ force: true })
    expect(deps.files['/home/me/.config/mimeapps.list']).not.toContain('nexusmd')
    expect(deps.spawnDetached).not.toHaveBeenCalled()
  })

  it('deletes data after exit when asked', async () => {
    const deps = makeDeps()
    await uninstall(appimage, { deleteData: true }, deps)
    expect(deps.spawnDetached).toHaveBeenCalledTimes(1)
  })

  it('says failed when the AppImage cannot be deleted', async () => {
    const deps = makeDeps({ rm: vi.fn(async () => { throw new Error('EACCES: permission denied') }) })
    expect(await uninstall(appimage, { deleteData: true }, deps)).toEqual({ ok: false, reason: 'failed', message: 'EACCES: permission denied' })
    expect(deps.spawnDetached).not.toHaveBeenCalled()
  })
})

describe('uninstall: Windows installer', () => {
  const nsis = { kind: 'nsis', target: 'C:\\Program Files\\NexusMD\\Uninstall NexusMD.exe' }

  it('starts the uninstaller with its window showing, the path as one argument', async () => {
    const deps = makeDeps()
    expect(await uninstall(nsis, { deleteData: false }, deps)).toEqual({ ok: true })
    expect(deps.spawnDetached).toHaveBeenCalledWith('C:\\Program Files\\NexusMD\\Uninstall NexusMD.exe', [], { hide: false })
  })

  it('says failed, and does not quit, when the uninstaller cannot be started', async () => {
    const deps = makeDeps({ spawnDetached: vi.fn(async () => { throw new Error('spawn EACCES') }) })
    expect(await uninstall(nsis, { deleteData: false }, deps)).toEqual({ ok: false, reason: 'failed', message: 'spawn EACCES' })
  })

  it('asks the uninstaller to delete data when ticked', async () => {
    const deps = makeDeps()
    await uninstall(nsis, { deleteData: true }, deps)
    expect(deps.spawnDetached).toHaveBeenCalledWith('C:\\Program Files\\NexusMD\\Uninstall NexusMD.exe', ['--delete-app-data'], { hide: false })
  })
})

describe('uninstall: Windows portable', () => {
  const portable = { kind: 'portable', target: "D:\\Tools\\Phil's\\NexusMD 1.2.56.exe" }

  it('waits for the portable launcher too, and keeps trying to delete the exe until it is gone', async () => {
    const deps = makeDeps({ dataDirs: [] })
    await uninstall(portable, { deleteData: false }, deps)
    const [cmd, args, opts] = deps.spawnDetached.mock.calls[0]
    expect(cmd).toBe('powershell.exe')
    expect(opts).toEqual({ hide: true })
    const script = args.at(-1)
    expect(script).toContain('Wait-Process -Id 4242,4241')
    expect(script).toMatch(/for \(\$i = 0; \$i -lt 60; \$i\+\+\)/)
    expect(script).toContain("Test-Path -LiteralPath 'D:\\Tools\\Phil''s\\NexusMD 1.2.56.exe'")
  })

  it('quotes curly apostrophes, which PowerShell also reads as quotes', async () => {
    const deps = makeDeps({ dataDirs: [] })
    await uninstall({ kind: 'portable', target: 'C:\\Users\\O\u2019Brien\\NexusMD.exe' }, { deleteData: false }, deps)
    expect(deps.spawnDetached.mock.calls[0][1].at(-1)).toContain("'C:\\Users\\O\u2019\u2019Brien\\NexusMD.exe'")
  })

  it('says failed, and does not quit, when PowerShell cannot be started', async () => {
    const deps = makeDeps({ spawnDetached: vi.fn(async () => { throw new Error('spawn powershell.exe ENOENT') }) })
    expect(await uninstall(portable, { deleteData: false }, deps)).toEqual({ ok: false, reason: 'failed', message: 'spawn powershell.exe ENOENT' })
  })

  it('turns off sign-in start and the link, then deletes the exe (and data when asked) once NexusMD exits', async () => {
    const deps = makeDeps({ dataDirs: ['C:\\Users\\me\\AppData\\Roaming\\NexusMD'] })
    expect(await uninstall(portable, { deleteData: true }, deps)).toEqual({ ok: true })
    expect(deps.app.setLoginItemSettings).toHaveBeenCalledWith({ openAtLogin: false, path: portable.target })
    expect(deps.app.removeAsDefaultProtocolClient).toHaveBeenCalledWith('nexusmd')
    const [cmd, args] = deps.spawnDetached.mock.calls[0]
    expect(cmd).toBe('powershell.exe')
    const script = args[args.length - 1]
    expect(script).toContain("Remove-Item -LiteralPath 'D:\\Tools\\Phil''s\\NexusMD 1.2.56.exe' -Force")
    expect(script).toContain("Remove-Item -LiteralPath 'C:\\Users\\me\\AppData\\Roaming\\NexusMD' -Recurse -Force")
  })

  it('keeps data by default', async () => {
    const deps = makeDeps({ dataDirs: ['C:\\Users\\me\\AppData\\Roaming\\NexusMD'] })
    await uninstall(portable, { deleteData: false }, deps)
    expect(deps.spawnDetached.mock.calls[0][1].at(-1)).not.toContain('Roaming')
  })
})

describe('register', () => {
  function fakeIpc() {
    const handlers = {}
    return { handle: (c, fn) => { handlers[c] = fn }, invoke: (c, ...a) => handlers[c](null, ...a) }
  }

  it('reports the kind, and quits only after an uninstall that worked', async () => {
    const ipc = fakeIpc()
    const quit = vi.fn()
    let result = { ok: false, reason: 'cancelled' }
    register(ipc, { detect: async () => rpm, run: async () => result, quit, defer: fn => fn() })
    expect(await ipc.invoke('uninstall:kind')).toBe('rpm')
    expect(await ipc.invoke('uninstall:run', { deleteData: false })).toEqual({ ok: false, reason: 'cancelled' })
    expect(quit).not.toHaveBeenCalled()
    result = { ok: true }
    expect(await ipc.invoke('uninstall:run', { deleteData: false })).toEqual({ ok: true })
    expect(quit).toHaveBeenCalledTimes(1)
  })

  it('reports null when there is nothing to uninstall, and refuses to run', async () => {
    const ipc = fakeIpc()
    const run = vi.fn()
    register(ipc, { detect: async () => null, run, quit: vi.fn(), defer: fn => fn() })
    expect(await ipc.invoke('uninstall:kind')).toBeNull()
    expect(await ipc.invoke('uninstall:run', { deleteData: true })).toEqual({ ok: false, reason: 'failed', message: 'This copy of NexusMD was not installed in a way it can uninstall.' })
    expect(run).not.toHaveBeenCalled()
  })
})
