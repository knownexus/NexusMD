# Tabs for git files (desktop Git Workspace, Android Repos) — design

## Intent
Reading code means flipping between a few files. Today both git file viewers show one file at a time: picking another
replaces it. The user wants several files open at once and quick switching between them, on desktop and Android. It is
for reading: no side-by-side view, no editing.

## Goals
- A row of tabs over the file being read; one click or tap switches.
- Opening a file reuses its tab when it is already open.
- Browsing does not pile up tabs (desktop: temporary tabs).
- Each tab comes back as it was left.

## Non-goals
- Side-by-side or split views.
- Editing. The Editor app keeps its own tabs; Git Workspace's existing "Open" (to the Editor) is unchanged.
- Keeping tabs across app restarts (they last for the session, like the rest of the Files tab's state today).
- Tabs in other places that show files (Documents, Editor, pop-out windows).

## Anti-goals
- A click that used to show a file now only adds a tab without showing it.
- Tabs that pile up while browsing the tree with the arrow keys or the search.
- Losing the File / Preview / Diff choice or the place in a file when switching.

## Approaches (chosen by the user)
- **Desktop.** Picked: tabs above the file preview in Git Workspace, with VS Code-style temporary tabs. Not picked:
  - turning the Recent list into tabs, because Recent is a history, not a chosen set, and cannot be closed;
  - sending files to the Editor's tabs, because that leaves Git Workspace and its Diff / Preview views.
- **Android.** Picked: A, a strip of tab chips at the top of the file viewer. Not picked: B, an "open files" button with
  a switcher sheet, because switching takes two taps instead of one.

## Design — desktop (Git Workspace)
**Where:** the tabs go in the shared `FileExplorer` (`modules/git/src/renderer/file-explorer.jsx`). It is used by the
Local Files tab (`files-pane.jsx`) and the GitHub tab (`github/github-files.jsx`), so both get tabs.

**The tab row** sits above the preview column (above `previewHead`). Each tab shows:
- the file name, with the folder added when two open tabs share a name (`a.js — src/`);
- a × to close it;
- italics while it is temporary;
- the change mark (as in the tree) on the Local tab.

**What opens or switches a tab:**
- Picking a file anywhere (the tree, the filter, the Recent / Changed lists, a search result, a Dashboard shortcut's seed)
  shows it.
  - If the file already has a tab, that tab becomes current; if it was temporary it stays temporary.
  - Otherwise the temporary tab, if there is one, is replaced by this file. If there is none, a new temporary tab is added
    to the right of the current one.
- The tree's selection follows the current tab, and selecting in the tree is a pick.
- *My call:* switching tabs (a click on a tab, Ctrl+Tab, closing one) is not a new pick. It selects the file in the tree
  and opens the folders above it so the selection shows, but it does not add the file to Recent, which stays a record of
  files picked. When the filter hides the current tab's file, the tree shows no selection; the tab still shows the file.

**When a temporary tab becomes a kept tab** (no longer replaced), and its italics go:
- a double-click on the tab or on the file's row in the tree;
- scrolling or selecting text in the preview;
- opening find in it, or switching its view (File / Preview / Diff);
- Enter on the picked row. Today Enter opens the file in the Editor (`onOpen`) as well; that stays.

**Each tab keeps its own:**
- view: File / Preview / Diff;
- scroll position;
- find state (term and open or closed);
- a jump target from a search result (line).

Today the view is stored once per worktree (`fileViews` keyed by `viewKey`). It moves to per tab. A newly opened tab
starts in the view the worktree's last tab used: the same default as today.

*My call:* only the current tab's preview is drawn. Switching re-reads the file, as a pick does today, and restores the
tab's view, scroll and find state. Previews are not kept alive hidden. Restoring the scroll is not the user scrolling,
so it never keeps a temporary tab.

**Closing:**
- × or middle-click closes a tab. Ctrl+W closes the current one when focus is in the preview or the tab row.
- After closing the current tab, the one to its right becomes current, else the one to its left.
- Closing the last tab leaves the preview empty, as today when nothing is picked.

**Keys** (when focus is in the tree, the preview or the tab row):
- Ctrl+Tab / Ctrl+Shift+Tab: next / previous tab;
- Ctrl+W: close the current tab.

**Scope and lifetime:**
- Tabs belong to the explorer's `viewKey` (the worktree on Local, the repo and branch on GitHub). They are kept beside the
  explorer's current per-view memory (open folders, picked file, filter, scroll), so switching worktree or repo and back
  restores them, for the session.
- A file that disappears from the list (deleted, or a branch switched) keeps its tab, which shows a "no longer in this
  worktree" note. It is closed by hand.

**Limit:** at most 12 tabs. Opening another closes the least recently used kept tab, never the current one.

**Seeding (Dashboard shortcuts, `seedExplorerView`):** a seeded `selected` opens that file as described above (its own
tab, or the temporary tab), so a shortcut always shows its file.

## Design — Android (Repos, `apps/app/src/git-view.jsx`)
**The strip** sits at the top of the file viewer: one chip per open file (name; folder added on a name clash; × on each),
scrolling sideways, with the current chip marked. Tapping a chip switches.

**Opening a file:**
- Tapping a file in a folder, a search result, or a shortcut target opens it.
- If the file already has a chip, that chip becomes current. Otherwise a new chip is added after the current one.
- There are no temporary chips on Android: a file opened by a tap is the one the user wanted to read. (Browsing happens
  in the folder list, not through the viewer, so chips do not pile up the way desktop clicks do.)

**Back** goes to the folder list, as today. The open files stay: opening any file brings back the strip with them. While
in the folder list, a small "Open files (n)" line at the top returns to the last current file.

*My call, with the screen's history (`git-layers.js`):*
- Switching chips replaces the current history entry rather than adding one, so Back still leaves the viewer in one step.
- Back lands where it does today for the file now showing: its folder, or the search sheet when it was opened from a
  search.
- A history entry for a file whose chip was closed is skipped.
- Closing the last chip acts like Back.
- "Open files (n)" adds an entry, as opening a file does.

**Each chip keeps its own:** scroll position, wrap / raw toggles, find state, jump target. The file text is cached per
open file for the session, so switching does not fetch it again.

**Scope:** the open files belong to the repo and branch. Changing either starts an empty set; going back to that repo and
branch in the same session restores its set. They last for the session.

**Limit:** at most 8 chips. Opening another closes the least recently used one, never the current one.

## Testing
- Unit tests for the tab model, shared by both platforms if it fits (a small core module), covering:
  - open, reuse, replace the temporary tab, keep, close (which tab becomes current), least-recently-used eviction;
  - per-tab view, scroll and find state.
- Desktop component tests:
  - the tab row and a pick switching it;
  - double-click to keep;
  - closing;
  - Ctrl+Tab;
  - the view per tab;
  - a seed opening a tab.
- An e2e step in `dashboard-shortcuts.spec`: a shortcut opens its file in a tab.
- Android component tests: the strip, tap to switch, close, Back keeping the set, a repo change clearing it.

## Left to the builder
- Styling and markup of the tab row and chips, within the existing Git Workspace and app styles.
- Whether the tab model is one core module used by both platforms, or one each.
- Exact accessible roles: a `tablist` of `tab`s is expected.
