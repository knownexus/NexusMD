import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchApp } from './launch.js'

// Two screens side by side, in the real window, where layout, focus, dragging and scrolling are real.
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.invalid', ...args], { cwd, stdio: 'pipe' })
function makeRepo() {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'nexusmd-split-')))
  git(dir, 'init', '-q', '-b', 'main')
  for (let i = 0; i < 120; i++) writeFileSync(join(dir, `file-${String(i).padStart(3, '0')}.txt`), `line of ${i}\n`)
  git(dir, 'add', '.')
  git(dir, 'commit', '-qm', 'init')
  return dir
}
const strip = win => win.getByRole('tablist', { name: 'Open screens' })
const tab = (win, name) => strip(win).getByRole('tab', { name, exact: true })
const pane = (win, id) => win.locator(`[data-screen="${id}"]`)
const divider = win => win.getByRole('separator', { name: 'Resize panes' })
const widthOf = async el => Math.round((await el.boundingBox()).width)
const scrollTo = async (el, top) => {
  await el.evaluate((n, y) => { n.scrollTop = y }, top)
  await expect.poll(() => el.evaluate(n => n.scrollTop)).toBe(top)
}
const resize = async ({ app, win }, width) => {
  await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setSize(w, 800), width)
  await expect.poll(async () => Math.abs(await win.evaluate(() => window.innerWidth) - width)).toBeLessThan(40)
}
const split = (left, right, current = left, over = {}) => ({ 'profile:tabs': { open: ['dashboard', ...new Set([left, right])], current, panes: [left, right], ratio: 0.5, ...over } })
const start = async (seed, width = 1400) => {
  const run = await launchApp({ seed })
  await expect(strip(run.win)).toBeVisible({ timeout: 30_000 })
  await resize(run, width)
  return run
}
const withRepo = repo => {
  const repos = [{ name: 'Split repo', path: repo }]
  return {
    'profile:git.local': { repos, roots: null, dotfiles: null }, 'profile:git.config': { version: 1, repos, groups: [], roots: null, dotfiles: null },
    'nexusmd.tweaks': { homeWidgets: [{ id: 'k', type: 'link', config: { target: 'git', kind: 'file', path: '/file-003.txt', repo: { provider: 'local', name: 'Split repo' } } }] },
  }
}
const openRepoFile = async win => {
  await win.getByRole('button', { name: /^file-003\.txt/ }).click({ timeout: 30_000 })
  await expect(win.locator('.nx-gw-fx-preview')).toContainText('line of 3', { timeout: 30_000 })
}

test('Documents and Git keep their places while split, resized and closed again', async () => {
  const repo = makeRepo()
  const { win, close } = await start(withRepo(repo))
  try {
    await openRepoFile(win)
    const list = win.locator('.nx-gw-fx-scroll')
    await win.locator('button.nav-item', { hasText: 'Documents' }).first().click()
    const editor = pane(win, 'markdown').locator('textarea').first()
    await editor.fill(Array.from({ length: 400 }, (_, i) => `Line ${i}`).join('\n\n'))
    await scrollTo(editor, 900)

    await win.keyboard.press('Control+\\')
    await expect(pane(win, 'git')).toBeVisible()
    await expect(pane(win, 'markdown')).toBeVisible()
    await expect(tab(win, 'Documents')).toHaveAttribute('aria-selected', 'true')
    await expect(win.locator('.nx-gw-fx-preview')).toContainText('line of 3')
    await scrollTo(list, 600)
    const box = await divider(win).boundingBox()
    await win.mouse.move(box.x + 3, box.y + 300)
    await win.mouse.down()
    await win.mouse.move(box.x - 97, box.y + 300, { steps: 5 })
    await win.mouse.up()
    await win.mouse.move(box.x + 200, box.y + 300) // let go: it no longer follows
    await expect.poll(async () => Math.round((await divider(win).boundingBox()).x)).toBe(Math.round(box.x - 100))
    await win.keyboard.press('Control+\\')
    await expect(pane(win, 'git')).toBeHidden()
    await expect(editor).toHaveValue(/^Line 0\n\nLine 1\n/)
    await expect.poll(() => editor.evaluate(n => n.scrollTop)).toBe(900)
    await tab(win, 'Git Workspace').click()
    await expect.poll(() => list.evaluate(n => n.scrollTop)).toBe(600)
  } finally {
    await close()
    rmSync(repo, { recursive: true, force: true })
  }
})

test('typing, paste and Ctrl+F act on the pane in use', async () => {
  const repo = makeRepo()
  const { win, close } = await start(withRepo(repo))
  // The event a paste sends, without touching the clipboard of whoever runs this.
  const paste = text => win.evaluate(t => {
    const data = new DataTransfer()
    data.setData('text/plain', t)
    document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, text)
  try {
    await openRepoFile(win) // tabs: Dashboard, Git, Documents
    await win.locator('button.nav-item', { hasText: 'Documents' }).first().click()
    const editor = pane(win, 'markdown').locator('textarea').first()
    await editor.fill('mine')
    await win.keyboard.press('Control+\\')
    await win.locator('.nx-gw-fx-preview').click()
    await expect(tab(win, 'Git Workspace')).toHaveAttribute('aria-selected', 'true')
    await win.keyboard.type('zzz')
    await paste('not for Documents')
    await expect(editor).toHaveValue('mine')
    await win.keyboard.press('Control+f')
    await expect(pane(win, 'git').getByLabel('Find in file')).toBeFocused()
    await expect(pane(win, 'markdown').getByLabel('Find in file')).toHaveCount(0)
    await pane(win, 'git').getByRole('button', { name: 'Close find' }).click()

    await win.keyboard.press('Control+PageDown')
    await expect(tab(win, 'Documents')).toHaveAttribute('aria-selected', 'true')
    await win.keyboard.press('Control+f')
    await expect(pane(win, 'markdown').getByLabel('Find in file')).toBeFocused()
    await expect(pane(win, 'git').getByLabel('Find in file')).toHaveCount(0)
    await pane(win, 'markdown').getByRole('button', { name: 'Close find' }).click()
    await win.evaluate(() => document.activeElement.blur())
    await paste('for Documents')
    await expect(editor).toHaveValue('for Documents')
  } finally {
    await close()
    rmSync(repo, { recursive: true, force: true })
  }
})

test('Tasks and Planner side by side agree, also after a restart', async () => {
  const { win, close } = await start(split('planner', 'tasks', 'tasks'))
  const values = id => pane(win, id).evaluate(n => n.innerText + [...n.querySelectorAll('input, textarea')].map(i => i.value).join('|'))
  try {
    const add = pane(win, 'tasks').getByPlaceholder(/^Add a task/)
    await add.fill('Call the printer')
    await add.press('Enter')
    await pane(win, 'planner').getByText('My week', { exact: true }).first().click()
    await expect.poll(() => values('planner')).toContain('Call the printer')
    // And from the Planner to Tasks.
    await pane(win, 'planner').locator('input, textarea').evaluateAll(all => all.find(i => i.value === 'Call the printer').setAttribute('data-e2e', 'row'))
    await pane(win, 'planner').locator('[data-e2e="row"]').fill('Call the plumber')
    await expect.poll(() => values('tasks')).toContain('Call the plumber')
    await win.reload()
    await expect(divider(win)).toBeVisible({ timeout: 30_000 })
    await expect.poll(() => values('tasks')).toContain('Call the plumber')
    await pane(win, 'planner').getByText('My week', { exact: true }).first().click()
    await expect.poll(() => values('planner')).toContain('Call the plumber')
  } finally { await close() }
})

test('the divider keeps both panes at 400px, and drags across a preview', async () => {
  const { win, close } = await start(split('dashboard', 'markdown'))
  try {
    // A preview can be a page of its own, which would take the pointer from the divider.
    await pane(win, 'markdown').evaluate(n => {
      const page = document.createElement('iframe')
      page.style.cssText = 'position:absolute;right:0;top:0;width:30%;height:100%'
      n.parentElement.append(page)
    })
    const drag = async to => {
      const box = await divider(win).boundingBox()
      await win.mouse.move(box.x + 3, 500)
      await win.mouse.down()
      await win.mouse.move(to, 500, { steps: 8 })
      await win.mouse.up()
    }
    await drag(1380)
    await expect.poll(() => widthOf(pane(win, 'markdown'))).toBe(400)
    await drag(230)
    await expect.poll(() => widthOf(pane(win, 'dashboard'))).toBe(400)
    expect(await win.evaluate(() => String(getSelection()))).toBe('')
    await divider(win).dblclick()
    await expect.poll(async () => Math.abs(await widthOf(pane(win, 'dashboard')) - await widthOf(pane(win, 'markdown')))).toBeLessThan(2)
  } finally { await close() }
})

test('the split survives a restart, and a window too narrow for it', async () => {
  const run = await start({ ...split('markdown', 'notes', 'notes', { ratio: 0.45 }), 'profile:sidebar.width': 300 })
  const { win, close } = run
  try {
    const before = await widthOf(pane(win, 'markdown'))
    await win.reload()
    await expect(divider(win)).toBeVisible({ timeout: 30_000 })
    expect(await widthOf(pane(win, 'markdown'))).toBe(before)
    await resize(run, 1040)
    await expect(pane(win, 'markdown')).toBeHidden()
    await expect(pane(win, 'notes')).toBeVisible()
    await resize(run, 1400)
    await expect(pane(win, 'markdown')).toBeVisible()
    await expect.poll(() => widthOf(pane(win, 'markdown'))).toBe(before)
  } finally { await close() }
})

test('a tab dragged to the right, or its menu, opens it beside', async () => {
  const { win, close } = await start({ 'profile:tabs': { open: ['dashboard', 'markdown', 'notes'], current: 'markdown' } })
  try {
    const from = await tab(win, 'Notes').boundingBox()
    await win.mouse.move(from.x + 20, from.y + 15)
    await win.mouse.down()
    await win.mouse.move(from.x + 60, from.y + 25, { steps: 4 })
    await win.mouse.move(1250, 450, { steps: 8 })
    await expect(win.locator('.split-drop')).toBeVisible()
    await win.mouse.up()
    await expect(pane(win, 'notes')).toBeVisible()
    await expect(pane(win, 'markdown')).toBeVisible()
    await expect(win.locator('.split-drop')).toHaveCount(0)
    expect((await pane(win, 'notes').boundingBox()).x).toBeGreaterThan((await pane(win, 'markdown').boundingBox()).x)

    await tab(win, 'Dashboard').click({ button: 'right' })
    await win.getByRole('menuitem', { name: 'Open beside' }).click()
    await expect(pane(win, 'dashboard')).toBeVisible()
    await expect(pane(win, 'notes')).toBeHidden()
    await tab(win, 'Dashboard').click({ button: 'right' })
    await win.getByRole('menuitem', { name: 'Close split' }).click()
    await expect(divider(win)).toHaveCount(0)
    await expect(pane(win, 'dashboard')).toBeVisible()
  } finally { await close() }
})

test('an editor made wide in Documents leaves room for its preview once split', async () => {
  const { win, close } = await start({ 'profile:tabs': { open: ['dashboard', 'markdown'], current: 'markdown' } })
  try {
    const docs = pane(win, 'markdown')
    const editor = docs.locator('textarea').first()
    const box = await editor.boundingBox()
    await win.mouse.move(box.x + box.width + 8, 400)
    await win.mouse.down()
    await win.mouse.move(box.x + 850, 400, { steps: 5 })
    await win.mouse.up()
    await expect.poll(() => widthOf(editor)).toBeGreaterThan(750)
    await win.keyboard.press('Control+\\')
    await expect(divider(win)).toBeVisible()
    const larger = docs.getByRole('button', { name: 'Larger text' })
    const right = async el => { const b = await el.boundingBox(); return b.x + b.width }
    await expect.poll(async () => await right(docs) - await right(larger)).toBeGreaterThan(0)
  } finally { await close() }
})

test('Git in a 400px pane keeps its command line and has no sideways scrolling', async () => {
  const repo = makeRepo()
  const { win, close } = await start(withRepo(repo))
  try {
    await openRepoFile(win)
    await win.locator('button.nav-item', { hasText: 'Documents' }).first().click()
    await win.keyboard.press('Control+\\')
    const box = await divider(win).boundingBox()
    await win.mouse.move(box.x + 3, 500)
    await win.mouse.down()
    await win.mouse.move(1390, 500, { steps: 5 })
    await win.mouse.up()
    await expect.poll(() => widthOf(pane(win, 'git'))).toBe(400)
    expect(await widthOf(pane(win, 'git').locator('.nx-gw-cmdbar input').first())).toBeGreaterThan(120)
    expect(await pane(win, 'git').locator('.nx-gw-main').evaluate(n => n.scrollWidth - n.clientWidth)).toBe(0)
    await expect(win.locator('.nx-gw-fx-preview')).toContainText('line of 3')
  } finally {
    await close()
    rmSync(repo, { recursive: true, force: true })
  }
})

// Simulated mouse events reach the page even where the system would take them to drag the window, so ask the page itself: the
// areas apply in page order, the last one covering a point deciding.
const dragsWindow = (win, points) => win.evaluate(at => {
  const areas = [...document.querySelectorAll('*')].map(el => [getComputedStyle(el).getPropertyValue('-webkit-app-region'), el.getBoundingClientRect()]).filter(([kind, r]) => kind !== 'none' && r.width)
  return at.map(([x, y]) => areas.filter(([, r]) => x >= r.left && x < r.right && y >= r.top && y < r.bottom).at(-1)?.[0] === 'drag')
}, points)

test('the mouse works all over a tab menu, and a press anywhere else closes it', async () => {
  const { win, close } = await start({ 'profile:tabs': { open: ['dashboard', 'markdown'], current: 'markdown' } })
  try {
    const header = [700, 80]
    expect(await dragsWindow(win, [header])).toEqual([true])
    await tab(win, 'Dashboard').click({ button: 'right' })
    const points = []
    for (const item of await win.getByRole('menuitem').all()) {
      const b = await item.boundingBox()
      points.push([b.x + 3, b.y + 2], [b.x + b.width / 2, b.y + b.height / 2], [b.x + b.width - 3, b.y + b.height - 2])
    }
    expect(points).toHaveLength(6)
    expect(await dragsWindow(win, [...points, header])).toEqual(Array(7).fill(false))
    await win.mouse.click(...header)
    await expect(win.getByRole('menu')).toHaveCount(0)
    expect(await dragsWindow(win, [header])).toEqual([true])
    await tab(win, 'Dashboard').click({ button: 'right' })
    await win.getByRole('menuitem', { name: 'Open beside' }).click()
    await expect(divider(win)).toBeVisible()
  } finally { await close() }
})

test('no screen has controls out of reach in a 400px pane', async () => {
  test.setTimeout(60_000)
  const { win, close } = await start(split('dashboard', 'editor', 'dashboard', { ratio: 0.1 }))
  try {
    await expect(divider(win)).toBeVisible({ timeout: 30_000 })
    const entries = await win.locator('button.nav-item:not([aria-label*="sidebar"])').count()
    const found = {}, seen = new Set()
    for (let i = 0; i < entries; i++) {
      await win.evaluate(() => {
        [...document.querySelectorAll('.pane-body')].find(b => b.style.order === '1' && b.style.display !== 'none').focus()
      })
      await win.locator('button.nav-item:not([aria-label*="sidebar"])').nth(i).click()
      await win.waitForTimeout(250)
      const [id, out] = await win.evaluate(() => {
        const left = cls => [...document.querySelectorAll(cls)].find(b => b.style.order === '1' && b.style.display !== 'none')
        const body = left('.pane-body'), edge = body.getBoundingClientRect().right + 1
        const scrolls = el => { for (let n = el; n && n !== body.parentElement; n = n.parentElement) if (/auto|scroll/.test(getComputedStyle(n).overflowX) && n.scrollWidth > n.clientWidth) return true; return false }
        const out = [...left('.pane-head').querySelectorAll('button, input, select'), ...body.querySelectorAll('button, input, select')]
          .filter(el => el.getBoundingClientRect().width && el.getBoundingClientRect().right > edge && !scrolls(el))
        return [body.dataset.screen, out.map(el => (el.textContent || el.title || el.ariaLabel || '?').trim())]
      })
      seen.add(id)
      if (out.length) found[id] = out
    }
    expect(seen.size).toBeGreaterThan(15)
    expect(found).toEqual({})
    expect(await win.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0)
  } finally { await close() }
})
