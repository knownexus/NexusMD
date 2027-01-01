import { describe, it, expect, vi, beforeEach } from 'vitest'
import { EventEmitter } from 'node:events'
import { registerPages } from './index.cjs'

let handlers, session, serve, app, other, pages
const contents = id => Object.assign(new EventEmitter(), { id })
beforeEach(() => {
  handlers = {}
  app = contents(1); other = contents(2)
  session = { setPermissionRequestHandler: vi.fn(), setPermissionCheckHandler: vi.fn() }
  pages = registerPages({
    ipcMain: { handle: (c, fn) => { handlers[c] = fn } },
    protocol: { handle: (_scheme, fn) => { serve = fn } },
    session, net: { fetch: vi.fn() }, isAppContents: wc => wc === app,
  })
})
const open = (sender = app) => handlers['pages:open']({ sender }, { key: 'k', name: 'a.html', text: 'x' })
const status = async url => (await serve(new Request(url))).status

describe('pages in the shell', () => {
  it('opens and closes a page for the app window', async () => {
    const { url, token } = open()
    expect(await status(url)).toBe(200)
    handlers['pages:close']({ sender: app }, token)
    expect(await status(url)).toBe(404)
  })
  it('takes no pages from any other window', () => expect(() => open(other)).toThrow())
  it('drops a window\'s pages when it reloads, not when it moves within itself', async () => {
    const { url } = open()
    app.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true })
    app.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false })
    expect(await status(url)).toBe(200)
    app.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
    expect(await status(url)).toBe(404)
  })
  it('drops a window\'s pages when it closes, and listens once however many it opens', async () => {
    const { url } = open(); open(); open()
    expect(app.listenerCount('destroyed')).toBe(1)
    app.emit('destroyed')
    expect(await status(url)).toBe(404)
  })
  it('limits a pop-out window too: a page may have opened it, and can script it', () => {
    pages.restrict(other)
    const request = session.setPermissionRequestHandler.mock.calls[0][0]
    const check = session.setPermissionCheckHandler.mock.calls[0][0]
    const cb = vi.fn()
    request(other, 'media', cb, { isMainFrame: true })
    expect(cb).toHaveBeenCalledWith(false)
    expect(check(other, 'clipboard-read', '', { isMainFrame: true })).toBe(false)
    expect(check(other, 'clipboard-sanitized-write', '', { isMainFrame: true })).toBe(true)
  })
  it('limits frames in the app window only', () => {
    const request = session.setPermissionRequestHandler.mock.calls[0][0]
    const check = session.setPermissionCheckHandler.mock.calls[0][0]
    const ask = (wc, isMainFrame) => { const cb = vi.fn(); request(wc, 'geolocation', cb, { isMainFrame }); return cb.mock.calls[0][0] }
    expect([ask(app, false), ask(app, true), ask(other, false)]).toEqual([false, true, true])
    expect([check(app, 'geolocation', '', { isMainFrame: false }), check(app, 'geolocation', '', { isMainFrame: true }), check(other, 'geolocation', '', { isMainFrame: false })]).toEqual([false, true, true])
  })
})
