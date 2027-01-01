# Hideable Git File List Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the user collapse the file list in Git Workspace's Files tab (Local and GitHub) to a 40px strip, and bring it back.

**Architecture:** A saved `view.treeOpen` setting sits beside `view.railOpen`, read through a `useTreeOpen` hook that shares its code with `useRail`. `FileExplorer` takes the state as props, keeps the list mounted but hidden, and shows a strip in its place.

**Tech Stack:** React 18, Vitest, Testing Library, plain CSS.

**Spec:** `docs/superpowers/specs/2027-01-01-screen-tabs-and-split-design.md`, section "Design: Git file list" (delivery step 1). Screen tabs and side by side get their own plans afterwards.

## Global Constraints

- All changes stay in `modules/git`. Its app can run in an older shell, so it must not need a new `@nexusmd/ui` export or icon.
- Local and GitHub remember their choice separately. Both start open.
- Shortcut: Ctrl+[ (Cmd+[ on macOS), only while that Files tab is on screen, and not over a modal dialog.
- Exact names: `Hide file list`, `Show file list`; the strip's visible label is `Files`.
- The list keeps its filter, open folders, scroll and search results while hidden, so it is hidden, never unmounted.
- "Search in files" is inside the list, so a hidden list has no way to start a search. The spec's "starting a search brings the list back" therefore needs no code.

## Review Focus

1. A Dashboard shortcut to a folder while the list is hidden: the list must reappear, or the shortcut seems to do nothing (Task 3).
2. Hiding with focus inside the list: focus must move to the strip, and back to the filter on showing, not be lost (Task 2).
3. Hiding with a filter typed in: the filter and the matching rows are still there on return (Task 2).
4. Settings saved by an earlier version, or damaged: the list starts open (Task 1).
5. File details and the file list both hidden: the preview takes all the remaining width (Task 2, by eye in Task 3).

## Before starting

- [ ] Create a branch: `git switch -c feat/git-hide-file-list`
- [ ] Install dependencies from the repo root (this worktree has none): `npm ci`
- [ ] Baseline: `cd modules/git && npx vitest run`. Expected: all pass. Record any failure that is already there.

Run every test command below from `modules/git`.

---

### Task 1: The saved choice and its key

**Files:**
- Modify: `modules/git/src/renderer/git-config.js` (defaults near line 29, `view` normalising near line 68)
- Modify: `modules/git/src/renderer/use-rail.js`
- Test: `modules/git/src/renderer/git-config.test.js`, and the existing `use-rail` test file

**Interfaces:**
- Produces:
  - `DEFAULT_TREE_OPEN = Object.freeze({ files: true, githubFiles: true })`, exported from `git-config.js`
  - `view.treeOpen: { files: boolean, githubFiles: boolean }` on `getGitConfig()`
  - `treeShownFor(view, plan) -> treeOpen`, exported from `git-config.js`
  - `useTreeOpen(kind: 'files' | 'github-files', { active = true, rootRef = null } = {}) -> { open: boolean, toggle: () => void }`, exported from `use-rail.js`

- [ ] **Step 1: Write the failing tests**

In `git-config.test.js`:

```js
it('keeps which file lists are open, and starts them open when unset or damaged', () => {
  expect(getGitConfig().view.treeOpen).toEqual({ files: true, githubFiles: true })
  setGitConfig({ view: { ...getGitConfig().view, treeOpen: { files: false } } })
  expect(getGitConfig().view.treeOpen).toEqual({ files: false, githubFiles: true })
  setGitConfig({ view: { ...getGitConfig().view, treeOpen: 5 } })
  expect(getGitConfig().view.treeOpen).toEqual({ files: true, githubFiles: true })
})

it('a shortcut to a folder shows the file list it points into; one to a file leaves it alone', () => {
  const view = { treeOpen: { files: false, githubFiles: false } }
  expect(treeShownFor(view, { kind: 'local', selected: null })).toEqual({ files: true, githubFiles: false })
  expect(treeShownFor(view, { kind: 'github', selected: null })).toEqual({ files: false, githubFiles: true })
  expect(treeShownFor(view, { kind: 'local', selected: 'a.js' })).toEqual(view.treeOpen)
})
```

In the `use-rail` tests, with the same `localStorage.clear()` and `cleanup` setup:

```js
describe('useTreeOpen', () => {
  const press = key => act(() => { fireEvent.keyDown(window, { key, ctrlKey: true }) })

  it('starts open, and Ctrl+[ toggles it without touching the right-hand panel', () => {
    const tree = renderHook(() => useTreeOpen('files'))
    const rail = renderHook(() => useRail('files'))
    press('[')
    expect(tree.result.current.open).toBe(false)
    expect(rail.result.current.open).toBe(true)
    press(']')
    expect(tree.result.current.open).toBe(false)
    expect(rail.result.current.open).toBe(false)
  })

  it('remembers Local and GitHub separately', () => {
    const a = renderHook(() => useTreeOpen('github-files'))
    act(() => a.result.current.toggle())
    expect(getGitConfig().view.treeOpen).toEqual({ files: true, githubFiles: false })
  })

  it('ignores Ctrl+[ while its tab is hidden', () => {
    const box = document.createElement('div')
    box.style.display = 'none'
    document.body.appendChild(box)
    const a = renderHook(() => useTreeOpen('files', { rootRef: { current: box } }))
    press('[')
    expect(a.result.current.open).toBe(true)
    box.remove()
  })
})
```

- [ ] **Step 2: Run them and see them fail**

Run: `npx vitest run src/renderer/git-config.test.js src/renderer/use-rail.test`
Expected: FAIL; `treeOpen` is undefined, `treeShownFor` and `useTreeOpen` do not exist.

- [ ] **Step 3: Add `treeOpen` to `git-config.js`**

Add `DEFAULT_TREE_OPEN` and put it in `DEFAULT_GIT_CONFIG.view`. Move the one-line `railOpen` normaliser into a local helper `openFlags(saved, defaults)` and use it for both settings. Add `treeShownFor`: when `plan.selected` is empty, return a copy of `view.treeOpen` with `githubFiles` (for `plan.kind === 'github'`) or `files` (for `'local'`) set to `true`; otherwise return `view.treeOpen`.

- [ ] **Step 4: Add `useTreeOpen` to `use-rail.js`**

Move the body of `useRail` into an unexported `useOpenFlag(section, shortcut, kind, { active, rootRef })`. `useRail` calls it with `'railOpen'` and `']'`, `useTreeOpen` with `'treeOpen'` and `'['`. `useRail` must behave exactly as before, including its hidden-tab and modal checks.

- [ ] **Step 5: Run the tests and see them pass**

Run: `npx vitest run src/renderer/git-config.test.js src/renderer/use-rail.test`
Expected: PASS, including the existing `useRail` tests unchanged.

- [ ] **Step 6: Commit**

```bash
git add src/renderer/git-config.js src/renderer/git-config.test.js src/renderer/use-rail*
git commit -m "feat(git): remember whether the file list is open, with Ctrl+["
```

---

### Task 2: The explorer hides its list

**Files:**
- Modify: `modules/git/src/renderer/file-explorer.jsx` (props near line 87, markup from the `<section>` to `PaneResizer`)
- Modify: `modules/git/src/renderer/git-workspace.css` (near lines 290 and 709)
- Test: `modules/git/src/renderer/file-explorer.test.jsx`

**Interfaces:**
- Produces: `FileExplorer` props `treeOpen = true` and `onTreeToggle = null`. With `onTreeToggle` null there is no hide button, and `treeOpen` is treated as true.

- [ ] **Step 1: Write the failing tests**

```jsx
describe('FileExplorer hiding its list', () => {
  function Hideable() {
    const [open, setOpen] = React.useState(true)
    return <FileExplorer rootName="A" files={FILES} viewKey="k" preview={p => <div>{`preview of ${p}`}</div>} treeOpen={open} onTreeToggle={() => setOpen(o => !o)} />
  }
  const hide = () => fireEvent.click(screen.getByRole('button', { name: 'Hide file list' }))
  const reveal = () => fireEvent.click(screen.getByRole('button', { name: 'Show file list' }))

  it('hides the list and its divider behind a strip, and keeps the open file', () => {
    render(<Hideable />)
    fireEvent.click(row('README.md'))
    hide()
    expect(screen.queryByRole('tree')).toBeNull()
    expect(screen.queryByRole('separator', { name: 'Resize file tree' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Show file list' }).getAttribute('aria-expanded')).toBe('false')
    expect(screen.getByText('preview of README.md')).toBeTruthy()
  })

  it('comes back with its filter and rows', () => {
    render(<Hideable />)
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter files' }), { target: { value: 'ref' } })
    hide()
    reveal()
    expect(screen.getByRole('searchbox', { name: 'Filter files' }).value).toBe('ref')
    expect(rows()).toEqual(['docs', 'api', 'ref.md'])
  })

  it('moves focus from the list to the strip, and back to the filter', () => {
    render(<Hideable />)
    screen.getByRole('button', { name: 'Hide file list' }).focus()
    hide()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Show file list' }))
    reveal()
    expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Filter files' }))
  })

  it('offers no hide button unless it can be toggled', () => {
    show()
    expect(screen.queryByRole('button', { name: 'Hide file list' })).toBeNull()
  })
})
```

Import `React` in the test file.

- [ ] **Step 2: Run them and see them fail**

Run: `npx vitest run src/renderer/file-explorer.test.jsx`
Expected: FAIL; no "Hide file list" button.

- [ ] **Step 3: Change the markup**

- Add the hide button last in `.nx-gw-fx-tools`: class `nx-gw-fx-tool`, icon `panel-right-close`, title `Hide file list (Ctrl+[)`.
- When closed, set `data-tree="closed"` on the section, put `hidden` and an inline `display: none` on `.nx-gw-fx-side` (its CSS `display: flex` would beat `hidden` alone), and do not render `PaneResizer`.
- When closed, render the strip before `.nx-gw-fx-side`: a button with classes `nx-rail-strip nx-gw-fx-strip`, `aria-expanded="false"`, `aria-label="Show file list"`, title `Show file list (Ctrl+[)`, icon `panel-right-open`, and a `nx-rail-strip-label` span reading `Files`.
- Move focus in a layout effect that runs when the open state changes, not on first render. When closing, focus the strip only if focus was inside the list. When opening, focus the filter only if focus was on the strip. The elements being removed or hidden lose focus first, so record where focus is during the render that makes the change.
- Describe the two props in the component's comment.

- [ ] **Step 4: Add the CSS**

After the `.nx-gw-fx[data-rail]` rule:

```css
/* The file list hidden: a 40px strip in its place, no divider. */
.nx-gw-fx[data-tree="closed"] { grid-template-columns: 40px minmax(0, 1fr); }
.nx-gw-fx[data-rail][data-tree="closed"] { grid-template-columns: 40px minmax(0, 1fr) min(var(--gw-rail, 290px), 30%); }
.nx-gw-fx-strip { border-left: 0; border-right: 1px solid var(--border); }
/* The icons are drawn for a right-hand panel; this one is on the left. */
.nx-gw-fx-strip > svg, .nx-gw-fx-hide > svg { transform: scaleX(-1); }
```

Give the hide button the extra class `nx-gw-fx-hide`.

- [ ] **Step 5: Run the tests and see them pass**

Run: `npx vitest run src/renderer/file-explorer.test.jsx`
Expected: PASS, including the existing tests.

- [ ] **Step 6: Commit**

```bash
git add src/renderer/file-explorer.jsx src/renderer/file-explorer.test.jsx src/renderer/git-workspace.css
git commit -m "feat(git): let the file explorer hide its list"
```

---

### Task 3: Turn it on for Local and GitHub

**Files:**
- Modify: `modules/git/src/renderer/files-pane.jsx` (near lines 231 and 341)
- Modify: `modules/git/src/renderer/github/github-files.jsx` (near lines 60 and 111)
- Modify: `modules/git/src/renderer/view-git.jsx` (the `openReq` effect)
- Test: `modules/git/src/renderer/files-pane.test.jsx`, `modules/git/src/renderer/github/github-files.test.jsx`

**Interfaces:**
- Consumes: `useTreeOpen`, `treeShownFor` (Task 1); `treeOpen`, `onTreeToggle` (Task 2).

- [ ] **Step 1: Write the failing tests**

One in each test file, using that file's existing render helper and waiting for its files to load:

- `files-pane.test.jsx`, "hides the file list and remembers it": click `Hide file list`; expect `getGitConfig().view.treeOpen` toEqual `{ files: false, githubFiles: true }` and a `Show file list` button. Unmount and render again; expect `Show file list` again. Press Ctrl+[ on `window`; expect `Hide file list`.
- `github-files.test.jsx`, "hides its file list separately from Local's": click `Hide file list`; expect `treeOpen` toEqual `{ files: true, githubFiles: false }`.

Clear `localStorage` before each so the saved choice does not leak into other tests.

- [ ] **Step 2: Run them and see them fail**

Run: `npx vitest run src/renderer/files-pane.test.jsx src/renderer/github/github-files.test.jsx`
Expected: FAIL; no "Hide file list" button.

- [ ] **Step 3: Connect both panes**

Call `useTreeOpen('files', { rootRef })` in `files-pane.jsx` and `useTreeOpen('github-files', { rootRef })` in `github-files.jsx`, beside each `useRail`. Pass `treeOpen={tree.open} onTreeToggle={tree.toggle}` to `FileExplorer`.

- [ ] **Step 4: Show the list for a folder shortcut**

In the `openReq` effect of `view-git.jsx`, add `treeOpen: treeShownFor(current, plan)` to the `view` passed to `setGitConfig` in both the `local` and the `github` branch. Task 1 tests the rule itself.

- [ ] **Step 5: Run the whole module's tests**

Run: `npx vitest run`
Expected: PASS, apart from any failure recorded in the baseline.

- [ ] **Step 6: Check it in the running desktop app**

In Files, on both Local and GitHub:
- Hide and show the list with the button and with Ctrl+[. The icons point the right way.
- Scroll the list, hide it, show it: the scroll position is kept.
- Hide File details as well: the preview fills the remaining width, with no gap where the divider was.
- Hide the list, then open a Dashboard shortcut to a folder: the list is back, with that folder open.

If the app cannot be run, say so rather than marking this done.

- [ ] **Step 7: Commit**

```bash
git add src/renderer/files-pane.jsx src/renderer/files-pane.test.jsx src/renderer/github/github-files.jsx src/renderer/github/github-files.test.jsx src/renderer/view-git.jsx
git commit -m "feat(git): hide the file list on Local and GitHub"
```

---

## Not in this plan

Releasing the Git app (`chore(git): release app …`), pushing, and opening a pull request. Ask first.
