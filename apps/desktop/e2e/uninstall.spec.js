import { test, expect } from '@playwright/test'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchApp } from './launch.js'

// Settings → Desktop → Uninstall NexusMD, as an AppImage: the app is started with APPIMAGE pointing at a
// stand-in file, and HOME / XDG_CONFIG_HOME in a scratch folder, so nothing real is touched.
test.skip(process.platform !== 'linux', 'the AppImage uninstall is Linux only')

test('uninstalling an AppImage deletes it, its menu entry, the nexusmd:// handler and (when asked) the data, then quits', async () => {
  const root = mkdtempSync(join(tmpdir(), 'nexusmd-uninstall-'))
  const home = join(root, 'home')
  const config = join(home, '.config')
  const apps = join(home, '.local', 'share', 'applications')
  mkdirSync(apps, { recursive: true })
  mkdirSync(config, { recursive: true })
  const appImage = join(root, 'NexusMD.AppImage')
  writeFileSync(appImage, 'stand-in')
  writeFileSync(join(apps, 'appimagekit_abc-nexusmd.desktop'), '[Desktop Entry]\n')
  writeFileSync(join(apps, 'other.desktop'), '[Desktop Entry]\n')
  writeFileSync(join(config, 'mimeapps.list'), '[Default Applications]\nx-scheme-handler/nexusmd=appimagekit_abc-nexusmd.desktop\ntext/plain=other.desktop\n')

  const saved = { APPIMAGE: process.env.APPIMAGE, HOME: process.env.HOME, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME }
  Object.assign(process.env, { APPIMAGE: appImage, HOME: home, XDG_CONFIG_HOME: config })
  const { app, win, close } = await launchApp()
  for (const [k, v] of Object.entries(saved)) v === undefined ? delete process.env[k] : (process.env[k] = v)
  try {
    const userData = await app.evaluate(({ app: a }) => a.getPath('userData'))
    const exited = new Promise(resolve => app.process().once('exit', resolve))

    await win.getByText('Settings').first().click()
    await win.locator('nav button', { hasText: 'Desktop' }).click()
    await win.getByRole('button', { name: 'Uninstall…' }).click()
    await win.getByRole('checkbox', { name: 'Also delete my settings and data' }).check()
    await win.getByRole('button', { name: 'Uninstall', exact: true }).click()

    await exited
    expect(existsSync(appImage)).toBe(false)
    expect(existsSync(join(apps, 'appimagekit_abc-nexusmd.desktop'))).toBe(false)
    expect(existsSync(join(apps, 'other.desktop'))).toBe(true)
    expect(readFileSync(join(config, 'mimeapps.list'), 'utf8')).toBe('[Default Applications]\ntext/plain=other.desktop\n')
    await expect.poll(() => existsSync(userData), { timeout: 10_000 }).toBe(false)
  } finally {
    await close()
    rmSync(root, { recursive: true, force: true })
  }
})
