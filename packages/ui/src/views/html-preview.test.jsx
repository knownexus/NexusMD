import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, cleanup, waitFor, act } from '@testing-library/react'
import { HtmlPreview } from './html-preview.jsx'

afterEach(() => { cleanup(); delete window.electronAPI; delete navigator.userActivation; vi.restoreAllMocks() })

describe('on desktop', () => {
  let pages
  beforeEach(() => {
    let n = 0
    pages = { open: vi.fn(async ({ name }) => ({ url: `nexus-page://aaa/${name}?v=t${++n}`, token: `t${n}` })), close: vi.fn(async () => {}) }
    window.electronAPI = { pages }
  })
  it('registers the page and shows its address', async () => {
    render(<HtmlPreview html="<p>x</p>" name="a.html" path="/d/a.html"/>)
    await waitFor(() => expect(screen.getByTitle('Preview of a.html').getAttribute('src')).toBe('nexus-page://aaa/a.html?v=t1'))
    expect(pages.open).toHaveBeenCalledWith({ path: '/d/a.html', name: 'a.html', text: '<p>x</p>' })
    expect(screen.getByTitle('Preview of a.html').getAttribute('allow')).toBe('clipboard-write; fullscreen')
  })
  it('names a page that has no path by its key', async () => {
    render(<HtmlPreview html="x" name="a.html" pageKey="doc:1"/>)
    await waitFor(() => expect(pages.open).toHaveBeenCalledWith({ key: 'doc:1', name: 'a.html', text: 'x' }))
  })
  it('closes the page when it goes away, even before it finished opening', async () => {
    const { unmount } = render(<HtmlPreview html="x" name="a.html" path="/d/a.html"/>)
    unmount()
    await waitFor(() => expect(pages.close).toHaveBeenCalledWith('t1'))
  })
  it('shows new text at a new address and closes the old one', async () => {
    const { rerender } = render(<HtmlPreview html="one" name="a.html" path="/d/a.html"/>)
    await screen.findByTitle('Preview of a.html')
    rerender(<HtmlPreview html="two" name="a.html" path="/d/a.html"/>)
    await waitFor(() => expect(screen.getByTitle('Preview of a.html').getAttribute('src')).toBe('nexus-page://aaa/a.html?v=t2'))
    expect(pages.close.mock.calls).toEqual([['t1']])
  })
  it('shows a message when the page cannot be opened', async () => {
    pages.open.mockRejectedValueOnce(new Error('nope'))
    render(<HtmlPreview html="x" name="a.html" path="/d/a.html"/>)
    expect((await screen.findByRole('alert')).textContent).toBe('This page could not be shown.')
  })
})

describe('without the desktop bridge', () => {
  it('runs scripts in a frame with no origin of its own', () => {
    render(<HtmlPreview html="<p>x</p>" name="a.html" pageKey="doc:1"/>)
    const f = screen.getByTitle('Preview of a.html')
    expect(f.getAttribute('sandbox').split(' ').sort()).toEqual(['allow-forms', 'allow-modals', 'allow-popups', 'allow-scripts'])
    expect(f.getAttribute('srcdoc')).toContain('data-nexus-shim')
    expect(f.getAttribute('srcdoc')).toContain('<p>x</p>')
  })
  it('opens a link only when its own frame asks, after a tap, and only to the web', () => {
    const openWindow = vi.spyOn(window, 'open').mockReturnValue(null)
    render(<HtmlPreview html="x" name="a.html"/>)
    const source = screen.getByTitle('Preview of a.html').contentWindow
    const send = (url, from = source) => act(() => { window.dispatchEvent(new MessageEvent('message', { data: { type: 'nexusmd:page-link', url }, source: from })) })
    const tapped = isActive => Object.defineProperty(navigator, 'userActivation', { value: { isActive }, configurable: true })
    tapped(true)
    send('https://example.com/', window)
    send('javascript:alert(1)')
    tapped(false)
    send('https://example.com/')
    expect(openWindow).not.toHaveBeenCalled()
    tapped(true)
    send('https://example.com/')
    expect(openWindow).toHaveBeenCalledTimes(1)
    expect(openWindow).toHaveBeenCalledWith('https://example.com/', '_blank', 'noopener')
  })
})
