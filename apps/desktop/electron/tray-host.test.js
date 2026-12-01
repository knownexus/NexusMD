// @vitest-environment node
//
// Whether this desktop shows tray icons, and what closing the window does without one.
import { describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { hasTrayHost, hidesOnClose } = require('./tray-host.cjs')

const bus = (stdout, status = 0) => vi.fn(() => ({ status, stdout, error: undefined }))

describe('hasTrayHost', () => {
  it('Windows and macOS always have a tray', () => {
    const spawnSync = bus('(false,)\n')
    expect(hasTrayHost({ platform: 'win32', spawnSync })).toBe(true)
    expect(hasTrayHost({ platform: 'darwin', spawnSync })).toBe(true)
    expect(spawnSync).not.toHaveBeenCalled()
  })

  it('Linux has one when a StatusNotifier host owns its bus name (KDE, GNOME with AppIndicator)', () => {
    const spawnSync = bus('(true,)\n')
    expect(hasTrayHost({ platform: 'linux', spawnSync })).toBe(true)
    expect(spawnSync.mock.calls[0][1]).toContain('org.kde.StatusNotifierWatcher')
  })

  it('Linux has none when no host owns it (plain GNOME)', () => {
    expect(hasTrayHost({ platform: 'linux', spawnSync: bus('(false,)\n') })).toBe(false)
  })

  it('assumes a tray when the bus cannot be asked, so nothing changes from before', () => {
    expect(hasTrayHost({ platform: 'linux', spawnSync: vi.fn(() => ({ error: new Error('ENOENT') })) })).toBe(true)
    expect(hasTrayHost({ platform: 'linux', spawnSync: bus('', 1) })).toBe(true)
    expect(hasTrayHost({ platform: 'linux', spawnSync: vi.fn(() => { throw new Error('boom') }) })).toBe(true)
  })
})

describe('hidesOnClose', () => {
  it('hides the window only with close-to-tray on, a tray to come back from, and no quit under way', () => {
    expect(hidesOnClose({ forceQuit: false, closeToTray: true, trayAvailable: true })).toBe(true)
    expect(hidesOnClose({ forceQuit: false, closeToTray: true, trayAvailable: false })).toBe(false)
    expect(hidesOnClose({ forceQuit: false, closeToTray: false, trayAvailable: true })).toBe(false)
    expect(hidesOnClose({ forceQuit: true, closeToTray: true, trayAvailable: true })).toBe(false)
  })
})
