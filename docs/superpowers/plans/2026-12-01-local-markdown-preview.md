# Local Markdown Preview Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Markdown files in the Git page's local Files tab can be read formatted, as in the GitHub view.

**Architecture:** The GitHub view's Markdown check and renderer move into `file-preview.jsx`, and both views use them. The local preview adds `preview` to the view it already remembers for each worktree. A second, separate change in the shared renderer keeps task-list checkboxes visible.

**Tech Stack:** React 18, Vitest 4 + Testing Library, marked 9.1.6, DOMPurify, Playwright (Electron).

**Spec:** `docs/superpowers/specs/2026-12-01-local-markdown-preview-design.md`

## Global Constraints

- Markdown means a path ending `.md` or `.markdown`, any letter case.
- Preview uses the strict renderer: `<MarkdownPreview markdown={text} strict ctrlWheel={false} />`.
- A file opens as Source. The view is remembered per worktree for the session only.
- Files that are not Markdown behave as they do now (`File | Diff`, aria label `File or diff`).
- Branch: `claude/local-md-preview`. Commit messages end `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. No push or pull request without the user's go-ahead.
- Memory on this machine is short: run Vitest with `--maxWorkers=3`, in the foreground.

## Review Focus

1. A remembered view that does not fit the next file (Preview, then a script; Diff, then an unchanged Markdown file): the text shows and one tab is selected.
2. The file is edited on disk while Preview is open: Preview shows the new text.
3. Markdown from someone else's repository carries a form or script: neither reaches the page.
4. A link to another file in the repository is clicked: nothing happens, and the app does not navigate away.
5. A search result is opened while Preview is showing: Source appears with the find bar filled.

---

### Task 1: Source | Preview for local Markdown files

**Files:**
- Modify: `modules/git/src/renderer/file-preview.jsx`
- Modify: `modules/git/src/renderer/files-pane.jsx` (`LocalPreview`, the `fileViews` comment)
- Modify: `modules/git/src/renderer/github/github-files.jsx` (use the shared helpers; drop its own `isMarkdown`)
- Test: `modules/git/src/renderer/files-pane.test.jsx`, `apps/desktop/e2e/git-layout.spec.js`

**Interfaces:**
- Produces, exported from `file-preview.jsx`:
  - `isMarkdownPath(path: string): boolean`
  - `renderMarkdown(text: string): JSX.Element` — `<div className="nx-gw-fx-md">` holding the strict `MarkdownPreview`.
- `LocalPreview` shows an effective view: `'preview'` when Markdown and the stored view is `'preview'`; else `'diff'` when the file is changed, not an image, and the stored view is `'diff'`; else `'file'`.
- Switch: Markdown → aria label `Source or preview`, options `file`/"Source", `preview`/"Preview", and `diff`/"Diff" when changed. Other changed files → unchanged. The text size buttons show in Source and Preview.

- [ ] **Step 1: Write the failing tests** — append to `files-pane.test.jsx`

```jsx
describe('FilesPane Markdown preview', () => {
  const change = (area, path, xy) => ({ id: `${area}\0${path}`, path, originalPath: null, area, xy, sub: 'N...' })
  const changed = [change('unstaged', 'README.md', '.M'), change('unstaged', 'src/app.jsx', '.M')]
  const tabs = () => screen.queryAllByRole('tab').map(t => t.textContent)
  const selected = () => screen.queryAllByRole('tab').filter(t => t.getAttribute('aria-selected') === 'true').map(t => t.textContent)
  const tab = name => fireEvent.click(screen.getByRole('tab', { name }))
  const open = async (text, options) => {
    const s = setup(options)
    s.adapter.readFile.mockImplementation(async () => ({ text }))
    fireEvent.click(await row('README.md'))
    await screen.findByLabelText('Preview of README.md')
    return s
  }

  it('opens a Markdown file as Source, and shows it formatted in Preview', async () => {
    await open('# Title\n\nhello')
    expect(screen.getByRole('tablist', { name: 'Source or preview' })).toBeTruthy()
    expect(tabs()).toEqual(['Source', 'Preview'])
    expect(selected()).toEqual(['Source'])
    tab('Preview')
    expect((await screen.findByRole('heading', { name: 'Title' })).closest('.nx-gw-fx-md')).toBeTruthy()
    expect(screen.queryByLabelText('Preview of README.md')).toBeNull()
    expect(screen.getByRole('group', { name: 'Text size' })).toBeTruthy()
    tab('Source')
    expect(await screen.findByLabelText('Preview of README.md')).toBeTruthy()
  })

  it('adds Diff for a changed Markdown file', async () => {
    await open('# Title', { changes: changed })
    expect(tabs()).toEqual(['Source', 'Preview', 'Diff'])
    tab('Diff')
    expect(await screen.findByRole('region', { name: 'Diff' })).toBeTruthy()
    tab('Preview')
    expect(await screen.findByRole('heading', { name: 'Title' })).toBeTruthy()
  })

  it('shows a file that has no preview as its text, with File selected', async () => {
    await open('# Title', { changes: changed })
    tab('Preview')
    fireEvent.click(await row('src'))
    fireEvent.click(await row('app.jsx'))
    expect(await screen.findByLabelText('Preview of src/app.jsx')).toBeTruthy()
    expect(tabs()).toEqual(['File', 'Diff'])
    expect(selected()).toEqual(['File'])
  })

  it('shows an unchanged Markdown file as Source after Diff was picked on another file', async () => {
    const s = setup({ changes: [change('unstaged', 'src/app.jsx', '.M')] })
    fireEvent.click(await row('src'))
    fireEvent.click(await row('app.jsx'))
    fireEvent.click(await screen.findByRole('tab', { name: 'Diff' }))
    fireEvent.click(await row('README.md'))
    expect(await screen.findByLabelText('Preview of README.md')).toBeTruthy()
    expect(selected()).toEqual(['Source'])
    expect(s.adapter.readFile).toHaveBeenCalledWith(repo, repo.path, registered, 'README.md')
  })

  it('updates the preview when the file changes on disk', async () => {
    let text = '# Before'
    const adapter = { files: vi.fn(async () => ({ files, truncated: false })), readFile: vi.fn(async () => ({ text })) }
    const pane = version => <FilesPane adapter={adapter} repo={repo} worktreePath={repo.path} registered={registered} version={version} />
    const { rerender } = render(pane(1))
    fireEvent.click(await row('README.md'))
    await screen.findByLabelText('Preview of README.md')
    tab('Preview')
    await screen.findByRole('heading', { name: 'Before' })
    text = '# After'
    rerender(pane(2))
    expect(await screen.findByRole('heading', { name: 'After' })).toBeTruthy()
  })

  it('keeps forms and scripts from the file off the page', async () => {
    await open('# Title\n\n<form action="https://evil.example"><button>Go</button></form>\n\n<script>window.hacked = 1</script>')
    tab('Preview')
    await screen.findByRole('heading', { name: 'Title' })
    expect(document.querySelector('.nx-gw-fx-md form, .nx-gw-fx-md button, .nx-gw-fx-md script, .nx-gw-fx-md [action]')).toBeNull()
  })

  it('does not navigate when a link to another file is clicked', async () => {
    await open('[guide](docs/guide.md)')
    tab('Preview')
    expect(fireEvent.click(await screen.findByRole('link', { name: 'guide' }))).toBe(false)
  })

  it('switches to Source, with the term in the find bar, when a search result is opened', async () => {
    const s = await open('one\ntwo\n')
    s.adapter.grep = vi.fn(async () => ({ results: [{ path: 'README.md', matches: [{ line: 2, text: 'two', start: 0, end: 3 }] }], capped: false }))
    tab('Preview')
    fireEvent.click(screen.getByRole('button', { name: /search in files/i }))
    fireEvent.change(screen.getByLabelText('Search text'), { target: { value: 'two' } })
    fireEvent.keyDown(screen.getByLabelText('Search text'), { key: 'Enter' })
    fireEvent.click((await screen.findByText('README.md', { selector: '.nx-gw-search-file' })).closest('[role="group"]').querySelector('button'))
    await waitFor(() => expect(screen.getByLabelText('Find in file').value).toBe('two'))
    expect(selected()).toEqual(['Source'])
  })
})
```

- [ ] **Step 2: Run and watch them fail**

Run: `npx vitest run --project git --maxWorkers=3 files-pane`
Expected: the new tests that look for the `Preview` tab or the `Source or preview` switch FAIL; existing tests pass.

- [ ] **Step 3: Implement** the two exports in `file-preview.jsx`, use them in `github-files.jsx`, and add the effective view, the switch and `renderText` to `LocalPreview`, per Interfaces.

- [ ] **Step 4: Run the Git tests**

Run: `npx vitest run --project git --maxWorkers=3`
Expected: all pass, including the existing GitHub Markdown tests.

- [ ] **Step 5: Add the real-app test** to `apps/desktop/e2e/git-layout.spec.js`

```js
test('a local Markdown file can be read formatted', async () => {
  const dir = makeRepo()
  try {
    const { win, close } = await launchApp({ seed: seed(dir, 'files') })
    try {
      await openGit(win)
      await win.getByRole('treeitem').filter({ hasText: 'README.md' }).click({ timeout: 30_000 })
      await win.getByRole('tab', { name: 'Preview' }).click()
      await expect(win.locator('.nx-gw-fx-md h1')).toHaveText('Hello again')
    } finally { await close() }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
```

- [ ] **Step 6: Run it**

Run: `npm -w apps/desktop run e2e -- git-layout.spec.js`
Expected: 5 passed.

- [ ] **Step 7: Commit** the spec, this plan and the task's files: `feat(git): preview Markdown files in local repositories`

---

### Task 2: Task-list checkboxes stay visible in strict rendering

**Files:**
- Modify: `packages/ui/src/views/markdown-preview.jsx` (`renderPreview`)
- Test: `packages/ui/src/views/markdown-preview.test.jsx`

**Interfaces:**
- `renderPreview(el, markdown, hljs, { strict })` keeps its signature. When `strict`, a task-list marker renders as `<span role="img" aria-label="Checked">☑</span>` or `<span role="img" aria-label="Not checked">☐</span>` (marked renderer `checkbox(checked)`). When not strict, output is unchanged.

- [ ] **Step 1: Write the failing test**

```jsx
describe('task lists', () => {
  const MD = '- [x] done\n- [ ] todo\n'
  const el = strict => render(<MarkdownPreview markdown={MD} strict={strict} />).container.querySelector('.md-content')

  it('shows which items are ticked under strict rendering, with no inputs', () => {
    const box = el(true)
    expect(box.querySelector('input')).toBeNull()
    expect([...box.querySelectorAll('li')].map(li => li.textContent.trim())).toEqual(['☑ done', '☐ todo'])
    expect([...box.querySelectorAll('[role="img"]')].map(m => m.getAttribute('aria-label'))).toEqual(['Checked', 'Not checked'])
  })

  it('keeps real checkboxes otherwise', () => {
    expect(el(false).querySelectorAll('input[type="checkbox"]')).toHaveLength(2)
  })
})
```

- [ ] **Step 2: Run and watch it fail**

Run: `npx vitest run --project ui --maxWorkers=3 markdown-preview`
Expected: the strict test FAILS (items read `done`, `todo`).

- [ ] **Step 3: Implement** the renderer override in `renderPreview`, passed to `new Marked(...)` only when `strict`.

- [ ] **Step 4: Run the whole suite**, in batches (`--project` names from `vitest.config.js`), `--maxWorkers=3`.

Expected: 0 failures.

- [ ] **Step 5: Commit** `fix(ui): show task-list ticks in strict Markdown`
