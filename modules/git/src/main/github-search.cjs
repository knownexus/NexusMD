'use strict';

// A shallow clone per GitHub repo, kept under the app's data folder, searched with the local search's git grep
// (grepWorktree). The clone is fetched at the commit the GitHub pane shows, so results always match what is on screen.
// The token reaches git only through GIT_CONFIG_* environment variables: never in arguments, config or logs.
const fs = require('node:fs');
const path = require('node:path');
const { moduleLogger, ignored } = require('@nexusmd/main-kit/logging');
const { grepWorktree } = require('./git-files.cjs');

const modLog = moduleLogger('git');
const NAME = /^[A-Za-z0-9_.-]+$/;
const SHA = /^[0-9a-f]{7,64}$/;
const FETCH_TIMEOUT_MS = 600000;
const DAY_MS = 24 * 3600 * 1000;
const defaultRemote = (fullName) => `https://github.com/${fullName}.git`;

// '<owner>/<repo>' → '<owner>__<repo>', the clone's folder; anything that is not a plain GitHub name is refused.
function folderName(fullName) {
  const parts = typeof fullName === 'string' ? fullName.split('/') : [];
  if (parts.length !== 2 || parts.some(p => !NAME.test(p) || p === '.' || p === '..')) {
    throw new Error(`${String(fullName)} is not a GitHub repository name`);
  }
  return `${parts[0]}__${parts[1]}`;
}

// Scoped to github.com, so a mirror set up with url.<x>.insteadOf never receives the token.
const tokenEnv = (token) => (token
  ? { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.https://github.com/.extraHeader', GIT_CONFIG_VALUE_0: `Authorization: Bearer ${token}` }
  : null);
// The downloaded tree is not the user's own: none of their hooks run on it (an empty hooks folder), and checkout does not
// try to download LFS files (it has no credentials; the pointer files are searched as they are).
const NO_HOOKS = '.no-hooks';

function createGithubSearch({ git, cacheDir, remoteFor = defaultRemote, now = Date.now }) {
  // folder → the last call on it: calls on one clone run one after the other.
  const locks = new Map();
  const locked = (key, fn) => {
    const next = (locks.get(key) || Promise.resolve()).catch(ignored(modLog, 'an earlier search of this repo failed; this one goes ahead')).then(fn);
    locks.set(key, next);
    return next;
  };

  const noHooks = path.join(cacheDir, NO_HOOKS);
  // One git call on a clone, with no user hooks; a rejection (a timeout, git not starting) comes back as a failure
  // like a non-zero exit, so the cleanup and the message below apply to it too.
  async function run(dir, args, opts = {}) {
    fs.mkdirSync(noHooks, { recursive: true });
    try {
      return await git(dir, args, { ...opts, extraConfig: ['-c', `core.hooksPath=${noHooks}`] });
    } catch (err) {
      modLog.warn('git did not finish for a GitHub search clone', { command: args[0], reason: err?.message });
      return { code: -1, stdout: '', stderr: String(err?.message || err) };
    }
  }

  async function headOf(dir) {
    const r = await run(dir, ['rev-parse', '--verify', '-q', 'HEAD']);
    return r.code === 0 ? r.stdout.trim() : null;
  }

  async function ensureAt(fullName, dir, sha, token) {
    const failed = (reason) => {
      modLog.warn('a GitHub repo could not be downloaded for searching', { repo: fullName, sha, reason: String(reason || '').split(token || '\0').join('***') });
      return new Error(`Couldn't download ${fullName} to search it.`);
    };
    const fresh = !fs.existsSync(path.join(dir, '.git'));
    if (fresh) {
      fs.mkdirSync(dir, { recursive: true });
      const init = await run(dir, ['init', '-q', '--template=']);
      if (init.code !== 0) { fs.rmSync(dir, { recursive: true, force: true }); throw failed(init.stderr); }
    }
    const head = fresh ? null : await headOf(dir);
    if (head && head.startsWith(sha)) return;
    const fetched = await run(dir, ['fetch', '--depth', '1', '--no-tags', remoteFor(fullName), sha], { env: tokenEnv(token), timeout: FETCH_TIMEOUT_MS });
    // A fetch that fails leaves a clone that had a commit as it was (offline, it still answers for that commit).
    if (fetched.code !== 0) {
      if (!head) fs.rmSync(dir, { recursive: true, force: true });
      throw failed(fetched.stderr);
    }
    // A checkout that fails may have changed some files: the clone is removed rather than searched half-changed.
    const checkedOut = await run(dir, ['checkout', '-q', '-f', '--detach', 'FETCH_HEAD'], { env: { GIT_LFS_SKIP_SMUDGE: '1' }, timeout: FETCH_TIMEOUT_MS });
    if (checkedOut.code !== 0) {
      fs.rmSync(dir, { recursive: true, force: true });
      throw failed(checkedOut.stderr);
    }
  }

  return {
    /** Search `fullName` at `sha` (fetched into its clone first when needed). → the local search's { results, capped }. */
    async grep(fullName, sha, token, query, options) {
      const name = folderName(fullName);
      if (typeof sha !== 'string' || !SHA.test(sha)) throw new Error(`${String(sha)} is not a commit`);
      const dir = path.join(cacheDir, name);
      return locked(name, async () => {
        await ensureAt(fullName, dir, sha, token);
        const t = new Date(now());
        fs.utimesSync(dir, t, t);
        return grepWorktree(git, dir, query, options);
      });
    },
    /** Remove clones not searched for `olderThanDays` days. → the folder names removed. */
    async prune({ olderThanDays = 30 } = {}) {
      if (!fs.existsSync(cacheDir)) return [];
      const removed = [];
      for (const entry of fs.readdirSync(cacheDir, { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.name === NO_HOOKS) continue;
        const dir = path.join(cacheDir, entry.name);
        if (now() - fs.statSync(dir).mtimeMs <= olderThanDays * DAY_MS) continue;
        await locked(entry.name, async () => fs.rmSync(dir, { recursive: true, force: true }));
        removed.push(entry.name);
      }
      return removed;
    },
  };
}

module.exports = { createGithubSearch };
