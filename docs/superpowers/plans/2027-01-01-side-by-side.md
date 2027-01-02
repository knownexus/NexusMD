# Side by Side Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Two open screens next to each other in the desktop app, with a draggable divider, each keeping its place.

**Architecture:** The tab model (`tabs.js`) gains an optional pair of panes. Screen frames stay siblings in first-shown order and are placed with CSS, so splitting never remounts one. Screens already take `active` (in use); this adds `visible` (on screen) and `paneWidth` (how much room). Tasks 2 to 4 prepare the screens and change nothing on their own; Tasks 5 and 6 turn the split on.

**Tech Stack:** React 18, Vitest + Testing Library, Playwright-Electron (Electron 43).

**Spec:** `docs/superpowers/specs/2027-01-01-screen-tabs-and-split-design.md` (delivery step 3: "Design: side by side", constraints 1 to 5 and 8).

## Global Constraints

- **No remounting.** Splitting, unsplitting, swapping panes, resizing and the narrow-window fallback never unmount, move or re-key a screen.
- **Apps may run in an older shell.** `SHELL_API` stays 5: no new `@nexusmd/ui` or `@nexusmd/shell-sdk` export, and no new ui file used by more than one app. Screens take `active = true`, `visible = active` and, where they need it, `paneWidth`.
- Web and Android render the same screens without these props or a `data-pane` ancestor, and must behave as they do now. Keep every `@media` rule; add container rules beside it.
- At most two panes, never the same screen in both. A `BARE` install never splits.
- Ctrl+\ toggles the split. Tabs, panes and ratio are saved per profile in the existing `nexusmd.tabs` record, which is never synced. Add no new key.
- Run tests from the repo root: `npx vitest run <paths>`. Never pass `--root`. Tests must pass with `LC_ALL=en_US.UTF-8 TZ=UTC` (as in CI) as well as the local setting.

## Calls made in this plan

- **Which pane is which.** "Open beside" and dragging put the screen on the right and make it the one in use. If a split is open, it replaces the right pane. Ctrl+\ puts the most recent other tab on the right but leaves you where you are, so pressing it twice changes nothing.
- **Closing the split keeps the pane in use.** Each pane's header has a button to close that pane; its tab stays.
- **Minimum pane width 400px.** Under 800px of room plus the divider, only the pane in use shows. Splitting then says `Widen the window to see both screens`.
- **The split follows the strip.** Both visible tabs are marked; only the one in use is `aria-selected`.
- **Work's refresh countdown shows once,** in the left pane's header. Git's controls show in Git's own header.

## Review Focus

1. Keys must follow the marked pane: after switching panes by tab, sidebar or Ctrl+PageDown, typing must not still land in the other pane's text box. (Task 5)
2. Clicking from Tasks or Planner into the other pane must not lock unlocked confidential items; hiding them must. (Task 2)
3. A note, timer or planner change made in one pane must show in the other and never be overwritten by it. (Task 3)
4. Dragging the divider over a document preview or editor must not stick or select text. (Tasks 5, 7)
5. Damaged or outdated saved panes (same screen twice, an app switched off, a ratio out of range) must start as plain tabs, not fail. (Task 1)

---

### Task 1: Panes in the tab model

**Files:** Modify `apps/desktop/src/tabs.js`, `apps/desktop/src/tabs.test.js`

**Interfaces:**
- State becomes `{ open, current, shown, panes, ratio, recent }`. `panes` is `null` or `[leftId, rightId]` and always includes `current`; `ratio` is the left pane's share, default `0.5`; `recent` is ids, latest first, `current` at index 0, not saved.
- Produces:
  - `openBeside(s, id)`: `id` goes right and becomes current. Not split: the left is `current`, or the most recent other tab when `id` is current. Split: replaces the right pane; the left id moves right (swap). One tab only: same object.
  - `toggleSplit(s)`: closes the split, or opens `[current, other]` with `current` unchanged. `other` is the latest in `recent` that is still open, else the next tab in the strip, wrapping.
  - `closePane(s, id)`: ends the split; the other pane becomes current; `id` keeps its tab.
  - `setRatio(s, ratio)`: clamped to 0.1–0.9; not a finite number: same object.
  - `visiblePanes(s, width) -> string[]`: `panes` when `width` is 0 (unmeasured) or at least `2 * PANE_MIN + DIVIDER`, else `[current]`. `PANE_MIN = 400`, `DIVIDER = 6`, exported.
  - `leftWidth(ratio, width) -> number`: the left pane in px, keeping both at least `PANE_MIN`.
- Changed: `openTab` and `stepTab` to a screen in neither pane replace the pane in use; to one already in a pane, only `current` changes. `dropTabs` of a visible screen ends the split, and the other pane becomes current if it is still open. `restoreTabs` and `savedTabs` carry `panes` and `ratio`; both panes go in `shown`.

- [ ] **Step 1: Write the failing tests.** Extend the `s()` helper so existing cases keep passing with `panes: null, ratio: 0.5`, and compare `recent` only where a test is about it.

```js
const split = (open, panes, current, extra) => ({ open, panes, current, shown: panes, ratio: 0.5, recent: [current], ...extra })
const look = st => [st.panes, st.current]

it('opens a tab beside the one in use', () =>
  expect(look(openBeside(openTab(s(['a'], 'a'), 'b'), 'a'))).toEqual([['b', 'a'], 'a']))
it('beside an open split replaces the right pane, or swaps', () => {
  const st = split(['a', 'b', 'c'], ['a', 'b'], 'a')
  expect(look(openBeside(st, 'c'))).toEqual([['a', 'c'], 'c'])
  expect(look(openBeside(st, 'a'))).toEqual([['b', 'a'], 'a'])
})
it('a picked screen changes the pane in use; one on show only takes over', () => {
  const st = split(['a', 'b', 'c'], ['a', 'b'], 'b')
  expect(look(openTab(st, 'c'))).toEqual([['a', 'c'], 'c'])
  expect(look(openTab(st, 'a'))).toEqual([['a', 'b'], 'a'])
})
it('toggling uses the most recent other tab and stays put', () => {
  const st = openTab(openTab(openTab(s(['a', 'b', 'c'], 'a'), 'c'), 'b'), 'a')
  expect(look(toggleSplit(st))).toEqual([['a', 'b'], 'a'])
  expect(look(toggleSplit(toggleSplit(st)))).toEqual([null, 'a'])
})
it('one tab cannot split', () => { const st = s(['a'], 'a'); expect(toggleSplit(st)).toBe(st); expect(openBeside(st, 'a')).toBe(st) })
it('closing a pane keeps its tab; closing its tab ends the split', () => {
  const st = split(['a', 'b', 'c'], ['a', 'b'], 'b')
  expect(closePane(st, 'b')).toMatchObject({ open: ['a', 'b', 'c'], panes: null, current: 'a', shown: ['a', 'b'] })
  expect(closeTab(st, 'b', 'a')).toMatchObject({ open: ['a', 'c'], panes: null, current: 'a', shown: ['a'] })
  expect(closeTab(st, 'c', 'a').panes).toEqual(['a', 'b'])
})
it('shows both only when there is room', () => {
  const st = split(['a', 'b'], ['a', 'b'], 'b')
  expect([visiblePanes(st, 806), visiblePanes(st, 805), visiblePanes(st, 0)]).toEqual([['a', 'b'], ['b'], ['a', 'b']])
})
it('keeps both panes at their minimum', () =>
  expect([leftWidth(0.5, 1006), leftWidth(0.1, 1006), leftWidth(0.9, 1006)]).toEqual([500, 400, 600]))
it('restores the split, mounting both', () =>
  expect(restoreTabs({ open: ['a', 'b'], current: 'b', panes: ['a', 'b'], ratio: 0.3 }, { first: 'a', known }))
    .toMatchObject({ panes: ['a', 'b'], current: 'b', shown: ['a', 'b'], ratio: 0.3 }))
it('a launch link takes the pane that was in use', () =>
  expect(look(restoreTabs({ open: ['a', 'b'], current: 'b', panes: ['a', 'b'] }, { launch: 'c', first: 'a', known }))).toEqual([['a', 'c'], 'c']))
it.each([[['a', 'a']], [['a', 'x']], [['a']], ['ab'], [['b', 'c']]])('drops unusable panes %j', panes =>
  expect(look(restoreTabs({ open: ['a', 'b', 'c'], current: 'a', panes }, { first: 'a', known }))).toEqual([null, 'a']))
it.each([5, -1, 'x', null])('a ratio of %j does not break the start', ratio =>
  expect(restoreTabs({ open: ['a'], current: 'a', ratio }, { first: 'a', known }).ratio).toSatisfy(r => r >= 0.1 && r <= 0.9))
```

- [ ] **Step 2:** `npx vitest run apps/desktop/src/tabs.test.js`. Expected: FAIL, `openBeside` is not exported.
- [ ] **Step 3: Implement the functions above in `tabs.js`,** still pure, still returning the same object when nothing changes.
- [ ] **Step 4:** Same command, then `npx vitest run apps/desktop/src/main-tabs.test.jsx`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(desktop): panes in the tab model`

### Task 2: On screen is not the same as in use

**Files:**
- Modify in `packages/ui/src`: `tasks/tasks-view.jsx:102`, `views/view-planner.jsx:274-297`, `views/view-prs.jsx`, `view-builds.jsx`, `view-workitems.jsx` (the `useNewSinceVisit` calls), `views/view-documents.jsx`, `views/MarkdownViewer.jsx:995-1018`, `views/view-json-editor.jsx:452`, `views/ViewDbManager.jsx` (`useDbShortcuts`), `find/use-find-shortcut.js`
- Modify the wrappers that pass `active`: `tasks-app.jsx`, `planner-app.jsx`, `documents-app.jsx`, `work-views.jsx` in `modules/*/src/renderer`
- Test: `view-planner-open.test.jsx`, and the existing test file beside each of the others

**Interfaces:**
- Consumes: an ancestor attribute the shell sets in Task 5: `data-pane="current"` on the pane in use, `data-pane="other"` on the other visible pane, no attribute on hidden screens.
- Produces: the components above take `visible = active`. `use-find-shortcut.js` also exports `isInUse(el)`: `isShown(el) && !el.closest('[data-pane="other"]')`. It is internal; do not add it to `index.js`.

| Follows `visible` | Follows `active` |
|---|---|
| Locking in Tasks and Planner | Keys, paste, find, Database's keys |
| The "since your last visit" count | Re-reading on return, Planner's save on leaving |
| JSON's node sheet | Time's Undo |

- [ ] **Step 1: Write the failing tests:**
  - Tasks and Planner: `'stays unlocked while another pane is in use'` (`active` false, `visible` true), `'locks when hidden'` (both false).
  - Pull Requests: `'the new count stays while another pane is in use'`.
  - Find: `'Ctrl+F opens only in the pane in use'`: two users of `useFindShortcut`, one inside `data-pane="other"`; only the other opens.
  - Database: `'its keys leave the other pane alone'`.
  - Documents: `'a file dropped on its pane opens there, in use or not'`; `'a file dropped on the other pane is not taken'`; `'a file dropped outside both panes goes to the one in use'`; `'without panes a drop anywhere opens'` (web).
- [ ] **Step 2:** Run those files. Expected: each new test FAILS except `'locks when hidden'` and `'without panes a drop anywhere opens'`, which pin today's behaviour.
- [ ] **Step 3: Implement.** Documents listens while `visible` and takes a drop when its target is inside its own `closest('[data-pane]')`, when it has no such ancestor, or when it is `active` and the target is in no pane. The drag highlight follows the same test.
- [ ] **Step 4:** `npx vitest run packages/ui modules/tasks modules/planner modules/documents modules/work modules/database`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(ui): screens tell being on show from being in use`

### Task 3: Two visible screens agree

Tasks, team, "needs me" rules and saved choices already update live. Planner weeks, notes, the time log and lists are only re-read when a screen becomes `active`.

**Files:**
- Modify: `packages/ui/src/planner/planner-storage.js` (`saveWeekPlanner`, `deleteWeekPlanner`), `packages/ui/src/planner/planner-notes.jsx` (`saveGlobalNotes`), `packages/ui/src/views/view-time.jsx` (`useStoredLog`), `packages/ui/src/dashboard-interactive-widgets.jsx` (`storageTimerStore`), `packages/ui/src/views/view-planner.jsx`, `modules/notes/src/renderer/desktop-notes-view.jsx`, `modules/work/src/renderer/home-widgets.jsx`, `modules/work/src/renderer/lists-view.jsx`
- Test: `view-planner-open.test.jsx`, `view-time.test.jsx`, `desktop-notes-view.test.jsx`, `home-widgets.test.jsx`

**Interfaces:**
- The writers above dispatch the existing `window` event `nexusmd:persisted` with `{ key: <full storage key>, raw: <JSON string, or null when deleted> }`, after a write that changed the stored string. Existing listeners ignore a `raw` that is not a string.
- Planner, Notes, Time and the Dashboard widgets listen for their own keys and re-read.

- [ ] **Step 1: Write the failing tests,** each with both screens mounted and nothing hidden or shown again:
  - `'a quick note from the Dashboard shows in the open Planner'`, and after the next Planner edit storage holds both.
  - `'an edit in Planner that is not saved yet survives a change from elsewhere'`: type, then change the week in storage before the 600 ms save; both are stored.
  - `'its own save does not reload the Planner'`: after a save, focus and the unlocked state are unchanged.
  - `'a note added in Planner shows in Notes, and the other way round'`.
  - `'a timer started on the Dashboard shows in Time, and stopping it in Time shows on the Dashboard'`.
  - `'the Dashboard shows a renamed list and a changed planner week'`.
  - `'two Time screens do not answer each other for ever'`: one change gives one event.
- [ ] **Step 2:** Run the four files. Expected: FAIL on each.
- [ ] **Step 3: Implement.** In Planner, a waiting edit is merged by section over the newly stored week: sections changed here since the last load win, the rest come from storage. Its own saves are recognised by comparing with `storedRef`, which must be set before the event goes out.
- [ ] **Step 4:** Run the four files, then `npx vitest run packages/ui modules/planner modules/notes modules/time modules/work`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(ui): a change in one open screen shows in the other`

### Task 4: Screens that fit a pane

**Files:**
- Modify in `packages/ui/src`: `styles/planner-v2.css:10,13,38,157,331`, `styles/base.css:775,776,1094`, `views/view-planner.jsx:42-58`, `tasks/tasks-view.jsx:19-32`
- Modify: `packages/editor-kit/src/devenv-git.css:242`, `apps/desktop/src/recording-tree.jsx:19`, `planner-app.jsx` and `tasks-app.jsx` in `modules/*/src/renderer`
- Test: create `apps/desktop/src/pane-width.test.js`; extend `view-planner-open.test.jsx` and the Tasks view test

**Interfaces:**
- Consumes: a container named `nx-pane` (`container: nx-pane / inline-size`), set by Task 5. In Electron 43 such a container does not trap `position: fixed` dialogs (checked).
- Produces: each listed `@media (max-width: N)` rule has a twin `@container nx-pane (max-width: N)` with the same body. The shell passes each screen `paneWidth`: the pane's width in px while split, else undefined. `PlannerApp` and `TasksApp` turn it into `narrow` (under 600 for Planner, under 900 for Tasks), which `PlannerView` and `TasksView` take (`narrow = false`) and treat like a match of their own media query.

- [ ] **Step 1: Write the failing tests.** `pane-width.test.js` reads the listed stylesheets and checks that every `max-width` media rule in them has a container twin with an identical body. Planner: `'uses its narrow layout in a narrow pane'` (`paneWidth` 500, `matchMedia` not matching: no rail; the saved `planner.nav` choice is not overwritten). Tasks: the same at 700.
- [ ] **Step 2:** Run the three files. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run them, then `npx vitest run packages/ui modules/planner modules/tasks packages/editor-kit`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(ui): screens lay out for the pane they are in`

### Task 5: Two panes in the window

**Files:**
- Modify: `apps/desktop/src/main.jsx`, `apps/desktop/src/screen-frame.jsx`, `apps/desktop/src/tabs.css`, `apps/desktop/src/tab-strip.jsx`, `modules/work/src/renderer/work-slots.jsx`, `apps/desktop/src/shell/modules.js` (`ModuleTopbar`)
- Create: `apps/desktop/src/pane-divider.jsx`
- Test: `screen-frame.test.jsx`, `tab-strip.test.jsx`; create `pane-divider.test.jsx`, `main-split.test.jsx`

**Interfaces:**
- Consumes: everything from Task 1; `visible` (Task 2); `paneWidth` (Task 4).
- Produces:
  - `ScreenFrame({ id, place, inUse, width, fullBleed, mod, headerHost, header, onUse, children })`. `place` is `'only' | 'left' | 'right' | null` (hidden). It portals its whole header cell (icon, title, `ModuleTopbar`, slot, and a `Close pane` button when split) into `headerHost`; cell and body get the same width and CSS `order`.
  - `PaneDivider({ left, width, onChange, onReset })`: `role="separator"`, `aria-label="Resize panes"`. Pointer drag with `setPointerCapture`; Left and Right move 20px; double-click resets to half.
  - `TabStrip` takes `shown: string[]`; tabs in it that are not current get `data-shown`.
  - `ModuleTopbar({ view, lead })`; `WorkTopbar({ lead = true })` renders nothing when `lead` is false. `lead` is true for `'only'` and `'left'`.

- [ ] **Step 1: Write the failing tests.** In `main-split.test.jsx`, seed `nexusmd.p.P1.tabs` with `panes` to open split:
  - `'shows both saved panes, mounts only those, and saves the ratio'`.
  - `'splitting and closing the split does not remount'`: same DOM nodes and typed text before and after.
  - `'clicking or focusing inside a pane puts it in use'`, including in its header controls and in a dialog it opened.
  - `'a picked screen replaces the pane in use; one on show takes over'`, from the sidebar, a tab and a link.
  - `'typing follows the pane in use'`: focus a text box on the left, press Ctrl+PageDown to the right screen; `document.activeElement` is inside the right frame. Focus in the tab strip stays there.
  - `'both screens are visible, one is active'`: a hidden third screen is neither.
  - `'a narrow window shows the pane in use, and both again when it widens'`, without remounting.
  - `'switching an app off ends its split'`; `'a crash in one pane leaves the other working'`.
  - `'seen marks follow the pane in use'`: with Builds on the right and not in use, its badge stays.
  - Divider: drag, keys, double-click, and `'lets go when the pointer is released outside the window'`.
- [ ] **Step 2:** `npx vitest run apps/desktop/src`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
  - The `<section>` is measured with a `ResizeObserver` and passed to `visiblePanes` and `leftWidth`.
  - `onUse` fires from `onPointerDownCapture` and `onFocusCapture` on the frame and its header cell; React sends events from portalled dialogs there too.
  - After `current` changes to a visible pane while focus is inside the other, focus moves to the new frame's body (`tabIndex={-1}`).
  - The frame body carries `data-pane` (Task 2) and `container: nx-pane / inline-size` (Task 4).
  - Headers wrap rather than cut off controls. The pane in use has the accent line the current tab has; the other header is dimmed. A single screen looks exactly as it does now, and banners stay full width below the header row.
- [ ] **Step 4:** `npx vitest run apps/desktop modules/work modules/git`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(desktop): two screens side by side`

### Task 6: Opening and closing the split

**Files:**
- Modify: `apps/desktop/src/main.jsx`, `apps/desktop/src/tab-strip.jsx`, `apps/desktop/src/tabs.css`
- Create: `apps/desktop/src/tab-menu.jsx`, `apps/desktop/src/split-drop-zone.jsx`
- Test: `tab-strip.test.jsx`, `main-split.test.jsx`

**Interfaces:**
- Consumes: `openBeside`, `toggleSplit`, `closePane`, `visiblePanes` (Task 1).
- Produces: `TabStrip` takes `onMenu(id, { x, y })` and `onDragTab(id | null)`. `TabMenu({ menu, onClose })` takes `{ x, y, label, items: [{ label, onSelect, disabled }] }` or null. `SplitDropZone({ onDrop })` covers the right third of the content while a tab is dragged.

- [ ] **Step 1: Write the failing tests:**
  - `'right-click offers Open beside and Close'`; with one tab, Open beside is disabled. On a visible tab of a split the first item is `Close split`. Shift+F10 and the Menu key open it too, arrows move, Escape closes and returns focus to the tab.
  - `'dropping a tab on the right opens it beside'`; `'dropping a file there does not'`; `'the zone goes when the drag ends, also with Escape'`.
  - `'Ctrl+\\ toggles the split and keeps you where you are'`; it does nothing under an open dialog, when already handled (`defaultPrevented`), or in a `BARE` window.
  - `'splitting without room says so'`: toast `Widen the window to see both screens`.
- [ ] **Step 2:** `npx vitest run apps/desktop/src/tab-strip.test.jsx apps/desktop/src/main-split.test.jsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** Match Ctrl+\ on `e.key === '\\'`. Dragging within the strip still only reorders.
- [ ] **Step 4:** `npx vitest run apps/desktop`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(desktop): open a tab beside another by menu, drag or Ctrl+\`

### Task 7: In the real app

**Files:** Create `apps/desktop/e2e/split.screens.spec.js` (`split.spec.js` is about split app builds)

- [ ] **Step 1: Write the tests** with `launchApp`:
  - `'Documents and Git side by side keep their places'`: open a file in each and scroll, split with Ctrl+\, drag the divider, close the split; files and scroll positions are unchanged.
  - `'paste and Ctrl+F act on the pane in use'`, in each pane in turn.
  - `'a change in Tasks shows in Planner beside it, and the other way round'`, and a restart still has both.
  - `'the divider keeps both panes at 400px and drags across a preview'`.
  - `'the split survives a restart and a narrow window'`: 900px wide with the sidebar open shows one pane, 1400px shows two.
  - `'no screen overflows a 400px pane'`: for every sidebar screen in the left pane, the header's controls and the page are reachable without the window scrolling sideways.
- [ ] **Step 2:** Build, then run: `npm -w apps/desktop run build:renderer` and, in `apps/desktop`, `npx playwright test e2e/split.screens.spec.js`. Expected: PASS. Show that each test can fail by breaking the behaviour it covers once.
- [ ] **Step 3:** Look at screenshots at 1400px and 1920px, light and dark: one screen, a split, and Git in the narrow pane.
- [ ] **Step 4:** Full unit suite in both locales, `build:split`, then the whole desktop e2e. Expected: PASS, except that `settings-file.spec.js:26` is known to fail now and then.
- [ ] **Step 5: Commit** `test(desktop): side by side in the real app`
