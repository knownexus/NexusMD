import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchApp } from './launch.js'

// Hiding Git's file list, where layout matters: the preview takes the room, and the list comes back where it was scrolled.
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.invalid', ...args], { cwd, stdio: 'pipe' })

function makeRepo() {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'nexusmd-file-list-')))
  git(dir, 'init', '-q', '-b', 'main')
  for (let i = 0; i < 120; i++) writeFileSync(join(dir, `file-${String(i).padStart(3, '0')}.txt`), `line of ${i}\n`)
  git(dir, 'add', '.')
  git(dir, 'commit', '-qm', 'init')
  return dir
}

test("Git's file list hides to a strip and comes back as it was", async () => {
  const repo = makeRepo()
  try {
    const repos = [{ name: 'List repo', path: repo }]
    const { win, close } = await launchApp({ seed: {
      'profile:git.local': { repos, roots: null, dotfiles: null }, 'profile:git.config': { version: 1, repos, groups: [], roots: null, dotfiles: null },
      'nexusmd.tweaks': { homeWidgets: [{ id: 'k', type: 'link', config: { target: 'git', kind: 'file', path: '/file-000.txt', repo: { provider: 'local', name: 'List repo' } } }] },
    } })
    try {
      await win.getByRole('button', { name: /^file-000\.txt/ }).click({ timeout: 30_000 })
      const list = win.locator('.nx-gw-fx-scroll')
      const box = win.locator('.nx-gw-fx')
      const preview = win.locator('.nx-gw-fx-preview')
      await expect(win.getByRole('treeitem', { name: /file-000/ })).toBeVisible({ timeout: 30_000 })
      await list.evaluate(el => { el.scrollTop = 600 })
      await expect.poll(() => list.evaluate(el => el.scrollTop)).toBe(600)

      await win.getByRole('button', { name: 'Hide file list' }).click()
      const strip = win.getByRole('button', { name: 'Show file list' })
      await expect(strip).toBeFocused()
      await expect(win.getByRole('tree')).toBeHidden()

      // With File details hidden too, the preview has everything between the two 40px strips.
      await win.getByRole('button', { name: 'Hide panel' }).click()
      await expect.poll(async () => {
        const [outer, inner] = [await box.boundingBox(), await preview.boundingBox()]
        return Math.round(outer.width - inner.width)
      }).toBe(82) // two strips and the box's 1px borders

      await win.keyboard.press('Control+[')
      await expect(win.getByRole('tree')).toBeVisible()
      await expect.poll(() => list.evaluate(el => el.scrollTop)).toBe(600)
      await win.keyboard.press('Control+[')
      await expect(strip).toBeVisible()
    } finally {
      await close()
    }
  } finally {
    rmSync(repo, { recursive: true, force: true })
  }
})
