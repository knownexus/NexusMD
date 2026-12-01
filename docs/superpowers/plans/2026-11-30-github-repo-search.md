# GitHub Repo Search on Desktop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The desktop GitHub files pane can search the lines of the shown commit's files, with the local search's scope, caps and results.

**Architecture:** The main process keeps one shallow clone per GitHub repo under `<userData>/github-search/`, fetched at the shown sha, and searches it with the `git grep` code the local search uses (moved into `grepWorktree`). A new `git:githubGrep` IPC carries repo, sha, token, query and scope; the token reaches git only through `GIT_CONFIG_*` environment variables. In the renderer, `RepoSearchPanel` takes a `search` function so the local and GitHub panes share it; Work's `work.github` capability gains a `token()` getter.

**Tech Stack:** Electron main (CommonJS), React, Vitest (node and jsdom), git.

**Spec:** `docs/superpowers/specs/2026-11-30-github-repo-search-design.md`

## Global Constraints

- Clone folder: `<userData>/github-search/<owner>__<repo>/`; owner and repo must match `^[A-Za-z0-9_.-]+$` (and not be `.` or `..`), else refused.
- Fetch: `git fetch --depth 1 --no-tags <remote> <sha>` then `git checkout -q --detach FETCH_HEAD`; sha must match `^[0-9a-f]{7,64}$`.
- Token only via env: `GIT_CONFIG_COUNT=1`, `GIT_CONFIG_KEY_0=http.extraHeader`, `GIT_CONFIG_VALUE_0=Authorization: Bearer <token>`; no token → no header.
- Fetch timeout 600000 ms. Prune clones whose folder mtime is older than 30 days.
- Results shape and caps are the local search's (`GREP_CAPS`, `{ results: [{ path, matches: [{ line, text, start, end }] }], capped }`).
- Panel copy: first search "Downloading <repo> for searching…", then "Searching…"; failure "Couldn't download <repo> to search it."

## Review Focus

1. A repo or sha with odd characters (`../x`, `a b`, `--upload-pack=x`) → refused before any git runs; nothing outside `github-search/` is created (Task 2 test).
2. The token never appears in git's argument list, the clone's `.git/config`, or a thrown error message (Task 2 test).
3. A fetch that fails on a fresh clone leaves no folder; one that fails on a clone already at another commit keeps it and reports the failure (Task 2 test).
4. Two searches on the same repo at once → run one after the other, both answer (Task 2 test).
5. Switching branch in the pane, then clicking a result → the file opens on the shown branch at that line (Task 5 test).

---

### Task 1: Move the grep into `grepWorktree`

**Files:**
- Modify: `modules/git/src/main/git-files.cjs:156-196` (the `git:grep` handler body)
- Test: `modules/git/src/main/git.grep.integration.test.js` (unchanged; it guards the move), plus one direct test appended

**Interfaces:**
- Produces: `grepWorktree(git, dir, query, options) → Promise<{ results, capped }>`, exported from `git-files.cjs` (`module.exports` gains it).

- [ ] **Step 1: Add a direct test of `grepWorktree` (fails: not exported)**

Append to `git.grep.integration.test.js`:

```js
describe('grepWorktree', () => {
  it('searches a folder that is not a registered worktree, with the same results', async () => {
    const { grepWorktree } = await import('./git-files.cjs')
    const { createGitRunner } = await import('./git.cjs')
    const git = createGitRunner()
    const r = await grepWorktree(git, repo.path, 'foo', { folders: ['src'], extensions: ['cs'] })
    expect(r.results.map(x => x.path).sort()).toEqual(['src/a.cs', 'src/many.cs', 'src/new.cs'])
  })
})
```

If `git.cjs` has no exported `createGitRunner`, export the existing inner `git` runner factory as `createGitRunner(deps = {})` returning the same `git(cwd, args, opts)` function `register` builds (move the runner construction out of `register` into that factory and have `register` call it). Keep `register`'s behaviour identical.

- [ ] **Step 2: Run to verify it fails**

Run: `cd modules/git && npx vitest run src/main/git.grep.integration.test.js`
Expected: FAIL on the new test (`grepWorktree is not a function` or `createGitRunner is not a function`); the existing grep tests pass.

- [ ] **Step 3: Move the body**

In `git-files.cjs`, above `registerFiles`:

```js
// Searches the lines of `dir`'s tracked and untracked (not ignored) text files for `query`, as plain text.
// → { results: [{ path, matches: [{ line, text, start, end }] }], capped }, one match per matching line (the first
// occurrence), with the caps in GREP_CAPS. The query follows -e and the pathspecs follow --, so neither is an option.
async function grepWorktree(git, dir, query, options) {
  // (the current handler body from `const { matchCase = false, folders = [], extensions = [] } = options || {};`
  //  to `return { results: results.filter(x => x.matches.length), capped };`, with `wt` renamed to `dir`)
}
```

and the handler becomes:

```js
  handle('git:grep', async (_e, repo, wt, registered, query, options) => {
    await requireExactWorktree(repo, wt, registered);
    return grepWorktree(git, wt, query, options);
  });
```

Export: `module.exports = { ..., grepWorktree }`.

- [ ] **Step 4: Run to verify all grep tests pass**

Run: `cd modules/git && npx vitest run src/main/git.grep.integration.test.js src/main/git.integration.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add modules/git/src/main/git-files.cjs modules/git/src/main/git.cjs modules/git/src/main/git.grep.integration.test.js
git commit -m "refactor(git): grepWorktree searches any folder; git:grep uses it"
```

---

### Task 2: The GitHub search clone (`github-search.cjs`) and `git:githubGrep`

**Files:**
- Create: `modules/git/src/main/github-search.cjs`
- Create: `modules/git/src/main/github-search.integration.test.js`
- Modify: `modules/git/src/main/git.cjs` (`register` registers it with `deps.githubCacheDir`, `deps.remoteFor`), `modules/git/src/main/index.cjs` (passes `githubCacheDir`, prunes at startup), `modules/git/app.manifest.json` (`"githubGrep": { "invoke": "git:githubGrep" }` after `grep`), `modules/git/src/renderer/git-adapter.js` (`githubGrep(fullName, sha, token, query, options)`), `packages/core/src/adapters/index.js` (IGitAdapter gains `githubGrep`; check its contract test `grep -rn IGitAdapter packages/core/tests` and add the method there too)

**Interfaces:**
- Consumes: Task 1 `grepWorktree(git, dir, query, options)`; `createGitRunner`.
- Produces:
  - `createGithubSearch({ git, cacheDir, remoteFor = defaultRemote, now = Date.now })` → `{ grep(fullName, sha, token, query, options) → Promise<{ results, capped }>, prune({ olderThanDays = 30 }) → Promise<string[]> (removed folder names) }`
  - IPC `git:githubGrep(fullName, sha, token, query, options)`; renderer `gitAdapter.githubGrep(...)`.

- [ ] **Step 1: Write the failing integration tests**

```js
// modules/git/src/main/github-search.integration.test.js
// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { execFileSync } from 'child_process'
import { createGitRunner } from './git.cjs'
import { createGithubSearch } from './github-search.cjs'

let root, bare, cache, shaA, shaB
const saved = { global: process.env.GIT_CONFIG_GLOBAL, nosystem: process.env.GIT_CONFIG_NOSYSTEM }
const run = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim()

beforeAll(() => {
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'nexusmd-ghs-')))
  const globalConfig = path.join(root, 'gitconfig')
  fs.writeFileSync(globalConfig, '[user]\n\tname = Test\n\temail = test@example.invalid\n[core]\n\tautocrlf = false\n')
  process.env.GIT_CONFIG_GLOBAL = globalConfig
  process.env.GIT_CONFIG_NOSYSTEM = '1'
  const work = path.join(root, 'work')
  fs.mkdirSync(path.join(work, 'src'), { recursive: true })
  run(work, 'init', '-b', 'main')
  fs.writeFileSync(path.join(work, 'src/a.cs'), 'one\nfoo bar\n')
  run(work, 'add', '.'); run(work, 'commit', '-m', 'A')
  shaA = run(work, 'rev-parse', 'HEAD')
  fs.writeFileSync(path.join(work, 'src/b.cs'), 'second foo\n')
  run(work, 'add', '.'); run(work, 'commit', '-m', 'B')
  shaB = run(work, 'rev-parse', 'HEAD')
  bare = path.join(root, 'remote.git')
  run(root, 'clone', '--bare', '-q', work, bare)
  run(bare, 'config', 'uploadpack.allowReachableSHA1InWant', 'true')
  cache = path.join(root, 'cache')
})

afterAll(() => {
  if (saved.global === undefined) delete process.env.GIT_CONFIG_GLOBAL; else process.env.GIT_CONFIG_GLOBAL = saved.global
  if (saved.nosystem === undefined) delete process.env.GIT_CONFIG_NOSYSTEM; else process.env.GIT_CONFIG_NOSYSTEM = saved.nosystem
  fs.rmSync(root, { recursive: true, force: true })
})

const searcher = (extra = {}) => {
  const calls = []
  const real = createGitRunner()
  const git = (cwd, args, opts = {}) => { calls.push({ cwd, args, env: opts.env || null }); return real(cwd, args, opts) }
  const s = createGithubSearch({ git, cacheDir: cache, remoteFor: () => `file://${bare}`, ...extra })
  return { s, calls }
}
const paths = r => r.results.map(x => x.path).sort()

describe('github search clone', () => {
  it('fetches the asked commit on the first search and finds its lines', async () => {
    const { s } = searcher()
    expect(paths(await s.grep('acme/web', shaA, null, 'foo', {}))).toEqual(['src/a.cs'])
    expect(fs.existsSync(path.join(cache, 'acme__web', '.git'))).toBe(true)
  })

  it('fetches nothing when the clone is already at that commit', async () => {
    const { s, calls } = searcher()
    await s.grep('acme/web', shaA, null, 'foo', {})
    expect(calls.some(c => c.args[0] === 'fetch')).toBe(false)
  })

  it('moves to another commit when asked, and searches that one', async () => {
    const { s } = searcher()
    expect(paths(await s.grep('acme/web', shaB, null, 'foo', {}))).toEqual(['src/a.cs', 'src/b.cs'])
    expect(paths(await s.grep('acme/web', shaA, null, 'foo', {}))).toEqual(['src/a.cs'])
  })

  it('hands the token to git through the environment only', async () => {
    const { s, calls } = searcher()
    await s.grep('acme/tok', shaA, 'SECRET-T', 'foo', {})
    const fetch = calls.find(c => c.args[0] === 'fetch')
    expect(fetch.env).toMatchObject({ GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.extraHeader', GIT_CONFIG_VALUE_0: 'Authorization: Bearer SECRET-T' })
    expect(calls.flatMap(c => c.args).join(' ')).not.toContain('SECRET-T')
    expect(fs.readFileSync(path.join(cache, 'acme__tok', '.git', 'config'), 'utf8')).not.toContain('SECRET-T')
  })

  it('leaves no folder behind when the first fetch fails, and keeps a clone that had a commit', async () => {
    const bad = createGithubSearch({ git: createGitRunner(), cacheDir: cache, remoteFor: () => `file://${path.join(root, 'missing.git')}` })
    await expect(bad.grep('acme/gone', shaA, 'SECRET-T', 'foo', {})).rejects.toThrow(/Couldn't download acme\/gone/)
    await bad.grep('acme/gone', shaA, 'SECRET-T', 'foo', {}).catch(e => expect(String(e.message)).not.toContain('SECRET-T'))
    expect(fs.existsSync(path.join(cache, 'acme__gone'))).toBe(false)
    const { s } = searcher()
    await s.grep('acme/kept', shaA, null, 'foo', {})
    const broken = createGithubSearch({ git: createGitRunner(), cacheDir: cache, remoteFor: () => `file://${path.join(root, 'missing.git')}` })
    await expect(broken.grep('acme/kept', shaB, null, 'foo', {})).rejects.toThrow(/Couldn't download acme\/kept/)
    expect(fs.existsSync(path.join(cache, 'acme__kept', '.git'))).toBe(true)
  })

  it('refuses odd repo names and shas before running git', async () => {
    const { s, calls } = searcher()
    for (const [name, sha] of [['../x/y', shaA], ['acme/a b', shaA], ['acme', shaA], ['acme/web', '--upload-pack=x'], ['acme/..', shaA]]) {
      await expect(s.grep(name, sha, null, 'foo', {})).rejects.toThrow(/not a GitHub repository|not a commit/)
    }
    expect(calls).toEqual([])
    expect(fs.readdirSync(root).filter(f => !['gitconfig', 'work', 'remote.git', 'cache', 'missing.git'].includes(f))).toEqual([])
  })

  it('runs two searches on the same repo one after the other', async () => {
    const { s } = searcher()
    const [a, b] = await Promise.all([s.grep('acme/web', shaB, null, 'second', {}), s.grep('acme/web', shaA, null, 'foo', {})])
    expect(paths(a)).toEqual(['src/b.cs'])
    expect(paths(b)).toEqual(['src/a.cs'])
  })

  it('prunes clones not used for 30 days, and only those', async () => {
    const { s } = searcher()
    await s.grep('acme/old', shaA, null, 'foo', {})
    await s.grep('acme/new', shaA, null, 'foo', {})
    const past = new Date(Date.now() - 31 * 24 * 3600 * 1000)
    fs.utimesSync(path.join(cache, 'acme__old'), past, past)
    expect(await s.prune({ olderThanDays: 30 })).toContain('acme__old')
    expect(fs.existsSync(path.join(cache, 'acme__old'))).toBe(false)
    expect(fs.existsSync(path.join(cache, 'acme__new'))).toBe(true)
  })
})
```

- [ ] **Step 2: Run to verify they fail**

Run: `cd modules/git && npx vitest run src/main/github-search.integration.test.js`
Expected: FAIL — cannot find `./github-search.cjs`

- [ ] **Step 3: Implement `github-search.cjs`**

```js
'use strict';

// A shallow clone per GitHub repo, kept under the app's data folder, searched with the local search's git grep
// (grepWorktree). The clone is fetched at the commit the GitHub pane shows, so results always match what is on screen.
// The token reaches git only through GIT_CONFIG_* environment variables: never in arguments, config or logs.
const fs = require('node:fs');
const path = require('node:path');
const { grepWorktree } = require('./git-files.cjs');

const NAME = /^[A-Za-z0-9_.-]+$/;
const SHA = /^[0-9a-f]{7,64}$/;
const FETCH_TIMEOUT_MS = 600000;
const DAY_MS = 24 * 3600 * 1000;
const defaultRemote = (fullName) => `https://github.com/${fullName}.git`;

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
  const locks = new Map(); // folder -> the promise of the last call on it
  const locked = (key, fn) => {
    const next = (locks.get(key) || Promise.resolve()).catch(() => {}).then(fn);
    locks.set(key, next);
    return next;
  };

  async function headOf(dir) {
    const r = await git(dir, ['rev-parse', '--verify', '-q', 'HEAD']);
    return r.code === 0 ? r.stdout.trim() : null;
  }

  async function ensureAt(fullName, dir, sha, token) {
    const fresh = !fs.existsSync(path.join(dir, '.git'));
    if (fresh) {
      fs.mkdirSync(dir, { recursive: true });
      const init = await git(dir, ['init', '-q']);
      if (init.code !== 0) { fs.rmSync(dir, { recursive: true, force: true }); throw new Error(`Couldn't download ${fullName} to search it.`); }
    }
    const head = fresh ? null : await headOf(dir);
    if (head && head.startsWith(sha)) return;
    const fetched = await git(dir, ['fetch', '--depth', '1', '--no-tags', remoteFor(fullName), sha], { env: tokenEnv(token), timeout: FETCH_TIMEOUT_MS });
    const checkedOut = fetched.code === 0 ? await git(dir, ['checkout', '-q', '--detach', 'FETCH_HEAD']) : null;
    if (fetched.code !== 0 || checkedOut.code !== 0) {
      if (!head) fs.rmSync(dir, { recursive: true, force: true });
      const log = globalThis.log?.scope ? globalThis.log.scope('github-search') : console;
      const reason = String((checkedOut || fetched).stderr || '').split(token || '\0').join('***');
      log.warn(`fetch of ${fullName} at ${sha} failed`, reason);
      throw new Error(`Couldn't download ${fullName} to search it.`);
    }
  }

  return {
    grep(fullName, sha, token, query, options) {
      const name = folderName(fullName);
      if (typeof sha !== 'string' || !SHA.test(sha)) return Promise.reject(new Error(`${String(sha)} is not a commit`));
      const dir = path.join(cacheDir, name);
      return locked(name, async () => {
        await ensureAt(fullName, dir, sha, token);
        const t = new Date(now());
        fs.utimesSync(dir, t, t);
        return grepWorktree(git, dir, query, options);
      });
    },
    async prune({ olderThanDays = 30 } = {}) {
      if (!fs.existsSync(cacheDir)) return [];
      const removed = [];
      for (const entry of fs.readdirSync(cacheDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const dir = path.join(cacheDir, entry.name);
        if (now() - fs.statSync(dir).mtimeMs > olderThanDays * DAY_MS) {
          await locked(entry.name, async () => fs.rmSync(dir, { recursive: true, force: true }));
          removed.push(entry.name);
        }
      }
      return removed;
    },
  };
}

module.exports = { createGithubSearch };
```

If the logging guard (`apps/desktop/electron/logging-guard.test.js`) flags a catch here, log through a `log` object (`const log = { warn: (...a) => ... }`) as `apps/desktop/electron/tray-host.cjs` does; `log.warn(...)` is recognised, `logger().warn(...)` is not.

- [ ] **Step 4: Run to verify they pass**

Run: `cd modules/git && npx vitest run src/main/github-search.integration.test.js`
Expected: PASS (8 tests)

- [ ] **Step 5: Wire the IPC, manifest, adapter and contract**

In `git.cjs` `register`, after `registerFiles(...)`:

```js
  // Searching GitHub repos viewed without a local clone (github-search.cjs): a shallow clone per repo in the app's data.
  if (deps.githubCacheDir) {
    const githubSearch = createGithubSearch({ git, cacheDir: deps.githubCacheDir, ...(deps.remoteFor ? { remoteFor: deps.remoteFor } : {}) });
    handle('git:githubGrep', (_e, fullName, sha, token, query, options) => githubSearch.grep(fullName, sha, token, query, options));
    githubSearch.prune({ olderThanDays: 30 }).catch(e => logger?.scope?.('github-search')?.warn?.('pruning old search clones failed', e));
  }
```

(with `const { createGithubSearch } = require('./github-search.cjs');` at the top). In `index.cjs`:

```js
const path = require('node:path');
...
  const { app } = require('electron');
  const processes = gitIpc.register(ipcMain, { githubCacheDir: path.join(app.getPath('userData'), 'github-search') });
```

`app.manifest.json`: add `"githubGrep": { "invoke": "git:githubGrep" },` after the `"grep"` line. `git-adapter.js`: add

```js
  githubGrep(fullName, sha, token, query, options) { return api().githubGrep(fullName, sha, token, query, options) },
```

after `grep`. `packages/core/src/adapters/index.js`: add `githubGrep` to IGitAdapter's method list in the same style as `grep`; update any contract test listing IGitAdapter methods.

- [ ] **Step 6: Run the git module and core suites**

Run: `cd modules/git && npx vitest run` then `cd ../../packages/core && npx vitest run`
Expected: PASS (the manifest test checks the new channel's shape)

- [ ] **Step 7: Commit**

```bash
git add modules/git/src/main/github-search.cjs modules/git/src/main/github-search.integration.test.js modules/git/src/main/git.cjs modules/git/src/main/index.cjs modules/git/app.manifest.json modules/git/src/renderer/git-adapter.js packages/core/src/adapters/index.js packages/core/tests
git commit -m "feat(git): search a GitHub repo through a shallow clone at the shown commit"
```

---

### Task 3: Work's `work.github` gives the token

**Files:**
- Modify: `modules/work/src/renderer/work-provider.jsx:84-92`
- Modify: `modules/git/src/renderer/github/use-github.js:46` (returned object gains `token`)
- Test: `modules/work/src/renderer/work-provider.test.jsx`, `modules/git/src/renderer/github/use-github.test.jsx`

**Interfaces:**
- Produces: `caps.call('work.github').token() → string | null` (the configured GitHub PAT, read when called); `useGithub(host)` result gains `token: () => string | null`.

- [ ] **Step 1: Failing tests**

In `work-provider.test.jsx`, inside `describe('what it offers other apps', ...)` (it uses `saveGithubConfig` and `mount()`), add:

```js
  it('hands the GitHub token over when asked, and keeps it off the object', () => {
    saveGithubConfig({ pat: 'ghp_test', repos: ['acme/web'] })
    mount()
    const gh = capabilities.call('work.github')
    expect(Object.values(gh)).not.toContain('ghp_test')
    expect(gh.token()).toBe('ghp_test')
  })
```

In `use-github.test.jsx`, find the test whose fake capability returns `{ repos, http }` (search `caps.call` / `work.github`), add `token: () => 't0'` to that fake's return value, and add `expect(result.current.token()).toBe('t0')` (or the file's own way of reading the hook's result) after its existing assertions.

- [ ] **Step 2: Run to verify failure**

Run: `cd modules/work && npx vitest run src/renderer/work-provider.test.jsx` and `cd ../git && npx vitest run src/renderer/github/use-github.test.jsx`
Expected: FAIL (`g.token is not a function`, `result.token is not a function`)

- [ ] **Step 3: Implement**

`work-provider.jsx`, in the returned object of `caps.provide('work.github', ...)`:

```js
          // The token itself, for git (searching a repo through a clone). Read when asked, never kept on the object.
          token: () => getGithubConfig().pat || null,
```

`use-github.js`: return `{ repos: github.repos, client, token: () => github.token?.() ?? null, cached: ..., refreshKey }`.

- [ ] **Step 4: Run to verify pass**

Same commands. Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add modules/work/src/renderer/work-provider.jsx modules/work/src/renderer/work-provider.test.jsx modules/git/src/renderer/github/use-github.js modules/git/src/renderer/github/use-github.test.jsx
git commit -m "feat(work): the work.github capability gives the token when asked"
```

---

### Task 4: `RepoSearchPanel` takes a search function

**Files:**
- Modify: `modules/git/src/renderer/repo-search-panel.jsx`, `modules/git/src/renderer/files-pane.jsx:329-330`
- Test: `modules/git/src/renderer/repo-search-panel.test.jsx` (exists? `ls`; create if not)

**Interfaces:**
- Produces: `RepoSearchPanel({ search, scopeId, onOpen, firstNote = null })` — `search(query, { matchCase, folders, extensions }) → Promise<{ results, capped }>`; scope stored under `git_search_scope:<scopeId>`; `firstNote` is the status text shown instead of "Searching…" until the first search finishes.

- [ ] **Step 1: Failing tests**

```js
// modules/git/src/renderer/repo-search-panel.test.jsx (append, or create with these imports)
import React from 'react'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { RepoSearchPanel } from './repo-search-panel.jsx'

afterEach(() => { cleanup(); localStorage.clear() })
const open = () => fireEvent.click(screen.getByRole('button', { name: /Search in files/ }))
const type = (label, v) => fireEvent.change(screen.getByLabelText(label), { target: { value: v } })

describe('RepoSearchPanel with a search function', () => {
  it('calls search with the query and scope, and lists what comes back', async () => {
    const search = vi.fn(async () => ({ results: [{ path: 'src/a.cs', matches: [{ line: 2, text: 'foo bar', start: 0, end: 3 }] }], capped: false }))
    const onOpen = vi.fn()
    render(<RepoSearchPanel search={search} scopeId="github:acme/web" onOpen={onOpen} />)
    open(); type('Folders', 'src'); type('File types', 'cs'); type('Search text', 'foo')
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    expect(search).toHaveBeenCalledWith('foo', { matchCase: false, folders: ['src'], extensions: ['cs'] })
    fireEvent.click(await screen.findByRole('button', { name: /2\s*foo bar/ }))
    expect(onOpen).toHaveBeenCalledWith('src/a.cs', 2, 'foo')
  })

  it('keeps the scope per scope id', () => {
    render(<RepoSearchPanel search={vi.fn()} scopeId="github:acme/web" />)
    open(); type('Folders', 'docs')
    expect(JSON.parse(localStorage.getItem('git_search_scope:github:acme/web')).folders).toBe('docs')
  })

  it('shows the first note until the first search ends, then "Searching…"', async () => {
    let finish
    const search = vi.fn(() => new Promise(r => { finish = r }))
    render(<RepoSearchPanel search={search} scopeId="x" firstNote="Downloading acme/web for searching…" />)
    open(); type('Search text', 'foo'); fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    expect(screen.getByRole('status').textContent).toBe('Downloading acme/web for searching…')
    finish({ results: [], capped: false })
    await screen.findByText('No matches')
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    expect(screen.getByRole('status').textContent).toBe('Searching…')
  })

  it('shows a failed search as the error it carries', async () => {
    render(<RepoSearchPanel search={vi.fn(async () => { throw new Error("Couldn't download acme/web to search it.") })} scopeId="x" />)
    open(); type('Search text', 'foo'); fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    expect((await screen.findByRole('alert')).textContent).toContain("Couldn't download acme/web to search it.")
  })
})
```

- [ ] **Step 2: Run to verify failure**

Run: `cd modules/git && npx vitest run src/renderer/repo-search-panel.test.jsx`
Expected: FAIL (the panel still calls `adapter.grep`)

- [ ] **Step 3: Implement**

In `repo-search-panel.jsx`: `scopeKey = id => \`git_search_scope:${id}\``; `readScope(scopeId)` / `writeScope(scopeId, scope)`; signature `RepoSearchPanel({ search, scopeId, onOpen, firstNote = null })`; in `go()` replace the `adapter.grep(...)` call with `search(q, { matchCase, folders: parseFolders(scope.folders), extensions: normaliseExtensions(scope.extensions) })`; add `const [searched, setSearched] = React.useState(false)` set true when a search settles (either branch), and render `{state.status === 'searching' && <div className="nx-gw-fx-note" role="status">{!searched && firstNote ? firstNote : 'Searching…'}</div>}`. Update the doc comment: "Searches with `search(query, opts)` … The scope is remembered per `scopeId`."

In `files-pane.jsx` line 329-330:

```jsx
            <RepoSearchPanel key={viewKey} scopeId={repo?.path}
              search={(q, opts) => adapter.grep(repo, worktreePath, registered, q, opts)}
              onOpen={(path, line, query) => { setView('file'); setJump({ path, line: { line }, query, token: Date.now() }); pick(path) }} />
```

(`scopeId={repo?.path}` keeps every saved local scope where it was: the old key was `git_search_scope:${repo.path}`.)

- [ ] **Step 4: Run to verify pass**

Run: `cd modules/git && npx vitest run src/renderer/repo-search-panel.test.jsx src/renderer/files-pane.test.jsx`
Expected: PASS (run `ls src/renderer | grep files-pane` first; if its test asserts `adapter.grep` was called, it still is, through `search`)

- [ ] **Step 5: Commit**

```bash
git add modules/git/src/renderer/repo-search-panel.jsx modules/git/src/renderer/repo-search-panel.test.jsx modules/git/src/renderer/files-pane.jsx
git commit -m "refactor(git): the repo search panel takes a search function and a scope id"
```

---

### Task 5: Search in the GitHub files pane

**Files:**
- Modify: `modules/git/src/renderer/github/github-files.jsx` (props `getToken`; `pins` with `RepoSearchPanel`; a `jump` state passed into `TextPreview`)
- Modify: `modules/git/src/renderer/github/github-repo-pane.jsx:120,154-155` (prop `getToken`, passed to `GithubFiles`), `modules/git/src/renderer/github/github-tab.jsx:155` (passes `getToken={github?.token}`)
- Test: `modules/git/src/renderer/github/github-files.test.jsx`

**Interfaces:**
- Consumes: Task 2 `gitAdapter.githubGrep`; Task 3 `useGithub().token`; Task 4 `RepoSearchPanel({ search, scopeId, onOpen, firstNote })`.
- Produces: `GithubFiles({ ..., getToken = () => null, search = null })` — `search` defaults to `(q, opts) => gitAdapter.githubGrep(repo, sha, getToken(), q, opts)` (the prop exists for tests).

- [ ] **Step 1: Failing tests**

Append to `github-files.test.jsx` (it mocks `getGithubFile` and has `clientWith()` for the tree, whose `TREE` holds `src/b.js` and `a.js`):

```js
describe('GithubFiles search', () => {
  it('searches the shown commit and opens a result at its line with the find bar on the term', async () => {
    getGithubFile.mockResolvedValue({ text: 'one\nfoo bar\n', reason: null, url: 'https://github.com/x' })
    const search = vi.fn(async () => ({ results: [{ path: 'src/b.js', matches: [{ line: 2, text: 'foo bar', start: 0, end: 3 }] }], capped: false }))
    render(<GithubFiles repo="acme/web" client={clientWith()} branch="main" sha="abc1234" search={search} />)
    fireEvent.click(await screen.findByRole('button', { name: /Search in files/ }))
    fireEvent.change(screen.getByLabelText('Search text'), { target: { value: 'foo' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    expect(search).toHaveBeenCalledWith('foo', { matchCase: false, folders: [], extensions: [] })
    fireEvent.click(await screen.findByRole('button', { name: /2\s*foo bar/ }))
    await waitFor(() => expect(screen.getByLabelText('Find in file').value).toBe('foo'))
    expect(getGithubFile).toHaveBeenCalledWith(expect.anything(), 'acme/web', { path: 'src/b.js', ref: 'main' })
  })

  it('the default search asks git for the shown sha with the token', async () => {
    const githubGrep = vi.fn(async () => ({ results: [], capped: false }))
    vi.stubGlobal('electronAPI', { git: { githubGrep } })
    render(<GithubFiles repo="acme/web" client={clientWith()} branch="main" sha="abc1234" getToken={() => 'tok'} />)
    fireEvent.click(await screen.findByRole('button', { name: /Search in files/ }))
    fireEvent.change(screen.getByLabelText('Search text'), { target: { value: 'foo' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    await screen.findByText('No matches')
    expect(githubGrep).toHaveBeenCalledWith('acme/web', 'abc1234', 'tok', 'foo', { matchCase: false, folders: [], extensions: [] })
  })

  it('offers no search before the shown commit is known', async () => {
    render(<GithubFiles repo="acme/web" client={clientWith()} branch="main" sha="" />)
    await screen.findAllByRole('treeitem')
    expect(screen.queryByRole('button', { name: /Search in files/ })).toBeNull()
  })
})
```

Add `waitFor` to the file's `@testing-library/react` import.

- [ ] **Step 2: Run to verify failure**

Run: `cd modules/git && npx vitest run src/renderer/github/github-files.test.jsx`
Expected: FAIL (no "Search in files" button in the GitHub pane)

- [ ] **Step 3: Implement**

`github-files.jsx`:
- imports: `import { RepoSearchPanel } from '../repo-search-panel.jsx'` and `import { gitAdapter } from '../git-adapter.js'`.
- props: add `getToken = () => null, search = null`.
- state: `const [jump, setJump] = React.useState(null)` (`{ path, line, query, token }`).
- `const runSearch = search || ((q, opts) => gitAdapter.githubGrep(repo, sha, getToken(), q, opts))`.
- `TextPreview` in `preview(path)` gains `line={jump?.path === path ? { line: jump.line } : null} findQuery={jump?.path === path ? jump.query : null} findToken={jump?.path === path ? jump.token : null}`.
- `FileExplorer` gains:

```jsx
        pins={({ pick }) => (
          <RepoSearchPanel key={`github:${repo}@${sha || branch}`} scopeId={`github:${repo}`} search={runSearch}
            firstNote={`Downloading ${repo} for searching…`}
            onOpen={(path, line, query) => { setJump({ path, line, query, token: Date.now() }); pick(path) }} />
        )}
```

The search is offered only with a sha (`sha ? <RepoSearchPanel …/> : null`), since it searches exactly the shown commit.

`github-repo-pane.jsx`: add `getToken = () => null` to the props and pass `getToken` into `GithubFiles` alongside `branches`. `github-tab.jsx` line 155: add `getToken={github?.token}` to `<GithubRepoPane …>`.

- [ ] **Step 4: Run to verify pass**

Run: `cd modules/git && npx vitest run src/renderer/github`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add modules/git/src/renderer/github/github-files.jsx modules/git/src/renderer/github/github-files.test.jsx modules/git/src/renderer/github/github-repo-pane.jsx modules/git/src/renderer/github/github-tab.jsx
git commit -m "feat(git): search the lines of a GitHub repo in its files pane"
```

---

### Task 6: Full verification and a real fetch

**Files:** none new.

- [ ] **Step 1: Run every affected suite**

- `cd modules/git && npx vitest run` (includes `*.integration.test.js`; if the root config splits git integration into project `git-integration`, also run `npx vitest run --project git-integration` from the repo root)
- `cd modules/work && npx vitest run`
- `cd packages/core && npx vitest run`
- `cd apps/desktop && npx vitest run` (logging guard included)

Expected: all PASS.

- [ ] **Step 2: One real fetch against GitHub (public repo, no token)**

```bash
node -e "
const { createGitRunner } = require('./modules/git/src/main/git.cjs');
const { createGithubSearch } = require('./modules/git/src/main/github-search.cjs');
const os = require('os'), path = require('path'), fs = require('fs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ghs-real-'));
const s = createGithubSearch({ git: createGitRunner(), cacheDir: dir });
s.grep('octocat/Hello-World', '7fd1a60b01f91b314f59955a4e4d4e80d8edf11d', null, 'Hello', {}).then(r => { console.log(JSON.stringify(r)); fs.rmSync(dir, { recursive: true, force: true }) }, e => { console.error(e.message); process.exit(1) });
"
```

Expected: a result for `README` line 1. This confirms fetching by sha works against GitHub itself.

- [ ] **Step 3: Commit anything the runs required** (only if Step 1 forced a fix; each fix with its failing test first)
