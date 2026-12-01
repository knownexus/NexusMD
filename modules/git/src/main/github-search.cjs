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

const tokenEnv = (token) => (token
  ? { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.extraHeader', GIT_CONFIG_VALUE_0: `Authorization: Bearer ${token}` }
  : null);

function createGithubSearch({ git, cacheDir, remoteFor = defaultRemote, now = Date.now }) {
  // folder → the last call on it: calls on one clone run one after the other.
  const locks = new Map();
  const locked = (key, fn) => {
    const next = (locks.get(key) || Promise.resolve()).catch(ignored(modLog, 'an earlier search of this repo failed; this one goes ahead')).then(fn);
    locks.set(key, next);
    return next;
  };

  async function headOf(dir) {
    const r = await git(dir, ['rev-parse', '--verify', '-q', 'HEAD']);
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
      const init = await git(dir, ['init', '-q']);
      if (init.code !== 0) { fs.rmSync(dir, { recursive: true, force: true }); throw failed(init.stderr); }
    }
    const head = fresh ? null : await headOf(dir);
    if (head && head.startsWith(sha)) return;
    const fetched = await git(dir, ['fetch', '--depth', '1', '--no-tags', remoteFor(fullName), sha], { env: tokenEnv(token), timeout: FETCH_TIMEOUT_MS });
    const checkedOut = fetched.code === 0 ? await git(dir, ['checkout', '-q', '--detach', 'FETCH_HEAD']) : null;
    if (fetched.code !== 0 || checkedOut.code !== 0) {
      if (!head) fs.rmSync(dir, { recursive: true, force: true });
      throw failed((checkedOut || fetched).stderr);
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
        if (!entry.isDirectory()) continue;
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
