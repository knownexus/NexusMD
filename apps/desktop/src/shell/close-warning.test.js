import { describe, it, expect, vi } from 'vitest'

vi.mock('./host.js', async () => {
  const { createCapabilities } = await import('@nexusmd/shell-sdk')
  return { host: { capabilities: createCapabilities(), navigate: () => {}, isInstalled: () => true, cloud: {} }, takeWaitingNavigation: () => null }
})
import { closeWarning } from './modules.js'

describe('closeWarning', () => {
  const View = () => null
  it('asks the app that owns the screen, and no other', () => {
    const other = vi.fn(() => 'other')
    const mods = [{ id: 'a', views: { one: View }, closeWarning: id => `lost in ${id}` }, { id: 'b', views: { two: View }, closeWarning: other }]
    expect(closeWarning('one', mods)).toBe('lost in one')
    expect(other).not.toHaveBeenCalled()
  })
  it('is null for an app without one, one with nothing to lose, and the shell\'s own screens', () => {
    const mods = [{ id: 'a', views: { one: View } }, { id: 'b', views: { two: View }, closeWarning: () => undefined }]
    expect(closeWarning('one', mods)).toBeNull()
    expect(closeWarning('two', mods)).toBeNull()
    expect(closeWarning('settings', mods)).toBeNull()
  })
  it('one that throws does not stop the tab closing', () => {
    expect(closeWarning('one', [{ id: 'a', views: { one: View }, closeWarning: () => { throw new Error('bad') } }])).toBeNull()
  })
})
