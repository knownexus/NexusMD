import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createFrameGuard, pagePermission } from './page-guard.cjs'

const openLink = vi.fn()
const isAllowedUrl = u => { try { return /^https?:$/.test(new URL(u).protocol) } catch { return false } }
const guard = createFrameGuard({ openLink, isAllowedUrl })
// A page's own frame: its parent is the app's main frame.
const frame = { url: 'nexus-page://aaa/a.html?v=1', parent: { parent: null } }
const go = (url, over = {}) => {
  const d = { url, isMainFrame: false, frame, preventDefault: vi.fn(), ...over }
  guard(d)
  return d.preventDefault.mock.calls.length > 0
}
beforeEach(() => openLink.mockClear())

describe('where a page\'s frame may go', () => {
  it('lets a page move within its own address', () => expect(go('nexus-page://aaa/b.html')).toBe(false))
  it('blocks another page\'s address', () => expect(go('nexus-page://bbb/b.html')).toBe(true))
  it('opens web links in the link window instead', () => {
    expect(go('https://example.com/')).toBe(true)
    expect(openLink).toHaveBeenCalledWith('https://example.com/')
  })
  it.each(['file:///etc/passwd', 'vscode://x', 'mailto:a@b.c', 'data:text/html,x', 'not a url'])('blocks %s', url => {
    expect(go(url)).toBe(true)
    expect(openLink).not.toHaveBeenCalled()
  })
  it('leaves the app\'s main frame and frames inside a page alone', () => {
    expect(go('https://example.com/', { isMainFrame: true })).toBe(false)
    expect(go('https://example.com/', { frame: { url: '', parent: frame } })).toBe(false)
  })
  it('lets a new frame load a page for the first time', () => {
    expect(go('nexus-page://aaa/a.html?v=1', { frame: { url: '', parent: { parent: null } } })).toBe(false)
    expect(go('nexus-page://aaa/a.html?v=1', { frame: { url: 'about:blank', parent: { parent: null } } })).toBe(false)
  })
  it('blocks when the frame is already gone', () => expect(go('https://example.com/', { frame: null })).toBe(true))
})

describe('what a page may ask for', () => {
  it('allows pages clipboard write and full screen only, and the app what it had', () => {
    for (const p of ['clipboard-sanitized-write', 'fullscreen']) expect(pagePermission(p, false)).toBe(true)
    for (const p of ['media', 'geolocation', 'notifications', 'clipboard-read', 'openExternal', 'midi']) expect(pagePermission(p, false)).toBe(false)
    expect(pagePermission('notifications', true)).toBe(true)
  })
})
