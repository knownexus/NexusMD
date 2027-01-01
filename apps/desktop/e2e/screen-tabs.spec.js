import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, rmSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchApp } from './launch.js'

// The open screens as tabs: each keeps its place, in the real window, where scrolling and layout are real.
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.invalid', ...args], { cwd, stdio: 'pipe' })
const tempDir = prefix => realpathSync.native(mkdtempSync(join(tmpdir(), prefix)))
function makeRepo() {
  const dir = tempDir('nexusmd-tabs-')
  git(dir, 'init', '-q', '-b', 'main')
  for (let i = 0; i < 120; i++) writeFileSync(join(dir, `file-${String(i).padStart(3, '0')}.txt`), `line of ${i}\n`)
  git(dir, 'add', '.')
  git(dir, 'commit', '-qm', 'init')
  return dir
}
const strip = win => win.getByRole('tablist', { name: 'Open screens' })
const tab = (win, name) => strip(win).getByRole('tab', { name, exact: true })
const nav = (win, label) => win.locator('button.nav-item', { hasText: label }).first()
const labels = win => strip(win).getByRole('tab').allInnerTexts()
const scrollTo = async (el, top) => {
  await el.evaluate((n, y) => { n.scrollTop = y }, top)
  await expect.poll(() => el.evaluate(n => n.scrollTop)).toBe(top)
}

test('Documents and Git keep their place', async () => {
  const repo = makeRepo()
  const repos = [{ name: 'Tab repo', path: repo }]
  const { win, close } = await launchApp({ seed: {
    'profile:git.local': { repos, roots: null, dotfiles: null }, 'profile:git.config': { version: 1, repos, groups: [], roots: null, dotfiles: null },
    'nexusmd.tweaks': { homeWidgets: [{ id: 'k', type: 'link', config: { target: 'git', kind: 'file', path: '/file-000.txt', repo: { provider: 'local', name: 'Tab repo' } } }] },
  } })
  try {
    await win.getByRole('button', { name: /^file-000\.txt/ }).click({ timeout: 30_000 })
    await expect(win.getByRole('treeitem', { name: /file-000/ })).toBeVisible({ timeout: 30_000 })
    const list = win.locator('.nx-gw-fx-scroll')
    await win.getByRole('treeitem', { name: /file-003/ }).click()
    await expect(win.locator('.nx-gw-fx-preview')).toContainText('line of 3')
    await scrollTo(list, 600)

    await nav(win, 'Documents').click()
    const editor = win.locator('[data-screen="markdown"] textarea').first()
    await editor.fill(Array.from({ length: 400 }, (_, i) => `Line ${i}`).join('\n\n'))
    await scrollTo(editor, 900)

    await tab(win, /^Git/).click()
    await expect(list).toBeVisible()
    await expect(win.locator('.nx-gw-fx-preview')).toContainText('line of 3')
    await expect.poll(() => list.evaluate(n => n.scrollTop)).toBe(600)
    await tab(win, 'Documents').click()
    await expect(editor).toBeVisible()
    await expect(editor).toHaveValue(/^Line 0\n\nLine 1\n/)
    await expect.poll(() => editor.evaluate(n => n.scrollTop)).toBe(900)
  } finally {
    await close()
    rmSync(repo, { recursive: true, force: true })
  }
})

test('a screen that used the shared scroller keeps its scroll', async () => {
  const now = Date.now()
  const entries = Array.from({ length: 60 }, (_, i) => ({ id: `e${i}`, ref: null, label: `Entry ${i}`, start: now - (i + 1) * 60_000, end: now - i * 60_000 - 1000, notes: [] }))
  const { win, close } = await launchApp({ seed: { 'profile:timelog.v1': { entries } } })
  try {
    await nav(win, 'Time').click()
    const frame = win.locator('[data-screen="time"]')
    await expect(frame.getByText('Entry 5', { exact: true }).first()).toBeVisible({ timeout: 15_000 })
    await scrollTo(frame, 300)
    await nav(win, 'Documents').click()
    await expect(frame).toBeHidden()
    await tab(win, 'Time').click()
    await expect.poll(() => frame.evaluate(n => n.scrollTop)).toBe(300)
  } finally { await close() }
})

test('tabs survive a restart', async () => {
  const { win, close } = await launchApp()
  try {
    await nav(win, 'Documents').click({ timeout: 30_000 })
    await nav(win, 'Time').click()
    await strip(win).getByRole('tab', { name: 'Time' }).dragTo(strip(win).getByRole('tab', { name: 'Dashboard' }))
    await expect.poll(() => labels(win)).toEqual(['Time', 'Dashboard', 'Documents'])
    await tab(win, 'Documents').click()
    await win.reload()
    await expect(strip(win)).toBeVisible({ timeout: 30_000 })
    expect(await labels(win)).toEqual(['Time', 'Dashboard', 'Documents'])
    await expect(tab(win, 'Documents')).toHaveAttribute('aria-selected', 'true')
    await expect(win.locator('[data-screen]')).toHaveCount(1)
  } finally { await close() }
})

test('closing with unsaved Editor changes does not ask, and reopening shows the edit', async () => {
  const dir = tempDir('nexusmd-tabs-editor-')
  const file = join(dir, 'a.txt')
  writeFileSync(file, 'hello\n')
  const { win, close } = await launchApp({ args: [file] })
  const asked = []
  win.on('dialog', d => { asked.push(d.message()); d.accept() })
  try {
    const editor = win.getByRole('textbox', { name: 'Editing a.txt' })
    await expect(editor).toContainText('hello', { timeout: 30_000 })
    await editor.click()
    await win.keyboard.press('Control+End')
    await win.keyboard.type('world')
    await expect(win.getByText('Unsaved changes')).toBeVisible()
    await strip(win).getByRole('button', { name: 'Close Editor' }).click()
    await expect(editor).toHaveCount(0)
    await nav(win, 'Editor').click()
    await expect(editor).toContainText('world')
    expect(asked).toEqual([])
    expect(readFileSync(file, 'utf8')).toBe('hello\n')
    // Saved before the app closes, or its own question about unsaved changes would wait for an answer.
    await editor.click()
    await win.keyboard.press('Control+s')
    await expect.poll(() => readFileSync(file, 'utf8')).toBe('hello\nworld')
  } finally {
    await close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the window buttons stay in the top right corner', async () => {
  test.skip(process.platform === 'darwin', 'macOS draws its own')
  const { win, close } = await launchApp()
  try {
    const x = win.locator('.wc-close')
    await expect(x).toBeVisible({ timeout: 30_000 })
    const corner = async () => {
      const [b, width] = [await x.boundingBox(), await win.evaluate(() => window.innerWidth)]
      return [Math.round(b.y), Math.round(width - b.x - b.width)]
    }
    await expect.poll(corner).toEqual([0, 0])
    for (const label of ['Documents', 'Time', 'Settings']) await nav(win, label).click()
    expect(await corner()).toEqual([0, 0])
  } finally { await close() }
})

test('names show in full while there is room, and the current tab with its × stays in view when there is not', async () => {
  const many = ['dashboard', 'markdown', 'git', 'planner', 'tasks', 'notes', 'time', 'team', 'prs', 'builds', 'db-manager', 'devenv', 'editor', 'settings']
  const { app, win, close } = await launchApp({ seed: { 'profile:tabs': { open: many.slice(0, 4), current: 'markdown' } } })
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 800))
    await expect(strip(win)).toBeVisible({ timeout: 30_000 })
    const cut = () => strip(win).locator('[role="tab"] span').evaluateAll(els => els.filter(e => e.scrollWidth > e.clientWidth).map(e => e.textContent))
    await expect.poll(cut).toEqual([])
    await win.evaluate(open => {
      const key = Object.keys(localStorage).find(k => /\.p\..*\.tabs$/.test(k))
      localStorage.setItem(key, JSON.stringify({ open, current: 'settings' }))
    }, many)
    await win.reload()
    await expect(strip(win)).toBeVisible({ timeout: 30_000 })
    const inView = name => strip(win).evaluate((list, label) => {
      const [l, x] = [list.getBoundingClientRect(), list.querySelector(`[aria-label="Close ${label}"]`).getBoundingClientRect()]
      return x.left >= l.left && x.right <= l.right
    }, name)
    await expect.poll(() => inView('Settings')).toBe(true)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1100, 800))
    await expect.poll(() => win.evaluate(() => window.innerWidth)).toBeLessThan(1200)
    await expect.poll(() => inView('Settings')).toBe(true)
    await win.keyboard.press('Control+PageDown')
    await expect.poll(() => inView('Dashboard')).toBe(true)
  } finally { await close() }
})
