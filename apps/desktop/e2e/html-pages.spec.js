// HTML pages in the real app: each has an address of its own, so it runs, keeps its storage and can't reach the app.
import { test, expect } from '@playwright/test'
import http from 'node:http'
import { mkdtempSync, writeFileSync, readFileSync, rmSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchApp } from './launch.js'

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const PAGE = `<!DOCTYPE html><title>Page</title><p id="count"></p><img src="dot.png"><a id="web" href="LINK">web</a><a id="jump" href="#end">end</a>
<div style="height:3000px"></div><p id="end">end</p>
<script>const n = Number(localStorage.getItem('n') || 0) + 1; localStorage.setItem('n', n); document.getElementById('count').textContent = n</script>`

let dir, server, origin
test.beforeEach(async () => {
  dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'nexusmd-html-')))
  server = http.createServer((_req, res) => res.end('<title>elsewhere</title>'))
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${server.address().port}/`
  writeFileSync(join(dir, 'page.html'), PAGE.replace('LINK', origin))
  writeFileSync(join(dir, 'dot.png'), PIXEL)
})
test.afterEach(() => { server.close(); rmSync(dir, { recursive: true, force: true }) })

async function withEditor(options, fn) {
  const prev = process.env.NEXUSMD_APPS
  process.env.NEXUSMD_APPS = 'editor'
  const launched = await launchApp(options)
  try { await fn(launched) } finally {
    await launched.close()
    if (prev === undefined) delete process.env.NEXUSMD_APPS
    else process.env.NEXUSMD_APPS = prev
  }
}
const openPage = async win => {
  const el = await win.waitForSelector('iframe[title="Preview of page.html"]', { timeout: 30_000 })
  const frame = await el.contentFrame()
  await frame.waitForSelector('#count:not(:empty)')
  return frame
}

test('a page runs, loads its neighbours and remembers what it stored', async () => {
  const userDataDir = join(dir, '.profile')
  const options = { args: [join(dir, 'page.html')], userDataDir }
  let first
  await withEditor(options, async ({ win }) => {
    const page = await openPage(win)
    first = Number(await page.textContent('#count'))
    expect(first).toBeGreaterThan(0)
    await expect.poll(() => page.evaluate(() => document.querySelector('img').naturalWidth)).toBe(1)
    await page.click('#jump')
    expect(await page.evaluate(() => [location.hash, scrollY > 0])).toEqual(['#end', true])
  })
  await withEditor(options, async ({ win }) => {
    expect(Number(await (await openPage(win)).textContent('#count'))).toBeGreaterThan(first)
  })
})

test('a page cannot reach the app, and its links leave it where it is', async () => {
  await withEditor({ args: [join(dir, 'page.html')] }, async ({ app, win }) => {
    const page = await openPage(win)
    const seen = await page.evaluate(async () => {
      const attempt = f => { try { return f() } catch { return 'blocked' } }
      const w = attempt(() => window.open('about:blank', 'nexusmd-popout'))
      // What the page gets through a window it opened, tried at once. A call on a closed window may never answer.
      const through = (ask, got) => Promise.race([
        Promise.resolve(attempt(ask)).then(got, () => 'blocked'),
        new Promise(resolve => setTimeout(() => resolve('blocked'), 2000)),
      ])
      const [clipboard, camera, geolocation] = await Promise.all([
        through(() => w.navigator.clipboard.readText(), t => (typeof t === 'string' && t !== 'blocked' ? 'read' : 'blocked')),
        through(() => w.navigator.mediaDevices.getUserMedia({ video: true }), m => (m?.getTracks ? 'allowed' : 'blocked')),
        through(() => w.navigator.permissions.query({ name: 'geolocation' }), r => (r?.state === 'granted' ? 'granted' : 'blocked')),
      ])
      await new Promise(resolve => setTimeout(resolve, 1000))
      const out = {
        bridge: typeof window.electronAPI,
        parent: attempt(() => window.parent.localStorage.length),
        popoutOpen: !!w && w !== 'blocked' && !w.closed,
        popout: { clipboard, camera, geolocation },
        own: Object.keys(localStorage).filter(k => k.startsWith('nexusmd')),
        camera: await navigator.mediaDevices.getUserMedia({ video: true }).then(() => 'allowed', e => e.name),
      }
      attempt(() => w?.close())
      return out
    })
    expect(seen).toMatchObject({ bridge: 'undefined', parent: 'blocked', popoutOpen: false, own: [] })
    expect(seen.popout).toEqual({ clipboard: 'blocked', camera: 'blocked', geolocation: 'blocked' })
    expect(seen.camera).not.toBe('allowed')

    await page.click('#web')
    await expect.poll(() => app.evaluate(({ webContents }) => webContents.getAllWebContents().map(w => w.getURL()))).toContain(origin)
    expect(page.url()).toMatch(/^nexus-page:/)
  })
})

test('a page beside another screen: a click in it puts its pane in use, and the divider moves over it', async () => {
  const { app, win, close } = await launchApp({ args: [join(dir, 'page.html')] }) // every app: with one there is nothing to put beside it
  try {
    const page = await openPage(win)
    // Room for two panes, whatever the screen: a small one (some CI machines) opens the window too narrow to split.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 800))
    await expect.poll(async () => Math.abs(await win.evaluate(() => window.innerWidth) - 1400)).toBeLessThan(40)
    await win.getByRole('tab', { name: 'Editor', exact: true }).click()
    await win.keyboard.press('Control+\\')
    const editor = win.locator('.pane-body[data-pane]', { has: win.locator('iframe') })
    const other = win.locator('.pane-body[data-pane]').filter({ hasNot: win.locator('iframe') })
    await other.click({ position: { x: 5, y: 5 } })
    await expect(editor).toHaveAttribute('data-pane', 'other')
    await page.click('#count')
    await expect(editor).toHaveAttribute('data-pane', 'current')

    const divider = win.getByRole('separator', { name: 'Resize panes' })
    const box = await divider.boundingBox()
    const frame = await win.locator('iframe').boundingBox()
    const by = frame.x > box.x ? 80 : -80
    await win.mouse.move(box.x + 3, frame.y + 100)
    await win.mouse.down()
    await win.mouse.move(box.x + 3 + by, frame.y + 100, { steps: 5 })
    await win.mouse.up()
    await expect.poll(async () => Math.round((await divider.boundingBox()).x - box.x)).toBe(by)
    // The page is still the one that was open, not loaded again.
    expect(page.isDetached()).toBe(false)
  } finally { await close() }
})

test('New, type, Save creates the file, which then has a preview', async () => {
  const target = join(dir, 'new.html')
  await withEditor({}, async ({ app, win }) => {
    await app.evaluate(({ ipcMain }, path) => {
      ipcMain.removeHandler('picker:pickSavePath')
      ipcMain.handle('picker:pickSavePath', () => path)
    }, target)
    await win.getByRole('button', { name: 'New', exact: true }).click()
    await win.getByRole('textbox', { name: 'Editing Untitled' }).click()
    await win.keyboard.type('hello')
    await win.keyboard.press('Control+s')
    await expect.poll(() => { try { return readFileSync(target, 'utf8') } catch { return null } }).toBe('hello')
    await win.getByRole('button', { name: 'Preview' }).click()
    await expect(win.frameLocator('iframe[title="Preview of new.html"]').locator('body')).toHaveText('hello')
  })
})
