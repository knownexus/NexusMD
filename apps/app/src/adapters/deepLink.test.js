import { describe, it, expect, vi, beforeEach } from 'vitest'

const native = { link: null, fail: false }
vi.mock('@capacitor/app', () => ({ App: { addListener: vi.fn(() => Promise.resolve({ remove: () => {} })) } }))
vi.mock('../home-screen-widgets.js', () => ({
  homeWidgetsPlugin: {
    // as the native side: hands over the link once and clears it, so a reload or a relaunch from Recents does not repeat it
    takeLaunchLink: vi.fn(async () => {
      if (native.fail) throw new Error('no plugin')
      const url = native.link; native.link = null
      return url ? { url } : {}
    }),
  },
}))

beforeEach(() => { vi.resetModules(); native.link = null; native.fail = false })

describe('the link the app was launched with', () => {
  it('is taken from the native side: a widget tapped while the app was closed opens what it points to, once', async () => {
    native.link = 'nexusmd://widget/link?id=w1'
    const { deepLinkAdapter } = await import('./deepLink.js')
    expect(await deepLinkAdapter.takeLaunchUrl()).toBe('nexusmd://widget/link?id=w1')
    // a page reload loads the module again; the native side has already let it go
    vi.resetModules()
    expect(await (await import('./deepLink.js')).deepLinkAdapter.takeLaunchUrl()).toBe(null)
  })
  it('is null when the app was opened normally, or when it cannot be read', async () => {
    const { deepLinkAdapter } = await import('./deepLink.js')
    expect(await deepLinkAdapter.takeLaunchUrl()).toBe(null)
    native.fail = true
    expect(await deepLinkAdapter.takeLaunchUrl()).toBe(null)
  })
})
