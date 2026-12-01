# Search a GitHub repo's lines on desktop — design

An addendum to `2026-11-18-repo-search-design.md`, which searched local repos on desktop (`git grep`) and remote repos on
Android (files or the branch zip). This round brings search to the GitHub repos viewed on desktop without a local clone.

## Intent
In the desktop GitHub files pane, type a term and see which files of the commit being shown contain it and on which
lines, grouped by file; click a result to open the file at that line with the find bar holding the term. The same scope
(folders and file types, remembered per repo), caps and results as the local search.

## Goals
- A search toggle in the GitHub files pane (`modules/git/src/renderer/github/github-files.jsx`), as in the local pane.
- The search covers exactly the commit the pane is showing, never another.
- Results, scope rules and caps are the local search's (`git grep` with `GREP_CAPS`, the same pathspecs).
- Public repos work without a token; private ones use the GitHub token Work already holds.

## Non-goals
- Azure DevOps repos on desktop (desktop shows no Azure DevOps repos).
- Changes to Android's search or to the local desktop search's behaviour.
- Regex, replace, other branches, history.

## Constraints (checked)
- The desktop window cannot download a branch zip: `codeload.github.com` (where the zipball redirects) answers with
  `access-control-allow-origin: https://render.githubusercontent.com`; `api.github.com` allows any origin.
- The main process already runs git for local repos; its runner takes per-call `env` and `timeout` (`git.cjs` `git()`).

## Approach (chosen with the user)
A shallow clone per repo in the main process, searched with the existing `git grep` code. Considered and rejected: the
Android loader with the zip moved to the main process (new binary IPC, re-downloads per commit); API file fetches only
(slow, rate-limited, cannot cover a large repo).

## Design

### Main process: `modules/git/src/main/github-search.cjs`
- One clone per repo at `<userData>/github-search/<owner>__<repo>/` (owner and repo names checked against GitHub's
  allowed characters; anything else is refused).
- `git:githubGrep(fullName, sha, token, query, options)` → `{ results, capped }` (the local search's shape):
  1. No clone yet: `git init -q` in the folder.
  2. Clone not at `sha` (`git rev-parse HEAD`): `git fetch --depth 1 --no-tags https://github.com/<owner>/<repo>.git <sha>`
     then `git checkout -q --detach FETCH_HEAD`. A clone already at `sha` fetches nothing.
  3. Search it with `grepWorktree` (below).
  - Fetch timeout 10 minutes; checkout and grep use the usual timeouts.
- The remote URL comes from `remoteFor(fullName)` (default `https://github.com/<owner>/<repo>.git`), injectable so the
  tests fetch from a local bare repo (with `uploadpack.allowReachableSHA1InWant` on, as GitHub allows fetching by sha).
- The token reaches git only through the environment (`GIT_CONFIG_COUNT=1`, `GIT_CONFIG_KEY_0=http.extraHeader`,
  `GIT_CONFIG_VALUE_0=Authorization: Bearer <token>`): never in arguments, `.git/config` or logs, never stored. No token
  → no header (public repos).
- Calls on the same clone run one at a time (a lock per folder, as `withRepoLock`).
- A failed init or fetch on a clone with no checked-out commit removes the folder, so the next search starts clean; a
  clone that had a commit keeps it (offline repeats still search the old commit only when it is the one asked for).
- `pruneGithubSearch({ olderThanDays: 30 })` at startup removes clones whose folder was last used over 30 days ago
  (the folder's mtime is touched on each search).

### Shared grep: `grepWorktree(git, dir, query, options)` in `git-files.cjs`
- The body of today's `git:grep` handler, moved into a function; `git:grep` calls it after its worktree check, unchanged.

### Renderer
- `RepoSearchPanel` (`repo-search-panel.jsx`) takes `search(query, opts)` and a `scopeId` instead of an adapter and a
  worktree; the local files pane passes its `adapter.grep(...)` call and `repo.path`, as today's behaviour.
- `git-adapter.js` and the preload gain `githubGrep(fullName, sha, token, query, options)`.
- `github-files.jsx`: a search toggle beside the file tree; the panel's `search` calls `githubGrep` with the repo, the
  shown commit's sha and Work's token; `scopeId` is `github:<owner/repo>`. A result opens the file in the pane's
  `TextPreview` with `line`, `findQuery` and `findToken`, as the local pane does.
- First search on a repo shows "Downloading <repo> for searching…"; afterwards "Searching…".

### Errors
- Fetch refused (private repo without a token, no access, not found) or offline with no clone at that commit: "Couldn't
  download <repo> to search it." in the panel; the reason goes to the log.
- Grep errors: the local search's handling.

## Testing
- Main-process integration tests against a local bare repo (`file://` remote, no network): first search fetches and
  finds; same sha again fetches nothing; a new sha moves the clone; the token header reaches git through the
  environment and not the arguments; a failed fetch removes a fresh clone; pruning removes only old clones; bad repo
  names are refused.
- The existing `git:grep` tests pass unchanged after the move.
- Component tests: the generalised `RepoSearchPanel` (search function and scope id); the GitHub pane's toggle runs
  `githubGrep` with the shown sha, and a result opens the file at its line with the find bar on the term.
- Full desktop and git-module suites, the git integration tests.

## My calls (please check)
- One clone per repo (not per branch); 30-day cleanup by last use; 10-minute fetch timeout.
- The search runs at the commit the pane shows (fetched by sha), as the original spec's anti-goal requires.
