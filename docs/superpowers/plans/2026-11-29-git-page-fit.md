# Git Page Fit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the Git page's repository list be hidden on GitHub, make the page fit a window about 1000px wide, and let the file preview's text size be changed.

**Architecture:** The GitHub view reads the same saved `view.list` setting as the Local view, and swaps the repository name for a menu while the list is hidden. Fitting is CSS plus two `data-*` attributes. Text size reuses `@nexusmd/ui`'s shared Markdown text size; `CodeEditor` gains a `fontSize` prop.

**Tech Stack:** React 18, Vitest with Testing Library (jsdom), CodeMirror 6, Playwright (Electron).

**Spec:** `docs/superpowers/specs/2026-11-29-git-page-fit-design.md`

## Global Constraints

- Work on branch `claude/git-page-fit`, cut from `origin/master`. The Android widget changes (`apps/app/**`) are never staged on it.
- Local commits only. No push, pull request, merge or release without the user's go-ahead.
- Button names are exactly "Hide repositories" and "Show repositories"; the setting is `view.list` (`'shown'` | `'hidden'`), shared by Local and GitHub.
- Text size reuses `TextSizeControls`, `useMarkdownTextSize`, `useCtrlWheelTextSize` from `@nexusmd/ui` (steps 70–200%, remembered per profile, shared with Documents and the Editor). No second setting.
- The source view's size is 12px at 100%.
- File tree: at most 35% of the files box. GitHub Files margins: `10px 12px 12px`.
- Git Workspace keeps working in a shell without top-bar controls.
- No change to diffs' text size, the Android app, or the web app's own screens.
- Commit messages end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Review Focus

- A window under 720px wide with the list hidden: the details must take the whole height, not the 40% row the list used (Task 1).
- Work has no repositories ticked and the list is hidden: the page draws without a crash or an empty menu (Task 1).
- Dozens of repositories or a very long name in the menu: it scrolls, and is not clipped by the heading (Task 2).
- Ctrl+scroll on a preview that loads after the screen is drawn: it still changes the size, by one step (Task 3).
- Rendered Markdown under Ctrl+scroll: one step per notch, not two from two listeners (Task 3).

---

### Task 1: Hide the repository list on GitHub

**Files:**
- Modify: `modules/git/src/renderer/git-bar.jsx` (`GitTopbarControls`)
- Modify: `modules/git/src/renderer/github/github-tab.jsx`
- Modify: `modules/git/src/renderer/git-workspace.css`
- Test: `modules/git/src/renderer/git-bar.test.jsx`, `modules/git/src/renderer/github/github-tab.test.jsx`

**Interfaces:**
- Consumes: `bar.listHidden`, `bar.onToggleList` (already published by `view-git.jsx` in both views); `PopoverMenu({ label, items, align, buttonClassName, menuLabel })`.
- Produces: `.nx-gw-body[data-list="hidden"]` on GitHub when hidden; heading class `nx-gw-repo-menu` with button class `nx-gw-repo-pick`.

- [ ] **Step 1: Write the failing tests**

In `git-bar.test.jsx`, replace the test `on GitHub shows only the repository note`:

```js
  it('on GitHub shows the repository note and the list button, and none of the local actions', () => {
    const b = bar({ onGithub: true, repoNote: '2 repositories from Work\'s GitHub connection' })
    render(<GitTopbarControls bar={b} />)
    expect(screen.getByText("2 repositories from Work's GitHub connection")).toBeTruthy()
    for (const name of [/Jump to branch/, 'Fetch all', /^Pull all/, 'Refresh']) expect(screen.queryByRole('button', { name })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Hide repositories' }))
    expect(b.onToggleList).toHaveBeenCalledTimes(1)
  })
```

and add to `describe('the top bar layout rules')`:

```js
  it('gives the details the whole height with the list hidden, however narrow the page', () => {
    expect(rule('.nx-gw-body[data-list="hidden"]')).toMatch(/grid-template-rows:\s*minmax\(0, 1fr\)/)
  })
```

In `github-tab.test.jsx`, add inside `describe('GithubTab')`:

```js
  describe('with the repository list hidden', () => {
    const hide = () => setGitConfig({ view: { ...getGitConfig().view, list: 'hidden' } })

    it('drops the list and its divider, and changes repository from the name', async () => {
      hide()
      setup()
      expect(screen.queryByRole('list', { name: 'GitHub repositories' })).toBeNull()
      expect(screen.queryByRole('separator', { name: 'Resize repository list' })).toBeNull()
      expect(document.querySelector('.nx-gw-body').getAttribute('data-list')).toBe('hidden')
      fireEvent.click(screen.getByRole('button', { name: 'acme/web ▾' }))
      const menu = screen.getByRole('menu', { name: 'Repositories' })
      const web = within(menu).getByRole('menuitemradio', { name: /^acme\/web/ })
      expect(web.getAttribute('aria-checked')).toBe('true')
      expect(web.textContent).toContain('2 open PRs')
      fireEvent.click(within(menu).getByRole('menuitemradio', { name: /^acme\/api/ }))
      expect(getGitConfig().view.githubRepo).toBe('acme/api')
      expect(screen.getByRole('button', { name: 'acme/api ▾' })).toBeTruthy()
      await flushPromises()
    })

    it('keeps the name as plain text while the list is shown', async () => {
      setup()
      expect(screen.getByRole('heading', { name: 'acme/web' })).toBeTruthy()
      expect(screen.queryByRole('button', { name: 'acme/web ▾' })).toBeNull()
      await flushPromises()
    })

    it('draws without a menu when Work has no repository ticked', async () => {
      hide()
      setup({ github: { repos: [], http, cached: { prs: [], issues: [] } } })
      expect(screen.queryByRole('button', { name: /▾$/ })).toBeNull()
      await flushPromises()
    })
  })
```

In the same file, the test `reads remotes again only when the registered repositories change` writes `list: 'hidden'` as its unrelated view change, which now removes the list it then looks in: change that write to `split: 0.5`.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm -w modules/git test -- git-bar github-tab`
Expected: FAIL: no "Hide repositories" button on GitHub, the hidden rule has no `grid-template-rows`, and the list is still drawn when hidden.

- [ ] **Step 3: Implement**

- `git-bar.jsx`: move the list toggle button out of the `!bar.onGithub` fragment so both views draw it.
- `github-tab.jsx`: `const listHidden = config.view.list === 'hidden'`. When hidden, render neither the `nav` nor the `PaneResizer`, and set `data-list="hidden"` (else `"github"`). When hidden and `chosen` is set, the heading is `<h3 className="nx-gw-repo-menu">` holding a `PopoverMenu` with `label={`${chosen} ▾`}`, `menuLabel="Repositories"`, `align="left"`, `buttonClassName="nx-gw-repo-pick"`, and one item per repository `{ label: repo, checked: repo === chosen, hint: plural(prsOf(repo).length, 'open PR', 'open PRs'), onSelect: () => choose(repo) }`. Otherwise the heading is as today.
- `git-workspace.css`: add `grid-template-rows: minmax(0, 1fr)` to `.nx-gw-body[data-list="hidden"]`; style `.nx-gw-repo-menu` (no margin, no `overflow: hidden`) and `.nx-gw-repo-pick` (the branch name's 16px/600 text on a borderless button, with a `:focus-visible` outline).

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm -w modules/git test`
Expected: PASS, whole module.

- [ ] **Step 5: Commit**

```bash
git add modules/git/src/renderer/git-bar.jsx modules/git/src/renderer/git-bar.test.jsx modules/git/src/renderer/github/github-tab.jsx modules/git/src/renderer/github/github-tab.test.jsx modules/git/src/renderer/git-workspace.css
git commit -m "feat(git): hide the repository list on GitHub and switch from the repository name"
```

---

### Task 2: Fit a narrow window

**Files:**
- Modify: `modules/git/src/renderer/git-workspace.css`
- Modify: `modules/git/src/renderer/github/github-tab.jsx` (repository `li`)
- Modify: `modules/git/src/renderer/github/github-repo-pane.jsx` (pane root)
- Create: `modules/git/src/renderer/github/github-layout.test.js`
- Test: also `modules/git/src/renderer/github/github-tab.test.jsx`

**Interfaces:**
- Consumes: `.nx-gw-repo-menu` from Task 1.
- Produces: `li.nx-gw-gh-repo[data-local]` on a repository with a local copy; `div.nx-gw-gh-pane[data-view="<tab id>"]`.

- [ ] **Step 1: Write the failing tests**

`github-layout.test.js` reads the stylesheet, as `git-bar.test.jsx` does (jsdom applies no layout):

```js
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'

const css = readFileSync(join(__dirname, '..', 'git-workspace.css'), 'utf8')
// The declarations of every one-line rule whose selector is exactly `sel`, outside container queries.
const rule = sel => css.split('\n').filter(l => l.startsWith(`${sel} {`)).map(l => l.slice(l.indexOf('{') + 1, l.lastIndexOf('}'))).join(';')

describe('the Git page in a narrow window', () => {
  it('keeps the file tree to 35% of the files box, with or without the details panel', () => {
    for (const sel of ['.nx-gw-fx', '.nx-gw-fx[data-rail]']) expect(rule(sel), sel).toMatch(/min\(var\(--gw-fx, 300px\), 35%\)/)
  })
  it('puts the Local button on the counts line, with room kept for it', () => {
    expect(rule('.nx-gw-gh-local')).toMatch(/bottom:\s*\d+px/)
    expect(rule('.nx-gw-gh-local')).not.toMatch(/\btop:/)
    expect(rule('.nx-gw-gh-repo[data-local] .nx-gw-row-meta')).toMatch(/padding-right:\s*\d+px/)
  })
  it('lets the header counts take their own width, so they move below the name instead of stacking', () => {
    expect(rule('.nx-gw-gh-head .nx-gw-dhead-meta')).toMatch(/flex:\s*1 1 auto/)
  })
  it('fills the window with the files box', () => {
    expect(rule('.nx-gw-gh-files .nx-gw-fx')).toMatch(/flex:\s*1 1 0/)
    expect(rule('.nx-gw-gh-files .nx-gw-fx')).not.toMatch(/70vh/)
    const view = rule('.nx-gw-gh-pane[data-view="files"] > .nx-gw-gh-view')
    expect(view).toMatch(/max-width:\s*none/)
    expect(view).toMatch(/padding:\s*10px 12px 12px/)
  })
  it('wraps the path bar, keeping its height as the minimum', () => {
    expect(rule('.nx-gw-pathbar')).toMatch(/flex-wrap:\s*wrap/)
    expect(rule('.nx-gw-pathbar')).toMatch(/min-height:\s*40px/)
  })
  it('scrolls a long repository menu', () => {
    expect(rule('.nx-gw-repo-menu .nx-gw-menu')).toMatch(/max-height:[^;]+;\s*overflow:\s*auto/)
  })
})
```

In `github-tab.test.jsx`, add:

```js
  it('marks the repositories that have a Local button, and the tab that is showing', async () => {
    setup()
    await screen.findByRole('button', { name: /^Open local copy [(]/ })
    expect(repoItem('acme/web').hasAttribute('data-local')).toBe(true)
    expect(repoItem('acme/api').hasAttribute('data-local')).toBe(false)
    const pane = document.querySelector('.nx-gw-gh-pane')
    expect(pane.getAttribute('data-view')).toBe('prs')
    fireEvent.click(screen.getByRole('tab', { name: 'Files' }))
    expect(pane.getAttribute('data-view')).toBe('files')
    await flushPromises()
  })
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm -w modules/git test -- github-layout github-tab`
Expected: FAIL on all six layout rules and the new attribute test.

- [ ] **Step 3: Implement**

- Set the two attributes in the JSX.
- CSS, editing the existing one-line rules where there is one:
  - `.nx-gw-fx` and `.nx-gw-fx[data-rail]`: `60%` → `35%`.
  - `.nx-gw-gh-local`: anchor with `bottom` instead of `top`; add the `data-local` meta padding.
  - `.nx-gw-gh-head .nx-gw-dhead-meta { flex: 1 1 auto; }`
  - `.nx-gw-gh-pane[data-view="files"] { flex: 1 1 0; min-height: 420px; }`; its `.nx-gw-gh-view` gets `flex: 1; min-height: 0; max-width: none; padding: 10px 12px 12px`; `.nx-gw-gh-files` gets `flex: 1; min-height: 0`; `.nx-gw-gh-files .nx-gw-fx` becomes `flex: 1 1 0; min-height: 360px; grid-template-rows: minmax(0, 1fr)`.
  - `.nx-gw-pathbar`: `flex-wrap: wrap; min-height: 40px; padding: 5px 14px; row-gap: 4px` in place of the fixed height; crumbs `flex: 1 1 200px`; `.nx-gw-pathbar-end { margin-left: auto }`; the last crumb may shrink with an ellipsis (`flex: 0 1 auto`).
  - `.nx-gw-repo-menu .nx-gw-menu { max-height: 60vh; overflow: auto; }`

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm -w modules/git test`
Expected: PASS, whole module.

- [ ] **Step 5: Commit**

```bash
git add modules/git/src/renderer/git-workspace.css modules/git/src/renderer/github
git commit -m "fix(git): the GitHub view fits a narrow window and the files fill it"
```

---

### Task 3: Preview text size

**Files:**
- Modify: `packages/editor-kit/src/code-editor.jsx`
- Modify: `modules/git/src/renderer/file-preview.jsx`
- Modify: `modules/git/src/renderer/github/github-files.jsx`, `modules/git/src/renderer/files-pane.jsx` (`LocalPreview`)
- Test: `packages/editor-kit/src/code-editor.test.jsx`, `modules/git/src/renderer/github/github-files.test.jsx`, `modules/git/src/renderer/files-pane.test.jsx`

**Interfaces:**
- Produces: `CodeEditor` prop `fontSize` (number of px, default `null` → 12px), carried as the CSS variable `--nx-code-size` on its host element.
- Produces: `PreviewTextSize()` exported from `file-preview.jsx`: the controls bound to the shared size, for a path bar.

- [ ] **Step 1: Write the failing tests**

`code-editor.test.jsx`:

```js
  it('draws at the font size it is given, and at its own without one', () => {
    const hostOf = c => c.querySelector('.cm-editor').parentElement
    const { container, rerender } = render(<CodeEditor value="x" language="text" ariaLabel="x" />)
    expect(hostOf(container).style.getPropertyValue('--nx-code-size')).toBe('')
    rerender(<CodeEditor value="x" language="text" ariaLabel="x" fontSize={15} />)
    expect(hostOf(container).style.getPropertyValue('--nx-code-size')).toBe('15px')
  })
```

In both git test files, the `CodeEditor` mock also takes `fontSize` and renders `data-size={fontSize}`.

`github-files.test.jsx`:

```js
describe('GithubFiles preview text size', () => {
  beforeEach(() => localStorage.clear())
  const md = { tree: [{ path: 'README.md', type: 'blob' }, { path: 'a.js', type: 'blob' }], truncated: false }
  const open = async (name = 'a.js') => {
    getGithubFile.mockResolvedValue({ text: '# Title', reason: null, url: '' })
    render(<GithubFiles repo="acme/web" client={clientWith(md)} branch="main" sha="abc" />)
    fireEvent.click(await row(name))
    return screen.findByRole('textbox', { name: `Preview of ${name}` })
  }
  const shownSize = () => screen.getByRole('button', { name: 'Reset text size' }).textContent

  it('offers the controls only once a file is picked', async () => {
    render(<GithubFiles repo="acme/web" client={clientWith(md)} branch="main" sha="abc" />)
    await screen.findByRole('tree', { name: 'web folders' })
    expect(screen.queryByRole('group', { name: 'Text size' })).toBeNull()
  })

  it('makes the source larger and smaller, and remembers the size', async () => {
    const box = await open()
    expect(box.getAttribute('data-size')).toBe('12')
    fireEvent.click(screen.getByRole('button', { name: 'Larger text' }))
    fireEvent.click(screen.getByRole('button', { name: 'Larger text' }))
    expect(shownSize()).toBe('125%')
    expect(box.getAttribute('data-size')).toBe('15')
    cleanup(); forgetExplorerViews()
    expect((await open()).getAttribute('data-size')).toBe('15')
  })

  it('changes one step per Ctrl+scroll on a file that loaded after the screen was drawn', async () => {
    const box = await open()
    fireEvent.wheel(box, { ctrlKey: true, deltaY: -100 })
    expect(shownSize()).toBe('110%')
    fireEvent.wheel(box, { deltaY: -100 })
    expect(shownSize()).toBe('110%')
  })

  it('sizes the rendered Markdown too, one step per Ctrl+scroll', async () => {
    await open('README.md')
    fireEvent.click(screen.getByRole('tab', { name: 'Preview' }))
    const heading = await screen.findByRole('heading', { name: 'Title' })
    fireEvent.wheel(heading, { ctrlKey: true, deltaY: -100 })
    expect(shownSize()).toBe('110%')
    expect(heading.closest('.md-content').style.fontSize).toBe('110%')
  })
})
```

`files-pane.test.jsx`, inside `describe('FilesPane preview')`:

```js
  it('changes the source text size, and offers no size control over a diff', async () => {
    localStorage.clear()
    setup({ changes })
    await pick('app.jsx')
    fireEvent.click(await screen.findByRole('button', { name: 'Smaller text' }))
    expect(screen.getByLabelText('Preview of src/app.jsx').getAttribute('data-size')).toBe('10.8')
    fireEvent.click(screen.getByRole('tab', { name: 'Diff' }))
    expect(screen.queryByRole('group', { name: 'Text size' })).toBeNull()
  })
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm -w packages/editor-kit test -- code-editor` and `npm -w modules/git test -- github-files files-pane`
Expected: FAIL: `--nx-code-size` is empty, and there is no "Text size" group.

- [ ] **Step 3: Implement**

- `CodeEditor`: THEME `fontSize: 'var(--nx-code-size, 12px)'`; set the variable on the host's style when `fontSize` is given; call `view.current?.requestMeasure()` in an effect on `fontSize`.
- `file-preview.jsx`: `PreviewTextSize()` renders `<TextSizeControls>` from `useMarkdownTextSize()`. `TextPreview` reads the same hook, passes `fontSize={Math.round(12 * size) / 100}` to `CodeEditor`, and wraps both its code and rendered branches in one small component that owns a ref and calls `useCtrlWheelTextSize` on it. It must be a component mounted with the content: the hook binds once on mount, and `TextPreview` mounts before the file has loaded.
- `github-files.jsx`: pass `ctrlWheel={false}` to `MarkdownPreview`; put `<PreviewTextSize />` in the path bar when a file is picked that is not an image (`isImagePath`).
- `files-pane.jsx`: put `<PreviewTextSize />` in `LocalPreview`'s path bar when neither an image nor the diff is showing.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm -w packages/editor-kit test` and `npm -w modules/git test`
Expected: PASS, both.

- [ ] **Step 5: Commit**

```bash
git add packages/editor-kit/src modules/git/src/renderer
git commit -m "feat(git): change the file preview's text size"
```

---

### Task 4: Verify in a real browser

**Files:**
- Modify: `apps/desktop/e2e/git-layout.spec.js`

**Interfaces:**
- Consumes: the "Larger text" button (Task 3), the 35% tree (Task 2).

- [ ] **Step 1: Add the end-to-end test**

```js
test('the file preview grows with Larger text, and the tree leaves it most of the box', async () => {
  const dir = makeRepo()
  try {
    const { win, close } = await launchApp({ seed: seed(dir, 'files') })
    try {
      await openGit(win)
      await win.getByRole('treeitem').filter({ hasText: 'README.md' }).click({ timeout: 30_000 })
      const size = () => win.locator('.nx-gw-fx-code .cm-content').evaluate(el => parseFloat(getComputedStyle(el).fontSize))
      await expect.poll(size).toBeCloseTo(12, 1)
      await win.getByRole('button', { name: 'Larger text' }).click()
      await expect.poll(size).toBeCloseTo(13.2, 1)
      const share = await win.locator('.nx-gw-fx').evaluate(el => el.querySelector('.nx-gw-fx-side').getBoundingClientRect().width / el.getBoundingClientRect().width)
      expect(share).toBeLessThanOrEqual(0.36)
    } finally { await close() }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
```

- [ ] **Step 2: Run it**

Run: `npm -w apps/desktop run e2e -- git-layout`
Expected: 3 passed.

- [ ] **Step 3: Look at the GitHub view**

The desktop tests have no GitHub connection, so render `GithubTab` with a fake client and the real stylesheet in a throwaway page under the session scratchpad, and screenshot it in a browser at 1015×1080 and 700×900, list shown and hidden, on the Files tab with a Markdown file picked.
Expected: no text overlaps; the counts are on one line; the files box ends within 16px of the window bottom; the file name is readable in the path bar; the repository menu is not clipped.
The throwaway page is not committed.

- [ ] **Step 4: Run everything**

Run: `npm test`
Expected: PASS. Name any failure in the report, including ones that also fail on `origin/master`.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/e2e/git-layout.spec.js
git commit -m "test(e2e): the Git preview's text size and tree width"
```
