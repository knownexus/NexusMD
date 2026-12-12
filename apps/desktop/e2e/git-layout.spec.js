import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchApp } from './launch.js'

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.invalid', ...args], { cwd, stdio: 'pipe' })

// A repository with one changed file at the root and one new file in a folder.
function makeRepo() {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'nexusmd-git-layout-')))
  git(dir, 'init', '-q', '-b', 'main')
  mkdirSync(join(dir, 'docs'))
  writeFileSync(join(dir, 'README.md'), '# Hello\n')
  writeFileSync(join(dir, 'docs', 'old.md'), 'old\n')
  git(dir, 'add', '.')
  git(dir, 'commit', '-qm', 'init')
  writeFileSync(join(dir, 'README.md'), '# Hello again\n')
  writeFileSync(join(dir, 'docs', 'new.md'), 'new\n')
  return dir
}
const seed = (dir, panel) => ({
  'profile:git.local': { repos: [{ name: 'Work', path: dir }], roots: null, dotfiles: null }, 'profile:git.config': {
    version: 1, repos: [{ name: 'Work', path: dir }], groups: [], roots: null, dotfiles: null,
    view: { group: 'All projects', collapsed: [], selected: dir.replace(/\\/g, '/'), split: 0.45, panel, list: 'shown' },
  },
})
const openGit = win => win.locator('button.nav-item', { hasText: 'Git Workspace' }).evaluate(b => b.click())
const listWidth = win => win.locator('.nx-gw-aside').evaluate(el => Math.round(el.getBoundingClientRect().width))

test('the branch list is resized by dragging its divider, and keeps its width', async () => {
  const dir = makeRepo()
  try {
    const { win, close } = await launchApp({ seed: seed(dir, 'changes') })
    try {
      await openGit(win)
      const handle = win.getByRole('separator', { name: 'Resize branch list' })
      await expect(handle).toBeVisible({ timeout: 30_000 })
      const before = await listWidth(win)
      const box = await handle.boundingBox()
      // The page caps the list at half its width, so on a small window (a CI runner's screen) there is
      // less room to drag into than on a 1400px one: drag as far as there is room, up to 150px.
      const room = Math.floor((await win.locator('.nx-gw-body').evaluate(el => el.getBoundingClientRect().width)) / 2) - before - 10
      const drag = Math.min(150, room)
      expect(drag).toBeGreaterThan(30)
      await win.mouse.move(box.x + box.width / 2, box.y + 40)
      await win.mouse.down()
      await win.mouse.move(box.x + drag, box.y + 40, { steps: 5 })
      await win.mouse.up()
      await expect.poll(() => listWidth(win)).toBeGreaterThan(before + drag - 20)
      const after = await listWidth(win)

      await win.reload()
      await openGit(win)
      await expect(win.getByRole('separator', { name: 'Resize branch list' })).toBeVisible({ timeout: 30_000 })
      await expect.poll(() => listWidth(win)).toBe(after)

      // A double-click puts the default back.
      await win.getByRole('separator', { name: 'Resize branch list' }).dblclick()
      await expect.poll(() => listWidth(win)).toBe(before)
    } finally { await close() }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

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

test('in a narrow window the file preview keeps a readable width beside the tree and the details panel', async () => {
  const dir = makeRepo()
  try {
    const { app, win, close } = await launchApp({ seed: seed(dir, 'files') })
    try {
      await openGit(win)
      await win.getByRole('treeitem').filter({ hasText: 'README.md' }).click({ timeout: 30_000 })
      const widths = () => win.locator('.nx-gw-fx').evaluate(el => ({ box: el.getBoundingClientRect().width, preview: el.querySelector('.nx-gw-fx-preview').getBoundingClientRect().width }))
      // 700px of window leaves the page under 720px, where the narrow layout takes over.
      for (const width of [1000, 700]) {
        await app.evaluate(({ BrowserWindow }, w) => { const b = BrowserWindow.getAllWindows()[0]; b.setMinimumSize(200, 200); b.setContentSize(w, 800) }, width)
        await expect.poll(() => win.evaluate(() => innerWidth)).toBeLessThanOrEqual(width + 2)
        // The panel's columns glide to their new widths.
        await expect.poll(async () => { const w = await widths(); return w.preview / w.box }, { message: `at ${width}px` }).toBeGreaterThan(0.3)
        // Every control above the file, the text size ones included, is inside the preview.
        await expect.poll(() => win.locator('.nx-gw-fx-preview').evaluate(el => {
          const edge = el.getBoundingClientRect().right
          return [...el.querySelectorAll('.nx-gw-pathbar button')].filter(b => b.getBoundingClientRect().right > edge + 1).map(b => b.textContent)
        }), { message: `controls cut off at ${width}px` }).toEqual([])
      }
    } finally { await close() }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('the Files tab marks added and modified files, and folders holding them', async () => {
  const dir = makeRepo()
  try {
    const { win, close } = await launchApp({ seed: seed(dir, 'files') })
    try {
      await openGit(win)
      const row = name => win.getByRole('treeitem').filter({ hasText: name })
      await expect(row('README.md')).toBeVisible({ timeout: 30_000 })
      // Each mark is the letter plus a screen-reader-only label ("M, Not staged: modified").
      await expect(row('README.md').locator('.nx-gw-tree-code')).toHaveText(/^M, /)
      await expect(row('docs').locator('.nx-gw-tree-dot')).toHaveCount(1)
      await row('docs').click()
      // new.md is on disk but not added to git, so its mark is "?" (untracked).
      await expect(row('new.md').locator('.nx-gw-tree-code')).toHaveText(/^\?, Untracked/)
      await expect(row('old.md').locator('.nx-gw-tree-code')).toHaveCount(0)
    } finally { await close() }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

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
