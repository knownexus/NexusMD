import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import { createPageHost } from './page-host.cjs'

let base, dir, host
const fetchFile = vi.fn(async p => new Response(fs.readFileSync(p)))
const get = url => host.handle(new Request(url))
const at = (url, rel) => new URL(rel, url).href // what the page's own relative link resolves to
const open = (name, text = 'x', owner = 1) => host.open(owner, { path: join(dir, name), name, text })

beforeEach(() => {
  base = fs.realpathSync.native(fs.mkdtempSync(join(os.tmpdir(), 'page-host-')))
  dir = join(base, 'site')
  fs.mkdirSync(join(dir, 'img'), { recursive: true })
  fs.mkdirSync(join(dir, '.git'))
  fs.writeFileSync(join(dir, 'a.html'), 'on disk')
  fs.writeFileSync(join(dir, 'img', 'p.png'), 'png')
  fs.writeFileSync(join(dir, '.env'), 'SECRET')
  fs.writeFileSync(join(dir, '.git', 'config'), 'SECRET')
  fs.writeFileSync(join(base, 'secret.txt'), 'SECRET')
  fetchFile.mockClear()
  host = createPageHost({ fetchFile })
})
afterEach(() => fs.rmSync(base, { recursive: true, force: true }))

describe('page host', () => {
  it('serves the text it was given, not the file on disk', async () => {
    const r = await get(open('a.html', '<p>unsaved</p>').url)
    expect(await r.text()).toBe('<p>unsaved</p>')
    expect(r.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(r.headers.get('cache-control')).toBe('no-store')
  })
  it('gives a file the same origin every time, and another file another', () => {
    expect(new URL(open('a.html').url).host).toBe(new URL(open('a.html').url).host)
    expect(new URL(open('a.html').url).host).not.toBe(new URL(open('b.html').url).host)
  })
  it('serves neighbours and files in folders below', async () => {
    const r = await get(at(open('a.html').url, 'img/p.png'))
    expect(r.status).toBe(200)
    expect(await r.text()).toBe('png')
  })
  it.each(['.env', '.git/config', '%2e%2e/secret.txt', '..%2fsecret.txt', '..%5csecret.txt', 'missing.png', 'a%00.png', '%E0%A4%A'])('refuses %s', async rel => {
    expect((await get(at(open('a.html').url, rel))).status).toBe(404)
    expect(fetchFile).not.toHaveBeenCalled()
  })
  it.skipIf(process.platform === 'win32')('refuses a link that leads out of the folder or to a dot file', async () => {
    fs.symlinkSync(join(base, 'secret.txt'), join(dir, 'out.txt'))
    fs.symlinkSync(join(dir, '.env'), join(dir, 'alias.txt'))
    expect((await get(at(open('a.html').url, 'out.txt'))).status).toBe(404)
    expect((await get(at(open('a.html').url, 'alias.txt'))).status).toBe(404)
    expect(fetchFile).not.toHaveBeenCalled()
  })
  it('serves nothing beside a page that has no path', async () => {
    const { url } = host.open(1, { key: 'doc:x', name: 'x.html', text: 'hi' })
    expect((await get(url)).status).toBe(200)
    expect((await get(at(url, 'p.png'))).status).toBe(404)
  })
  it('stops serving a page once closed, and all of a window\'s pages with closeOwner', async () => {
    const a = open('a.html'), b = open('b.html'), other = open('c.html', 'x', 2)
    host.close(1, a.token)
    expect((await get(a.url)).status).toBe(404)
    expect((await get(b.url)).status).toBe(200)
    host.closeOwner(1)
    expect((await get(b.url)).status).toBe(404)
    expect((await get(other.url)).status).toBe(200)
  })
  it('does not let one window close another\'s page', async () => {
    const a = open('a.html')
    host.close(2, a.token)
    expect((await get(a.url)).status).toBe(200)
  })
  it('keeps the other view of the same file when one closes', async () => {
    const one = open('a.html', 'one'), two = open('a.html', 'two')
    expect(await (await get(one.url)).text()).toBe('one')
    host.close(1, two.token)
    expect(await (await get(one.url)).text()).toBe('one')
  })
  it('answers a link back to the page itself with its newest text', async () => {
    open('a.html', 'one')
    expect(await (await get(at(open('a.html', 'two').url, 'a.html'))).text()).toBe('two')
  })
  it.each(['my page #1.html', '100%.html', 'guía.html'])('serves %s and its neighbours', async name => {
    const { url } = open(name, 'x')
    expect(await (await get(url)).text()).toBe('x')
    expect((await get(at(url, 'img/p.png'))).status).toBe(200)
  })
  it('refuses a relative path, no path or key, both, and text that is not text', () => {
    expect(() => host.open(1, { path: 'a.html', name: 'a.html', text: '' })).toThrow()
    expect(() => host.open(1, { name: 'a.html', text: '' })).toThrow()
    expect(() => host.open(1, { path: join(dir, 'a.html'), key: 'k', name: 'a.html', text: '' })).toThrow()
    expect(() => host.open(1, { key: 'k', name: 'a.html', text: null })).toThrow()
  })
  it('answers only GET and HEAD', async () => {
    expect((await host.handle(new Request(open('a.html').url, { method: 'POST', body: 'x' }))).status).toBe(405)
  })
})
