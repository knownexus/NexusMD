# Tabs for Git Files Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Several files open as tabs while reading git files: VS Code-style temporary tabs in desktop Git Workspace (Local Files and GitHub tabs), chips over the Android Repos file viewer.

**Architecture:** A pure tab model in `@nexusmd/core` (open / reuse / temporary / keep / close / switch / evict, plus per-tab state) used by both platforms. On desktop, the shared `FileExplorer` keeps a tab set per `viewKey` beside its existing per-view memory, draws the tab row, and hands the current tab's state to each pane's preview. On Android, `GitView` keeps a set per repo and branch, draws a chip strip in `FileViewer`, and rewrites (not pushes) history on a chip switch.

**Tech Stack:** React 18, Vitest 4 + Testing Library, Playwright (desktop e2e), Capacitor (Android web layer only, no native code).

**Spec:** `docs/superpowers/specs/2026-12-05-git-file-tabs-design.md`

## Global Constraints

- **Limits:** desktop at most 12 tabs per `viewKey`; Android at most 8 chips per repo+branch. Over the limit, the least recently used tab that is not current goes (on desktop, a kept tab; the temporary one is replaced, never evicted).
- **Lifetime:** session only. No storage writes.
- **Desktop keys** (focus in the tree, preview or tab row): Ctrl+Tab / Ctrl+Shift+Tab next / previous; Ctrl+W closes the current tab. Middle-click closes a tab.
- **Temporary → kept:**
  - double-click on the tab or the tree row;
  - user scroll or text selection in the preview;
  - opening find;
  - changing the view;
  - Enter on the picked row.
  - Restoring a scroll is never a user scroll.
- **Tab switch is not a pick:** no `onPick` (no Recent entry). The tree selection follows, and the folders above open.
- **Labels:** the file name; when two open tabs share a name, `name — folder/`.
- **Accessibility:** the row and the strip are `role="tablist"` with `role="tab"` items and `aria-selected`; temporary tabs carry `data-temporary`.
- **Copy:**
  - Android line in the folder list: `Open files (n)`.
  - Desktop note in a tab whose file left the list: `This file is no longer here.`

## Review Focus

1. **Arrow-key browsing in the tree:** focus moves without picking, so it must not create tabs. Only Enter / Space / click pick (Task 2 test `arrow keys do not open tabs`).
2. **A Dashboard shortcut while a temporary tab shows another file:** the seed replaces the temporary tab and shows the seeded file (Task 2 test `a seed opens its file in a tab`).
3. **A pull or branch switch removes the current tab's file:** the tab stays and shows the note; the others still switch (Task 2 test `a tab whose file is gone says so`).
4. **Android Back right after a chip switch:** leaves the viewer in one step, to the shown file's folder (Task 6 test `back after switching chips goes to the folder`).
5. **Restored scroll must not keep a temporary tab:** switching to a temporary tab and back keeps it temporary (Task 3 test `restoring the scroll keeps a temporary tab temporary`).

---

### Task 1: Core tab model

**Files:**
- Create: `packages/core/src/modules/git/file-tabs.js`, `packages/core/src/modules/git/file-tabs.test.js`
- Modify: `packages/core/src/modules/git/index.js` (re-export), `packages/core/src/index.js` (export list near line 160), `packages/core/tests/public-api.test.js` (names)

**Interfaces — Produces** (all pure; `state = { tabs: Tab[], current: string|null, clock: number }`, `Tab = { path, temporary, used, view: string|null, scrollTop: number, find: { open, query, matchCase } | null, jump: object|null, gone: boolean }`):
- `emptyTabs() -> state`
- `openTab(state, path, { temporary = true, limit, view = null }) -> state`:
  - already open: becomes current (stays as it was, temporary or kept);
  - else, when `temporary` and a temporary tab exists: that tab is replaced in place by the new path (state reset);
  - else: a new tab is inserted right of the current one.
  - Over `limit`, the least recently `used` kept tab that is not current is dropped.
  - `used` is set to `++clock`.
- `keepTab(state, path) -> state` (`temporary: false`)
- `switchTab(state, path) -> state` (current + used)
- `stepTab(state, dir /* 1 | -1 */) -> state` (wraps)
- `closeTab(state, path) -> state`: when the current tab closes, the right neighbour becomes current, else the left, else `null`.
- `patchTab(state, path, patch) -> state`
- `markGone(state, presentPaths /* Set */) -> state` (`gone` for paths not present)
- `tabLabels(tabs) -> Map<path, label>`

- [ ] **Step 1: Write the failing tests** — one `it` each, with these exact expectations:
  - opening a, then b (both temporary): `tabs.map(t => t.path)` is `['b']`. Keep b, then open c: `['b', 'c']` with c temporary.
  - reopening an open path neither adds nor reorders.
  - a non-temporary open of an open temporary path keeps it temporary (only `keepTab` keeps).
  - closing the current middle tab of `[a, b, c]` makes c current; closing c then makes b current; closing the last leaves `current: null`.
  - with limit 3 and kept `[a, b, c]` (c current), opening d (non-temporary) drops whichever of a and b was used least recently.
  - `stepTab` wraps both ways.
  - `tabLabels` for `src/a.js`, `test/a.js`, `b.js` is `{ 'src/a.js': 'a.js — src/', 'test/a.js': 'a.js — test/', 'b.js': 'b.js' }`.
  - `markGone` flags only the missing path.
- [ ] **Step 2: Run** `npx vitest run --project core file-tabs` → FAIL (module not found).
- [ ] **Step 3: Implement** `file-tabs.js` as specified; export it, and add the names to `public-api.test.js`.
- [ ] **Step 4: Run** `npx vitest run --project core` → PASS.
- [ ] **Step 5: Commit** `feat(core): a tab model for files being read`

### Task 2: Desktop: the tab row in FileExplorer

**Files:**
- Modify: `modules/git/src/renderer/file-explorer.jsx`, `modules/git/src/renderer/file-explorer.test.jsx`, Git Workspace stylesheet (`modules/git/src/renderer/*.css`, the one holding `.nx-gw-fx-*`)

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - `views` memory gains `tabs` (a Task 1 state), so `viewOf(key).tabs` defaults to `emptyTabs()`. `seedExplorerView` opens `selected` with `openTab(…, { temporary: true })` into the kept tabs.
  - New `FileExplorer` prop `tabLimit = 12`.
  - `preview(path, tab, update)` — the call gains `tab` (the current Tab) and `update(patch, { user: boolean })`. `update` patches the tab and, when `user` is true, keeps it (temporary → kept). Callers that ignore the extra arguments keep working.
  - `pick(path)` (tree click, Enter / Space, pins, search) calls `onPick`, opens the folders above, and `openTab(temporary)`.
  - A double-click on a file row does `openTab` + `keepTab` before the existing `onOpen`.
  - Enter on the picked row does `keepTab` before `onOpen`.
  - A tab click → `switchTab`: no `onPick`, folders above opened, `selected` follows.
  - Middle-click or × → `closeTab`.
  - Keys on the section: Ctrl+Tab / Ctrl+Shift+Tab → `stepTab`; Ctrl+W → `closeTab(current)`.
  - When `files` change → `markGone(new Set(files))`. A gone current tab shows `This file is no longer here.` instead of `preview()`.
  - The empty state ("Pick a file…") shows when there is no current tab.
  - New prop `tabMark(path) -> ReactNode | null`, drawn after the tab's label. `files-pane.jsx` passes the same change mark its `RowName` draws in the tree. The GitHub tab passes none.

- [ ] **Step 1: Write the failing tests** (`file-explorer.test.jsx`, using the existing `show()`):
  - `picking opens a temporary tab that the next pick replaces`: click README.md, then src/util.js → one tab, `util.js`, with `data-temporary`.
  - `double-click keeps a tab`: double-click README.md, then click util.js → tabs `['README.md', 'util.js']`.
  - `an open file switches to its tab, and a tab click is not a pick`: keep two tabs; click the README.md tab → preview of README.md, tree row selected; `onPick` was not called for the tab click.
  - `closing the current tab shows its right neighbour, then the left`.
  - `Ctrl+Tab and Ctrl+Shift+Tab cycle; Ctrl+W closes`.
  - `arrow keys do not open tabs`: ArrowDown through rows → no tab.
  - `a seed opens its file in a tab`: a temporary tab on README.md; `seedExplorerView('k', { open: ['docs'], selected: 'docs/guide.md' })` → the current tab is guide.md (the temporary one replaced).
  - `a tab whose file is gone says so`: rerender with `files` without util.js → its tab shows `This file is no longer here.`; switching to README.md works.
  - `tabs are remembered per view key`: switch `viewKey` k → j → k, and the tabs come back.
  - `labels name the folder when two tabs share a name`.
  - `twelve tabs at most`.
  - `a tab shows the mark tabMark gives it`.
- [ ] **Step 2: Run** `npx vitest run --project git file-explorer` → FAIL.
- [ ] **Step 3: Implement** the tab state (from `viewOf(viewKey).tabs`, saved with `keep`) and a `FileTabs` row component (in the same file) above `previewHead`. Style it with the existing tokens; temporary tabs are italic.
- [ ] **Step 4: Run** `npx vitest run --project git` → PASS (existing explorer, files-pane and github-files tests unchanged).
- [ ] **Step 5: Commit** `feat(git): tabs over the file being read, temporary until kept`

### Task 3: Desktop: per-tab view, scroll and find in the previews

**Files:**
- Modify:
  - `modules/git/src/renderer/file-preview.jsx` (`TextPreview`)
  - `modules/git/src/renderer/files-pane.jsx`: `LocalPreview` and the `preview` / `fileViews` code near lines 161–340
  - `modules/git/src/renderer/github/github-files.jsx`: `preview` and the Markdown source/preview choice (`mdView`, near lines 82–100)
- Test: `modules/git/src/renderer/file-preview.test.jsx` (create if absent), `files-pane.test.jsx`, `github-files.test.jsx` (the existing test files beside them)

**Interfaces:**
- Consumes: Task 2's `preview(path, tab, update)`.
- Produces:
  - `TextPreview` new props:
    - `keptState: { scrollTop, find } | null` — restored after the text loads;
    - `onKeep(state, { user })` — called (throttled about 200 ms) on scroll and on find changes; `user: true` only for user-made changes: scroll events after the restore, a text selection, find opened;
    - `onUserAct()` — optional; text selection, if not covered by `onKeep`.
  - `LocalPreview`: `view` comes from `tab.view ?? <the view key's last view>`; `onView(v)` → `update({ view: v }, { user: true })`. `fileViews` stays only as the "last view" default for new tabs.
  - `jump`: a search result is stored on the tab (`update({ jump })`) instead of the pane's `jump` state.
  - GitHub tab: the Markdown source/preview choice is moved to `tab.view` the same way.

- [ ] **Step 1: Write the failing tests:**
  - `restores scroll and find per tab`: two tabs; scroll the first to 300 and open find "foo"; switch away and back → `scrollTop` 300 and the find bar shows "foo".
  - `restoring the scroll keeps a temporary tab temporary`: temporary tab with a kept `scrollTop` 300; switch away and back → still `data-temporary`.
  - `a user scroll keeps a temporary tab`: scroll in a temporary tab → `data-temporary` gone.
  - `each tab keeps its own view`: README.md in Preview, a changed file in Diff; switch between them → each in its own view.
  - `a new tab starts in the last view used`.
  - `a search result opens at its line in a tab`.
- [ ] **Step 2: Run** `npx vitest run --project git file-preview files-pane github-files` → FAIL.
- [ ] **Step 3: Implement** as specified. `TextPreview` sets `scrollTop` from `keptState` once the text is drawn, inside a flag that the scroll handler ignores.
- [ ] **Step 4: Run** `npx vitest run --project git` → PASS.
- [ ] **Step 5: Commit** `feat(git): each tab keeps its view, place and find`

### Task 4: Desktop e2e: a shortcut opens its file in a tab

**Files:**
- Modify: `apps/desktop/e2e/dashboard-shortcuts.spec.js` (the first test, after the `guide.md` step)

- [ ] **Step 1: Add the steps:**
  1. pick `README.md` in the tree, which makes guide.md's tab temporary again or replaces it;
  2. go to the Dashboard;
  3. click `tile('guide.md')`;
  4. expect `win.getByRole('tab', { name: /guide\.md/ })` to have `aria-selected` `true`, and `win.getByText('the guide')` to be visible.
- [ ] **Step 2: Run** `npm -w apps/desktop run e2e -- e2e/dashboard-shortcuts.spec.js` (xvfb on Linux) → PASS. With Tasks 2–3 in place it is expected to pass; if it fails, debug before going on.
- [ ] **Step 3: Commit** `test(desktop e2e): a Dashboard shortcut opens its file in a tab`

### Task 5: Android: open files and the chip strip

**Files:**
- Modify: `apps/app/src/git-view.jsx` (`GitView` near line 156, `FileViewer` near line 63), the app's git view styles, `apps/app/src/git-view.test.jsx`

**Interfaces:**
- Consumes: Task 1 (`openTab(…, { temporary: false, limit: 8 })`, `switchTab`, `closeTab`, `patchTab`, `tabLabels`).
- Produces:
  - In `GitView`: `const openSets = useRef(new Map())` keyed `${repo.id}|${branch}`, holding a Task 1 state for the session.
  - Opening a file (folder row, search result, shortcut target) → `openTab`.
  - `FileViewer` gets:
    - `tabs` and `current`;
    - `onSwitch(path)` and `onClose(path)`;
    - `kept` (the tab's `{ scrollTop, wrap, raw, find }`) and `onKeep(patch)`.
  - A text cache (`Map` path → text, per set) so a switch does not fetch again.
  - The folder list shows `Open files (n)` when the set for this repo+branch is not empty; tapping it opens its current file.
  - A change of repo or branch shows that repo+branch's own set.

- [ ] **Step 1: Write the failing tests** (`git-view.test.jsx`, with its existing helpers):
  - `opening a second file adds a chip; tapping a chip switches without fetching again` (the backend `getFile` call count stays the same);
  - `an open file reopens its chip rather than adding one`;
  - `closing a chip shows the neighbour`;
  - `Back keeps the open files and the folder offers them again` (`Open files (2)`);
  - `each chip keeps its wrap and place`;
  - `another branch has its own open files`;
  - `eight chips at most`.
- [ ] **Step 2: Run** `npx vitest run --project app git-view` → FAIL.
- [ ] **Step 3: Implement** the strip as a `role="tablist"` row of chips (name, × button `aria-label="Close <name>"`) at the top of `FileViewer`, scrolling sideways, in the app's existing chip style.
- [ ] **Step 4: Run** `npx vitest run --project app` → PASS.
- [ ] **Step 5: Commit** `feat(app): several files open as chips in the repo viewer`

### Task 6: Android: chip switches and the back gesture

**Files:**
- Modify: `apps/app/src/git-layers.js`, `apps/app/src/git-layers.test.js`, `apps/app/src/git-view.jsx`, `apps/app/src/git-view.test.jsx`

**Interfaces:**
- Produces:
  - `historyAction(entry, next, { chipSwitch = false } = {})`: `'replace'` when `chipSwitch` and both layers have a file in the same repo, else as today.
  - In `GitView`:
    - a chip switch moves with `{ chipSwitch: true }`;
    - closing the last chip calls `history.back()` (acts like Back);
    - `Open files (n)` moves with a push;
    - on `popstate`, a layer whose `file` is not in the open set is treated as its folder (`file: null`, replace).

- [ ] **Step 1: Write the failing tests:**
  - `git-layers.test.js`: `historyAction` with `chipSwitch` between two file layers is `'replace'`; without it, `'push'`.
  - `git-view.test.jsx`:
    - `back after switching chips goes to the folder`: open a.md, open b.md (two chips), tap the a.md chip, Back → the folder list (history length did not grow with the switch).
    - `closing the last chip goes back`.
    - `a history entry for a closed chip lands on its folder`.
- [ ] **Step 2: Run** `npx vitest run --project app git-layers git-view` → FAIL.
- [ ] **Step 3: Implement** as specified.
- [ ] **Step 4: Run** `npx vitest run --project app` → PASS.
- [ ] **Step 5: Commit** `feat(app): switching chips is not a step back; Back still leaves the viewer`

### Task 7: Whole-suite check

- [ ] **Step 1:** `npm test` → all pass.
- [ ] **Step 2:** `npm -w apps/desktop run e2e -- e2e/dashboard-shortcuts.spec.js e2e/open-with.spec.js` → pass.
- [ ] **Step 3:** Manual check, noted in the PR:
  - desktop: tabs while browsing a real repository (temporary italics, keep by double-click, Ctrl+Tab, Diff per tab);
  - Android, on a phone with the debug APK: chips, Back.
