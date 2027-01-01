# Screen Tabs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A strip of tabs in the desktop app, one per open screen, where switching brings each screen back exactly as it was left.

**Architecture:** A pure tab model (`tabs.js`) replaces `view` + `visited` + `KEEP_ALIVE_VIEWS` in the shell. Every open screen that has been shown stays mounted in its own frame (scroll container, header slot, error boundary); only the current one is displayed. Screens learn they are hidden from the `active` prop. Tasks 2 to 7 make the screens safe to keep open, each harmless on its own; Task 8 turns the tabs on.

**Tech Stack:** React 18, Vitest + Testing Library, Playwright-Electron.

**Spec:** `docs/superpowers/specs/2027-01-01-screen-tabs-and-split-design.md` (delivery step 2: "Design: tabs", constraints 1 to 7, 9, 10). Side by side is step 3 and not in this plan.

## Global Constraints

- **No remounting.** Switching or reordering tabs never unmounts, moves or re-keys a screen. Frames render in first-shown order, never in tab order.
- **Apps may run in an older shell.** `SHELL_API` stays 5: no new `@nexusmd/ui` or `@nexusmd/shell-sdk` export, and no new ui file used by more than one app. Screens get what they need as props (`active = true`, `visible = active`) and window events.
- Web and Android render the same `packages/ui` screens without these props, and must behave as they do now.
- One tab per screen. Settings is a tab. No limit on tabs. A `BARE` install has no strip.
- Keys: Ctrl+PageUp / Ctrl+PageDown, wrapping at the ends. Ctrl+Tab and Ctrl+W stay with file tabs.
- Tabs are saved per profile on this computer (`getProfileKey('nexusmd.tabs')`) and not synced.
- Run tests from the repo root: `npx vitest run <paths>`. Never pass `--root`.

## Calls made in this plan

- **The strip is the window's top row**, holding the window buttons at its right; the screen's title and controls stay in the row below. Otherwise the window buttons would drop out of the corner. Its empty part drags the window.
- **New tabs open at the end of the strip.**
- **The × is hidden when the only tab is already the first sidebar screen,** since closing it would reopen it.
- **Settings keeps its tab and scroll, but its cards are rebuilt each time it is shown,** as today. Many read storage once, and the Confidential card would write old data back.
- **The close question says what really happens.** Unsaved edits in Documents tabs, the Editor and Git, and Dev Environment runs, live outside the screen and survive closing it; an unsaved JSON file, a running query and typed SQL do not.

## Review Focus

1. Planner left open past Sunday midnight: `weekOffset` 0 now means a new week, and last week's data must not be saved into it. (Task 3)
2. A timer started on the Dashboard while Time is open but hidden must survive the next change made in Time. (Task 5)
3. A dialog left open in a hidden screen must not block another screen's shortcuts, or show over it. (Task 6)
4. An app that is switched off, uninstalled or unknown in the saved tabs must be dropped, and damaged saved tabs must not stop the app starting. (Tasks 1, 8)
5. A screen that crashes must leave the strip and the other screens working, and be filed in the log under its own app. (Task 8)

---

### Task 1: The tab model

**Files:** Create `apps/desktop/src/tabs.js`, `apps/desktop/src/tabs.test.js`

**Interfaces:**
- Produces (pure; every function returns a new state, or the same object when nothing changes):
  - State: `{ open: string[], current: string, shown: string[] }`. `open` is strip order; `shown` is the screens to mount, in first-shown order.
  - `restoreTabs(saved, { launch = null, first, known }) -> state`; `saved` is anything, `known(id) -> boolean`
  - `openTab(s, id)`, `closeTab(s, id, fallback)`, `moveTab(s, id, toIndex)`, `stepTab(s, by)`, `dropTabs(s, ids, fallback)`
  - `savedTabs(s) -> { open, current }`

- [ ] **Step 1: Write the failing tests**

```js
const known = id => ['a', 'b', 'c', 'settings'].includes(id)
const s = (open, current, shown = [current]) => ({ open, current, shown })

it('opens at the end, and only switches when already open', () => {
  expect(openTab(s(['a'], 'a'), 'b')).toEqual(s(['a', 'b'], 'b', ['a', 'b']))
  expect(openTab(s(['a', 'b'], 'b', ['a', 'b']), 'a')).toEqual(s(['a', 'b'], 'a', ['a', 'b']))
})
it('closing the current tab shows its right neighbour, else its left', () => {
  expect(closeTab(s(['a', 'b', 'c'], 'b', ['b']), 'b', 'a')).toEqual(s(['a', 'c'], 'c', ['c']))
  expect(closeTab(s(['a', 'b'], 'b', ['a', 'b']), 'b', 'a')).toEqual(s(['a'], 'a', ['a']))
})
it('closing another tab stays put and unmounts it', () =>
  expect(closeTab(s(['a', 'b'], 'a', ['a', 'b']), 'b', 'a')).toEqual(s(['a'], 'a', ['a'])))
it('closing the last tab opens the fallback', () =>
  expect(closeTab(s(['b'], 'b'), 'b', 'a')).toEqual(s(['a'], 'a')))
it('reordering leaves the mount order alone', () =>
  expect(moveTab(s(['a', 'b', 'c'], 'a', ['a', 'b', 'c']), 'c', 0)).toEqual(s(['c', 'a', 'b'], 'a', ['a', 'b', 'c'])))
it('steps through the strip and wraps', () => {
  expect(stepTab(s(['a', 'b'], 'b', ['b']), 1).current).toBe('a')
  expect(stepTab(s(['a', 'b'], 'a', ['a']), -1).current).toBe('b')
})
it('drops switched-off screens, moving off the current one', () =>
  expect(dropTabs(s(['a', 'b', 'c'], 'b', ['b', 'c']), ['b'], 'a')).toEqual(s(['a', 'c'], 'c', ['c'])))
it('restores saved tabs, mounting only the current one', () =>
  expect(restoreTabs({ open: ['a', 'b'], current: 'b' }, { first: 'a', known })).toEqual(s(['a', 'b'], 'b')))
it('a launch link wins and keeps the saved tabs', () =>
  expect(restoreTabs({ open: ['a'], current: 'a' }, { launch: 'c', first: 'a', known })).toEqual(s(['a', 'c'], 'c')))
it('drops unknown and repeated screens', () =>
  expect(restoreTabs({ open: ['x', 'b', 'b'], current: 'x' }, { first: 'a', known })).toEqual(s(['b'], 'b')))
it.each([null, 7, 'x', [], {}, { open: 'a' }, { open: [null] }])('starts on the first screen from %j', saved =>
  expect(restoreTabs(saved, { first: 'a', known })).toEqual(s(['a'], 'a')))
```

- [ ] **Step 2:** `npx vitest run apps/desktop/src/tabs.test.js`. Expected: FAIL, `tabs.js` not found.
- [ ] **Step 3: Implement the functions above in `tabs.js`.**
- [ ] **Step 4:** Same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(desktop): a model for screen tabs`

### Task 2: Saved choices agree between open screens

Dashboard and Pull Requests both hold "needs me" rules; Settings and the Work screens both hold field choices. Each reads them once, so a screen kept open would show old ones.

**Files:**
- Modify: `packages/shell-sdk/src/use-persisted-state.js`, `packages/ui/src/app-components.jsx:21-54` (`usePersisted`), `modules/work/src/renderer/work-views.jsx:25-75` (`useTeamRoster`)
- Test: `packages/shell-sdk/src/use-persisted-state.test.jsx`; create `packages/ui/src/use-persisted.test.jsx`, `modules/work/src/renderer/team-roster.test.jsx`

**Interfaces:**
- Produces: both hooks dispatch `window` event `nexusmd:persisted` with `{ key: <full storage key>, raw: <JSON string> }` after a write that changed the stored string, and take `raw` when `key` matches and `raw` differs from their own serialised value. Signatures do not change. A `Set` is rebuilt for `usePersisted` callers seeded with one.

- [ ] **Step 1: Write the failing tests:** two components on one key, for each hook: `'a change in one shows in the other'`; `'a shell-sdk hook and a ui hook on the same key agree'`; `'keeps a Set a Set'`; `'writes once per change'` (spy on `setItem`: 1 call for 1 change with two components mounted). For the roster: `'a person removed in Team leaves the Dashboard roster'`, with two `useTeamRoster` users mounted.
- [ ] **Step 2:** Run the three files. Expected: FAIL, the second component keeps the old value.
- [ ] **Step 3: Implement.** Skip the write when storage already holds the same string. Move `useTeamRoster`'s two keys to `usePersistedState`, keeping the `data:updated` emit for changed removals; it must run after the new value is stored.
- [ ] **Step 4:** Run the three files, then `npx vitest run packages/shell-sdk modules/work`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(ui): saved choices stay in step between open screens`

### Task 3: Planner can stay open

**Files:**
- Modify: `packages/ui/src/views/view-planner.jsx` (save on unmount 138-149, link 153-172, load 196-240, save 250-262), `modules/planner/src/renderer/planner-app.jsx`
- Test: create `packages/ui/src/views/view-planner-open.test.jsx`

**Interfaces:**
- Consumes: nothing from Tasks 1 and 2.
- Produces: `PlannerView({ ..., active = true })`; `PlannerApp({ host, active = true })` passes it on. Planner also takes links on window event `nexusmd:nav-link` (no detail): it reads and clears `window.NexusMDNav` when its `view` is `'planner'`, the same way as on mount. Task 8 dispatches the event.

- [ ] **Step 1: Write the failing tests**, rerendering with `active` changed:
  - `'saves a pending edit the moment it is hidden'`: edit, hide at once, no timers advanced; storage holds the edit.
  - `'locks confidential sections again when hidden'`: unlock, hide, show; the password is asked for again and the content is not in the page.
  - `'shows what changed in storage while it was hidden'`: change the week, the global notes and the confidential config in storage while hidden; all three show on return.
  - `'an edit made elsewhere through the planner store while hidden is kept'`: call the `setData` prop while hidden, as the Dashboard's quick note does, then show; the note is in the page and in storage.
  - `'never saves last week into the new week'`: fake time Sunday 23:59, load, hide, move to Monday, show; the old week's stored data is unchanged, nothing is stored for the new week, and the new week is showing.
  - `'an edit made just before midnight is saved to the week it was made in'`.
  - `'takes a link to a week while already open'`: set `window.NexusMDNav = { view: 'planner', pendingFilter: { week } }`, dispatch `nexusmd:nav-link`; that week shows and `window.NexusMDNav` is null.
- [ ] **Step 2:** `npx vitest run packages/ui/src/views/view-planner-open.test.jsx`. Expected: FAIL on each.
- [ ] **Step 3: Implement.**
  - One `flush()` used by unmount, hide and the debounce. It saves to the week held in `loadedWeekRef`, never to a week worked out from `weekOffset` at save time.
  - On hide: `flush()`, clear `unlockedSections`, `pendingUnlockSectionId` and the unlock dialog.
  - On show: `flush()` first (the store may have changed), then reload the week, `weeksWithData`, notes, confidential config and due reminders. When the week at the current offset is no longer the loaded one, the load follows the calendar.
- [ ] **Step 4:** Run the file, then `npx vitest run packages/ui/src/views packages/ui/src/planner modules/planner`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(planner): save, lock and refresh when its screen is hidden`

### Task 4: Tasks and the Work screens can stay open

**Files:**
- Modify: `packages/ui/src/tasks/tasks-view.jsx`, `modules/tasks/src/renderer/tasks-app.jsx`, `packages/ui/src/views/view-prs.jsx`, `view-builds.jsx`, `view-workitems.jsx` (same folder), `modules/work/src/renderer/work-views.jsx`
- Create: `packages/ui/src/views/use-new-since-visit.js` (imported only by the three Work screens, so it belongs to the Work app; do not export it from `index.js`)
- Test: `packages/ui/src/tasks/tasks-view.test.jsx`, `packages/ui/src/views/view-prs.test.jsx`; create `packages/ui/src/views/use-new-since-visit.test.jsx`

**Interfaces:**
- Consumes: event `nexusmd:nav-link` as defined in Task 3.
- Produces: `active = true` on `TasksView`, `TasksApp`, `PRView`, `BuildsView`, `WorkItemsView` and their `*App` wrappers. `useNewSinceVisit(newIds: Set, active: boolean) -> { count: number, dismiss: () => void }`: `count` is the size when `active` last became true.

- [ ] **Step 1: Write the failing tests**
  - Tasks: `'leaves keys alone while hidden'` (`n` and `x` change nothing with `active={false}`); `'locks confidential tasks again when hidden'`; `'takes a link to a list while already open'` (`pendingFilter: { list: 'inbox' }`); `'a link taken while open does not open again on the next mount'`.
  - PRs: `'takes a preset link while already open'` and `'takes a work item link while already open'`; `'leaves a link for another screen alone'` (`view: 'planner'` stays in `window.NexusMDNav`).
  - Hook: `'counts again on each visit'` (3, hide, ids become 2, show gives 2); `'keeps the count after the items are marked seen'`; `'a dismissed banner returns only on a visit with new items'`.
- [ ] **Step 2:** Run the three files. Expected: FAIL.
- [ ] **Step 3: Implement.** Tasks' key listener is attached only while `active`. Hiding clears `unlocked` and closes the unlock dialog. Use `useNewSinceVisit` for the three "since your last visit" banners. Close Work Items' two portalled popovers when `active` turns false.
- [ ] **Step 4:** Run the files, then `npx vitest run packages/ui/src/tasks packages/ui/src/views modules/tasks modules/work`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(tasks,work): keys, locks, links and new counts follow the screen in use`

### Task 5: Notes, Time and Settings refresh when shown

**Files:**
- Modify: `modules/notes/src/renderer/desktop-notes-view.jsx`, `packages/ui/src/views/view-time.jsx:24-33,503`, `modules/time/src/renderer/time-app.jsx`, `apps/desktop/src/desktop-settings.jsx:494-`
- Test: `modules/notes/src/renderer/desktop-notes-view.test.jsx`, `packages/ui/src/views/view-time.test.jsx`, `apps/desktop/src/desktop-settings.test.jsx`

**Interfaces:**
- Produces: `active = true` on `DesktopNotesView`, `TimeView`, `TimeApp`, `DesktopSettings`.

- [ ] **Step 1: Write the failing tests**, each hiding, changing storage, then showing:
  - Notes: `'a note added elsewhere while hidden survives the next edit here'`.
  - Time: `'a timer started elsewhere while hidden shows, and survives the next change here'`.
  - Settings: `'keeps its tab but re-reads its cards when shown again'`; `'setting a new confidential password keeps a section added while hidden'`.
- [ ] **Step 2:** Run the three files. Expected: FAIL.
- [ ] **Step 3: Implement.** Notes and Time re-read storage when `active` turns true, before anything can write. Settings keys the content inside its scrolling pane by a count of times shown; the tab and the pane element stay.
- [ ] **Step 4:** Same files. Expected: PASS.
- [ ] **Step 5: Commit** `fix: Notes, Time and Settings show current data when reopened`

### Task 6: A hidden screen leaves keys, paste, drops and dialogs alone

**Files:**
- Modify: `modules/documents/src/renderer/documents-app.jsx`, `packages/ui/src/views/view-documents.jsx`, `MarkdownViewer.jsx:986-1033`, `view-json-editor.jsx:253-267`, `ViewDbManager.jsx:217,3678` (same folder), `packages/ui/src/app-components.jsx:187,350` (`Drawer`, `Sheet`), `packages/ui/src/json-tree-ui.jsx:132`, `modules/work/src/renderer/home-widgets.jsx:70`, `modules/git/src/renderer/{use-git-shortcuts.js,use-rail.js,worktree-panel.jsx,view-git.jsx}`, `modules/devenv/src/renderer/{view-devenv.jsx,use-devenv-query.js}`
- Create: `modules/git/src/renderer/overlay-open.js`
- Test: the existing test file beside each, and create `modules/git/src/renderer/overlay-open.test.js`

**Interfaces:**
- Produces:
  - `active = true` on `DocumentsApp`, `DocumentsView`, `MarkdownViewer`, `JsonEditorView`, `DashboardApp`.
  - `overlayOpen(selector = '[role="dialog"], [aria-modal="true"], [role="menu"]') -> boolean` in Git: true only for a match with no `display: none` on itself or an ancestor. The Database keeps its own copy, as it ships separately.
  - `visible = active` on `ViewGit` and `DevenvView`; polling follows `visible`, keys follow `active`.

- [ ] **Step 1: Write the failing tests**
  - Documents, with `active={false}`: `'a paste does not replace the document'`, `'a dropped file is not loaded'`, `'Ctrl+S, Ctrl+Z and Ctrl+Y do nothing in the JSON editor'`.
  - Git: `'a dialog inside a hidden screen does not count as open'`, `'a visible one does'`. Database: the same pair, pressing `/`.
  - `Sheet`, `Drawer`: `'Escape leaves one inside a hidden screen open'`.
  - JSON node sheet and Dashboard widget sheet: `'is not shown while its screen is hidden, and keeps what was typed'`.
  - Dev Environment: `'does not poll while hidden, and loads once when shown'`. Git: `'polls while visible even when not in use'`.
- [ ] **Step 2:** Run those files. Expected: FAIL.
- [ ] **Step 3: Implement.** Attach the document-wide listeners only while `active`. Sheets portalled to `body` stay mounted with `display: none` while inactive. `Sheet`, `Drawer` and the Database's confirm dialog ignore Escape when they are not displayed.
- [ ] **Step 4:** Run the files, then `npx vitest run packages/ui modules/git modules/devenv modules/documents modules/work`. Expected: PASS.
- [ ] **Step 5: Commit** `fix: hidden screens leave keys, paste, drops and dialogs alone`

### Task 7: Screens say what closing them would interrupt

**Files:**
- Modify: `apps/desktop/src/shell/modules.js`; `modules/{documents,editor,git,database,devenv}/src/renderer/index.js`; `modules/documents/src/renderer/documents-app.jsx`, `packages/ui/src/views/{view-documents,view-json-editor,ViewDbManager}.jsx`, `modules/database/src/renderer/database-app.jsx`, `modules/devenv/src/renderer/devenv-run-context.jsx`
- Test: create `apps/desktop/src/shell/close-warning.test.js` and one `close-warning.test.jsx` beside each app's `index.js`

**Interfaces:**
- Consumes: `hasAnyWorktreeDrafts()` (Git), `editorStore` + `isDirty` (Editor), `openedFiles.getSnapshot().tabs` (Documents).
- Produces: an optional app export `closeWarning(viewId) -> string | null`, ignored by older shells. In `modules.js`: `closeWarning(viewId, mods = modules) -> string | null`; a function that throws is logged and counts as null. New optional props `onUnsavedChange(name | null)` (JSON editor, through `DocumentsView`) and `onBusyChange({ running, typed })` (`ViewDbManager`), both reset on unmount.

- [ ] **Step 1: Write the failing tests** with this exact copy, and `null` when there is nothing to say:

| App | When | Text |
|---|---|---|
| Documents | unsaved file tabs | `Documents has unsaved changes. They are kept until you quit NexusMD.` |
| Documents | unsaved JSON file (wins over the line above) | `Unsaved changes to data.json will be lost.` |
| Editor | a dirty file | `The Editor has unsaved changes. They are kept until you quit NexusMD.` |
| Git | any draft | `Git Workspace has unsaved changes. They are kept until you quit NexusMD.` |
| Database | a running query | `A query is still running. Its result will be lost.` |
| Database | SQL the user typed | `The queries you typed will be lost.` |
| Dev Environment | a run in progress | `A run is still in progress. It carries on after you close this tab.` |

- [ ] **Step 2:** Run the new files. Expected: FAIL, no `closeWarning`.
- [ ] **Step 3: Implement.** SQL counts as typed once `onSqlChange` has fired for a query tab that still has text; a query filled in by the app does not count.
- [ ] **Step 4:** Same files. Expected: PASS.
- [ ] **Step 5: Commit** `feat(desktop): apps say what closing their screen would interrupt`

### Task 8: The tab strip

**Files:**
- Create: `apps/desktop/src/tab-strip.jsx`, `apps/desktop/src/screen-frame.jsx`, `apps/desktop/src/tabs.css`, and tests `tab-strip.test.jsx`, `screen-frame.test.jsx`, `main-tabs.test.jsx`
- Modify: `apps/desktop/src/main.jsx`, `apps/desktop/src/layout.js` (remove `KEEP_ALIVE_VIEWS` and `mountedViews`) and `layout.test.js`, `apps/desktop/src/main-reload.test.jsx`, `apps/desktop/src/no-global-user-keys.test.jsx` (drop the `nexusmd.view` allowance), `apps/desktop/electron/main.cjs:385-387` (drag region)

**Interfaces:**
- Consumes: everything in Task 1; `closeWarning(viewId)` from Task 7; `active` / `visible` props; event `nexusmd:nav-link`.
- Produces:
  - `TabStrip({ tabs: [{ id, label, icon }], current, canClose, onSelect(id), onClose(id), onMove(id, toIndex), end })`; `end` holds the window buttons. `role="tablist"` labelled `Open screens`; each tab `role="tab"` with `aria-selected`; × labelled `Close <label>`. Middle-click closes. Left/Right, Home and End move focus between tabs, Delete closes. Drag to reorder follows `nav-order-editor.jsx`. The strip scrolls sideways when full and keeps the current tab in view.
  - `ScreenFrame({ id, current, fullBleed, mod, headerHost, children })`: the screen's scroll container, its own header slot element inside `headerHost`, and its error boundary.

- [ ] **Step 1: Write the failing tests**
  - Strip: select, × and middle-click, `canClose={false}` hides ×, drag reorder calls `onMove`, keyboard as above.
  - Frame: `'a hidden screen is not displayed but stays mounted'`; `'text typed into a header control survives hiding'`; `'a crash shows Try again in its own frame, and its neighbour still works'`; `'a crash is filed under the app that threw, not the one in use'` (spy on `reportRenderError`; third argument is `mod`).
  - App (`main-tabs.test.jsx`, loading `main.jsx` as `main-reload.test.jsx` does):
    - `'opening a screen adds a tab, and coming back keeps what was typed'` (Team, then Documents, then Team).
    - `'reordering tabs does not remount a screen'`.
    - `'asks before closing when the app has a warning, and stays open on Cancel'` (`window.confirm`, text `Close Documents? <warning>`).
    - `'restarts on the saved tabs and mounts only the current one'`; `'damaged saved tabs start on the first screen'`; `'each profile has its own tabs'`.
    - `'Ctrl+PageDown and Ctrl+PageUp move between tabs, and do nothing under an open dialog'`.
    - `'switching an app off removes its tab'`.
    - `'a link into an open Planner is taken once'`: `window.NexusMDNav` is null afterwards.
    - `'the sidebar, number keys and openSettings open tabs'`; `'a one-screen install has no strip'`.
- [ ] **Step 2:** `npx vitest run apps/desktop/src`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
  - `App` holds the tab state; `view` becomes `tabs.current`, so `ModuleProviders`, `ModuleTopbar` and Work's seen marks follow it unchanged. Every `setView(id)` becomes `openTab`.
  - Start from `restoreTabs(saved, { launch: resolveView(takeWaitingNavigation()), first: FIRST_VIEW, known })`, where `known` rejects uninstalled views. A `BARE` install passes `null` for `saved` and saves nothing. Saved tabs replace the `nexusmd.view` session key, for reloads too.
  - Frames map over `tabs.shown`, keyed by id, as flex columns filling the section. `fullBleed` keeps today's overflow and padding rules, per frame. Hidden frames use `display: none`; if Task 9's scroll test fails, save and restore `scrollTop` in the frame.
  - The navigate handler sets `window.NexusMDNav`, opens the tab, then dispatches `nexusmd:nav-link`. A screen not yet mounted reads `NexusMDNav` on mount, as now.
  - `setActiveModule` follows the current tab from `App`, no longer from `ViewBody`'s render.
  - Closing: `closeWarning(id)`, then `window.confirm`, then `closeTab` with the first sidebar screen (Settings if the sidebar is empty).
- [ ] **Step 4:** Same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(desktop): tabs for open screens`

### Task 9: Prove it in the real app

**Files:** Create `apps/desktop/e2e/screen-tabs.spec.js`; modify existing specs only where the strip or restored tabs change what they should expect (known: `work-screens.spec.js:50` clears `nexusmd.view`).

- [ ] **Step 1: Write the tests** using `launchApp({ seed })`:
  - `'Documents and Git keep their place'`: open and scroll a long document, open Git, pick a file, switch back and forth; same document, `scrollTop` and Git file.
  - `'a screen that used the shared scroller keeps its scroll'`: Settings is rebuilt, so use Time or Notes seeded with enough to scroll.
  - `'tabs survive a restart'`: reload; same tabs, order and current tab, and only one screen frame in the page.
  - `'closing with unsaved Editor changes asks first'`: dismiss keeps the tab, accept closes it, and reopening shows the edit.
  - `'the window buttons stay in the top right corner'`: the Close button's box touches the window's top and right edges (skip on macOS).
- [ ] **Step 2:** `npm -w apps/desktop run build:renderer`, then from `apps/desktop`: `npx playwright test e2e/screen-tabs.spec.js`. Expected: PASS. For each test, break the behaviour once to see it fail (for example, render only the current frame).
- [ ] **Step 3: Run everything**, in parallel parts: `npx vitest run --shard=1/2` and `--shard=2/2`; then all desktop e2e specs in separate processes, each with its own `--output`. Expected: no failures. `split.spec.js` needs `npm -w apps/desktop run build:split` first; it proves the apps load without a new shell export.
- [ ] **Step 4: Look at it.** Screenshot one, four and fifteen tabs, in a light and a dark theme, and a narrow window.
- [ ] **Step 5: Commit** `test(desktop): screen tabs in the real app`
