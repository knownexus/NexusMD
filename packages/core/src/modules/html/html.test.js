import { describe, it, expect, vi } from 'vitest'
import { isHtmlFile, htmlAutoName, withPageShim, MAX_HTML_BYTES, MAX_TEXT_BYTES } from '@nexusmd/core'

describe('HTML files', () => {
  it('names a page by its title', () => {
    expect(htmlAutoName('<title>\n Mando\'a &amp; Guide </title>')).toBe("Mando'a & Guide")
    expect(htmlAutoName('<TITLE lang="en">A &#39;b&#39; &lt;c&gt;</TITLE>')).toBe("A 'b' <c>")
    expect(htmlAutoName('<p>x</p>')).toBe('Untitled')
    expect(htmlAutoName('<title>  </title>')).toBe('Untitled')
    expect(htmlAutoName(`<title>${'x'.repeat(200)}</title>`)).toHaveLength(80)
  })
  it('knows HTML by name or type', () => {
    expect(isHtmlFile({ name: 'A.HTM' })).toBe(true)
    expect(isHtmlFile({ name: '/d/a.html' })).toBe(true)
    expect(isHtmlFile({ name: 'x', type: 'text/html; charset=utf-8' })).toBe(true)
    expect(isHtmlFile({ name: 'a.html.txt' })).toBe(false)
    expect(isHtmlFile({ name: 'html' })).toBe(false)
    expect(isHtmlFile()).toBe(false)
  })
  it('has a larger limit than other text', () => expect([MAX_HTML_BYTES, MAX_TEXT_BYTES]).toEqual([25 * 1024 * 1024, 5 * 1024 * 1024]))
})

describe('the stand-in for a page with no address of its own', () => {
  it('goes before the page\'s first script and after the doctype', () => {
    const out = withPageShim('<!-- <head> --><!DOCTYPE html><html lang="en"><head><script>first()</script></head></html>')
    expect(out.indexOf('<!DOCTYPE')).toBeLessThan(out.indexOf('data-nexus-shim'))
    expect(out.indexOf('<head><script data-nexus-shim>')).toBeGreaterThan(0)
    expect(out.indexOf('data-nexus-shim')).toBeLessThan(out.indexOf('first()'))
  })
  it('handles a fragment with no html or head', () => expect(withPageShim('<p>x</p>')).toMatch(/^<script data-nexus-shim>.*<p>x<\/p>$/s))

  // Runs the stand-in's own code against a made-up window.
  const run = () => {
    const code = withPageShim('').replace(/^<script data-nexus-shim>|<\/script>$/g, '')
    const win = { parent: { postMessage: vi.fn() }, location: { hash: '' }, addEventListener: (_t, fn) => { win.click = fn } }
    new Function('window', 'location', code)(win, win.location)
    const click = (href, over = {}) => {
      const e = { defaultPrevented: false, preventDefault: vi.fn(), target: { closest: () => ({ getAttribute: () => href, href }) }, ...over }
      win.click(e)
      return e.preventDefault.mock.calls.length > 0
    }
    return { win, click }
  }
  it('keeps what the page stores until it closes', () => {
    const { win } = run()
    win.localStorage.setItem('a', 1)
    expect(win.localStorage.getItem('a')).toBe('1')
    expect([win.localStorage.length, win.localStorage.key(0), win.localStorage.getItem('no')]).toEqual([1, 'a', null])
    expect(win.sessionStorage.getItem('a')).toBeNull()
    win.localStorage.removeItem('a')
    expect(win.localStorage.length).toBe(0)
  })
  it('scrolls to in-page links itself, and hands web links to the app', () => {
    const { win, click } = run()
    expect(click('#end')).toBe(true)
    expect(win.location.hash).toBe('#end')
    expect(click('https://example.com/')).toBe(true)
    expect(win.parent.postMessage).toHaveBeenCalledWith({ type: 'nexusmd:page-link', url: 'https://example.com/' }, '*')
  })
  it('leaves a click the page handled alone', () => {
    const { win, click } = run()
    expect(click('#end', { defaultPrevented: true })).toBe(false)
    expect(win.location.hash).toBe('')
  })
})
