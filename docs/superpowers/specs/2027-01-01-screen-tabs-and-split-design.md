# Screen tabs, side by side, and a hideable Git file list (desktop): design

Status: approved.

## Intent
Switch between screens (for example Documents and Git Workspace) without losing the open file, the place in it or the
navigation around it, and have several screens open at once. Also hide Git's file list, to give the file more room.

Points marked *My call* were not asked for; they are proposals to correct.

## Goals
- A strip of tabs, one per open screen. Switching brings a screen back exactly as it was left.
- Two screens side by side with a draggable divider.
- Git's Files list (Local and GitHub) can be hidden and shown.

## Non-goals
- The same screen open twice. Documents and the Editor each keep one shared set of open files.
- More than two panes, a tab strip per pane, or screens in separate windows.
- Keeping the place inside a screen across an app restart.
- Android and web.
- Changing the file tabs inside Git, Documents or the Editor.

## Anti-goals
- A shortcut, paste or drop acting on a screen other than the one in use.
- A kept-open screen showing old data, or saving old data over newer data.
- Confidential items left unlocked because their screen never closed.

## Approaches
- **A, picked by the user: one tab strip and an optional second pane.** Extends the shell's existing keep-alive.
- B: two panes with a tab strip each, like VS Code. More flexible, but more to manage and wider.
- Ruled out: an embedded window per tab. More memory, and edits and settings would need syncing.

## How it works today
- `apps/desktop/src/main.jsx` holds one `view`. `mountedViews` (`layout.js`) keeps only `git` and `db-manager` mounted
  when hidden; any other screen is unmounted on leaving.
- Screens outside `FULL_BLEED` share the shell's one scrolling `<section>`.
- A kept screen gets `active`, which Git uses both for its keys and for polling.
- The top bar shows one screen's title and controls (`HeaderSlotContext`, `ModuleTopbar`).

## Design: tabs
```
[Documents ×] [Git ×] [Work Items ×]
```
- The strip sits above the top bar's content area. A one-screen install (`BARE`) has no strip.
- The sidebar, number keys and links open a screen's tab, or switch to it if it is open. Settings is a tab too.
- Tabs can be dragged to reorder. × or middle-click closes one.
- Closing the current tab shows its right neighbour, else its left. Closing the last opens the first sidebar screen.
- Closing unmounts the screen. The user is asked first only when closing would lose something: an unsaved JSON file in
  Documents, a running query or typed SQL in Database. Unsaved edits in Documents' file tabs, the Editor and Git, and
  Dev Environment runs, outlive their screen, so closing those does not ask.
- *My call:* Ctrl+PageUp / Ctrl+PageDown move between screen tabs. Ctrl+Tab and Ctrl+W already belong to file tabs.
- *My call:* no limit on open tabs.
- Switching an app off in Settings removes its tabs.

**Restart (*my call*).** Tabs, their order, the split and its width are saved per profile. On start only the visible
screens are mounted; the others mount when first shown. This replaces always starting on the first screen. A link or file
the app was launched with still wins.

## Design: side by side
```
┌─ Documents ───────┬─ Git ────────────┐
│ notes.md          ┃ develop, 3 files │
└───────────────────┴──────────────────┘
```
- Opened by "Open beside" on a tab's right-click menu, by dragging a tab to the right edge, or by Ctrl+\ (*my call*).
  Ctrl+\ uses the most recently used other tab, and closes the split when one is open.
- Each pane has its own header with the screen's title and controls. The pane in use is marked.
- Clicking or focusing inside a pane makes it the one in use. Picking a tab or sidebar entry changes that pane; picking a
  screen already visible in the other pane moves focus there instead.
- Closing a pane keeps its tab. Closing a visible screen's tab ends the split.
- The divider drags, with a minimum pane width. *My call:* when the window is too narrow for both, only the pane in use
  shows, and the split returns when there is room.

## Design: Git file list
- A hide button at the top of the list collapses it to the 40px strip that the right-hand "File details" panel already
  uses; clicking the strip brings it back. Shown on the left, in the shared `FileExplorer`, so Local and GitHub both get it.
- The file tabs and preview take the freed width. The list keeps its filter, open folders and scroll.
- The choice is saved separately for Local and GitHub, beside the existing `railOpen` settings.
- *My call:* Ctrl+[ toggles it, pairing with Ctrl+] for File details.
- Search in files shows its results in this column, so starting a search brings the list back.

## Constraints
1. **No remounting.** Moving a screen between hidden, left and right must not remount it. Keep screens as siblings in a
   stable order and place them with CSS.
2. **Own scrolling.** Each screen gets its own scroll container. Its position must survive being hidden.
3. **Visible and in use are different.** `active` means the pane in use (keys, paste, drop, find). A new `visible` means
   on screen (polling, timers). Apps may run in an older shell, so `visible` defaults to `active`.
4. **Window-wide listeners.** Every document or window key, paste and drop listener in a screen must follow `active`.
   Documents' paste and drop, and the shared `useFindShortcut`, are known cases. Dropping a file acts on the pane under
   the pointer.
5. **Fresh data.** Several screens read storage only when mounted, and Planner also saves when unmounted. Each screen must
   save pending edits on hide and pick up outside changes. Planner beside Tasks is the case to prove.
6. **Confidential items.** Tasks and Planner unlock until their page is left. Being hidden counts as leaving: lock again.
7. **Links into an open screen.** Planner, Tasks and Pull Requests read `window.NexusMDNav` on mount. They must also take a
   link when already open.
8. **Width.** `@media` rules in Planner and the dashboard follow the window; they need container queries to fit a pane.
9. **Errors.** Each screen gets its own error boundary, so one failing does not take the others down. Errors must be filed
   under the screen that threw, not the last one rendered (`setActiveModule`).
10. **Seen marks.** Work marks items as seen from the current `view`; this follows the pane in use.

## Delivery
1. The Git file list: independent and small.
2. Tabs, including constraints 1 to 7, 9 and 10 for every screen.
3. Side by side, including the width work.

Each step is usable on its own.

## Testing
- Unit: the tab and split model (open, close, neighbour, reorder, split, narrow window, restore, switched-off apps).
- Component: `active` and `visible` per pane; the close prompt; links into an open screen; locking on hide; the Git list
  hiding, its saved choice and its key.
- End to end: open a file in Documents and scroll, visit Git, return, and find the same file, scroll and view. The same for
  a screen that used the shared scroller. Split them, then paste and press Ctrl+F in each pane.
- Planner beside Tasks: a change in one shows in the other and is not overwritten.

## Left to the builder
Styling within the existing design, minimum widths, accessible roles (a `tablist` is expected), and where the tab model lives.
