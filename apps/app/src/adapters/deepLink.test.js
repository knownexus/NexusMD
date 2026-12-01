import { describe, it, expect, vi, beforeEach } from 'vitest'

const launch = { url: null }
vi.mock('@capacitor/app', () => ({
  App: {
    addListener: vi.fn(() => Promise.resolve({ remove: () => {} })),
    getLaunchUrl: vi.fn(async () => (launch.url ? { url: launch.url } : undefined)),
  },
}))

beforeEach(() => { vi.resetModules(); launch.url = null })

describe('the link the app was launched with', () => {
  it('is handed over once: a widget tapped while the app was closed opens what it points to', async () => {
    launch.url = 'nexusmd://widget/link?id=w1'
    const { deepLinkAdapter } = await import('./deepLink.js')
    expect(await deepLinkAdapter.takeLaunchUrl()).toBe('nexusmd://widget/link?id=w1')
    expect(await deepLinkAdapter.takeLaunchUrl()).toBe(null)
  })
  it('is null when the app was opened normally, or when it cannot be read', async () => {
    const { deepLinkAdapter } = await import('./deepLink.js')
    expect(await deepLinkAdapter.takeLaunchUrl()).toBe(null)
    const { App } = await import('@capacitor/app')
    App.getLaunchUrl.mockRejectedValueOnce(new Error('no plugin'))
    vi.resetModules()
    const again = (await import('./deepLink.js')).deepLinkAdapter
    expect(await again.takeLaunchUrl()).toBe(null)
  })
})
