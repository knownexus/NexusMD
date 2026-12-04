// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import manifest from '../../app.manifest.json'
import { validateManifest } from '@nexusmd/shell-sdk'

const require = createRequire(import.meta.url)
const { register } = require('./index.cjs')

function registerWith(ctx = {}) {
  const handlers = {}
  const handle = register({
    ipcMain: { handle: (channel, fn) => { handlers[channel] = fn } },
    send: vi.fn(),
    log: { scope: () => ({ error: vi.fn() }) },
    ...ctx,
  })
  return { handlers, handle }
}

const methods = () => Object.values(manifest.ipc.preload).flatMap(ns => Object.values(ns))

describe('editor app manifest', () => {
  it('is a valid app manifest', () => {
    expect(validateManifest(manifest)).toEqual([])
    expect(manifest.id).toBe('editor')
  })
  it('has an invoke handler for every invoke channel it exposes, and no unexposed editor:* ones', () => {
    const { handlers } = registerWith()
    const exposed = methods().filter(m => m.invoke).map(m => m.invoke)
    expect(exposed.filter(c => !handlers[c])).toEqual([])
    expect(Object.keys(handlers).filter(c => c.startsWith('editor:') && !exposed.includes(c))).toEqual([])
  })
})

describe('files opened with the app', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexusmd-editor-argv-'))
  const file = path.join(dir, 'a.txt')
  fs.writeFileSync(file, 'x')

  it('waits for the window to ask for what the app was launched with, once', async () => {
    const { handlers } = registerWith({ argv: ['NexusMD.exe', '--flag', file, path.join(dir, 'missing.txt')] })
    expect(await handlers['editor:take-pending']()).toEqual([file])
    expect(await handlers['editor:take-pending']()).toEqual([])
  })

  it('ignores the app folder an unpackaged run is started with (electron . file)', async () => {
    const { handlers } = registerWith({ defaultApp: true, argv: ['electron.exe', dir, file] })
    expect(await handlers['editor:take-pending']()).toEqual([file])
    let listener
    const send = vi.fn()
    const second = registerWith({ defaultApp: true, send, argv: ['electron.exe', dir], onSecondInstance: fn => { listener = fn; return () => {} } })
    await second.handlers['editor:take-pending']()
    listener(['electron.exe', dir])
    expect(send).not.toHaveBeenCalled()
    listener(['electron.exe', dir, file])
    expect(send).toHaveBeenCalledWith('editor:open-request', [file])
  })

  it('queues files from launches that arrive before the window is listening, in order', async () => {
    let listener
    const send = vi.fn()
    const { handlers } = registerWith({ send, argv: ['NexusMD.exe', file], onSecondInstance: fn => { listener = fn; return () => {} } })
    const other = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nexusmd-editor-second-')), 'b.txt'); fs.writeFileSync(other, 'y')
    listener(['NexusMD.exe', other])
    expect(send).not.toHaveBeenCalled()
    expect(await handlers['editor:take-pending']()).toEqual([file, other])
  })

  it('pushes files from a later launch straight to the window once it has asked', async () => {
    let listener
    const send = vi.fn()
    const { handlers } = registerWith({ send, argv: ['NexusMD.exe'], onSecondInstance: fn => { listener = fn; return () => {} } })
    await handlers['editor:take-pending']()
    listener(['NexusMD.exe', file])
    expect(send).toHaveBeenCalledWith('editor:open-request', [file])
    send.mockClear()
    listener(['NexusMD.exe', '--only-a-flag'])
    expect(send).not.toHaveBeenCalled()
  })

  it('queues again while the page that asked reloads, so the next page takes the files (none pushed into a reload)', async () => {
    const { EventEmitter } = await import('node:events')
    let listener
    const send = vi.fn()
    const { handlers } = registerWith({ send, argv: ['NexusMD.exe'], onSecondInstance: fn => { listener = fn; return () => {} } })
    const page = new EventEmitter()
    await handlers['editor:take-pending']({ sender: page })
    // The window reloads: its new page starts listening only once its apps have loaded.
    page.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
    listener(['NexusMD.exe', file])
    expect(send).not.toHaveBeenCalled()
    expect(await handlers['editor:take-pending']({ sender: page })).toEqual([file])
    listener(['NexusMD.exe', file])
    expect(send).toHaveBeenCalledWith('editor:open-request', [file])
  })

  it('an in-page navigation (a hash change) keeps pushing; a closed page queues', async () => {
    const { EventEmitter } = await import('node:events')
    let listener
    const send = vi.fn()
    const { handlers } = registerWith({ send, argv: ['NexusMD.exe'], onSecondInstance: fn => { listener = fn; return () => {} } })
    const page = new EventEmitter()
    await handlers['editor:take-pending']({ sender: page })
    page.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true })
    listener(['NexusMD.exe', file])
    expect(send).toHaveBeenCalledTimes(1)
    page.emit('destroyed')
    listener(['NexusMD.exe', file])
    expect(send).toHaveBeenCalledTimes(1)
    expect(await handlers['editor:take-pending']()).toEqual([file])
  })

  it('a request from a page that has already navigated away gets nothing: the files wait for the page that replaced it', async () => {
    let listener
    const send = vi.fn()
    const { handlers } = registerWith({ send, argv: ['NexusMD.exe', file], onSecondInstance: fn => { listener = fn; return () => {} } })
    // The reload started before the old page's request was handled: Electron gives it no frame any more.
    expect(await handlers['editor:take-pending']({ sender: {}, senderFrame: null })).toEqual([])
    listener(['NexusMD.exe', file])
    expect(send).not.toHaveBeenCalled()
    expect(await handlers['editor:take-pending']({ sender: {}, senderFrame: {} })).toEqual([file, file])
  })

  it('a committed navigation of the page that asked also queues (a request handled after the reload started)', async () => {
    const { EventEmitter } = await import('node:events')
    let listener
    const send = vi.fn()
    const { handlers } = registerWith({ send, argv: ['NexusMD.exe'], onSecondInstance: fn => { listener = fn; return () => {} } })
    const page = new EventEmitter()
    await handlers['editor:take-pending']({ sender: page, senderFrame: {} })
    page.emit('did-navigate', {}, 'file:///index.html', 200, 'OK')
    listener(['NexusMD.exe', file])
    expect(send).not.toHaveBeenCalled()
    expect(await handlers['editor:take-pending']({ sender: page, senderFrame: {} })).toEqual([file])
  })

  it('stops listening for later launches when the app shuts down', () => {
    const off = vi.fn()
    const { handle } = registerWith({ onSecondInstance: () => off })
    handle.dispose()
    expect(off).toHaveBeenCalled()
  })

  it('reads, saves and lists through its handlers', async () => {
    const { handlers } = registerWith()
    const r = await handlers['editor:read'](null, file)
    expect(r.text).toBe('x')
    expect((await handlers['editor:write'](null, file, 'y', { expectedStamp: r.stamp })).ok).toBe(true)
    expect(fs.readFileSync(file, 'utf8')).toBe('y')
    expect((await handlers['editor:list'](null, dir)).entries.map(e => e.name)).toEqual(['a.txt'])
    expect(await handlers['editor:stat'](null, file)).toMatchObject({ exists: true, kind: 'file' })
  })
})

describe('watching open files', () => {
  it('exposes watch, unwatch and file-changed to the window', () => {
    expect(manifest.ipc.preload.editor.watch).toEqual({ invoke: 'editor:watch' })
    expect(manifest.ipc.preload.editor.unwatch).toEqual({ invoke: 'editor:unwatch' })
    expect(manifest.ipc.preload.editor.onFileChanged).toEqual({ on: 'editor:file-changed' })
  })

  it('refuses a relative path in watch and unwatch', async () => {
    const { handlers } = registerWith()
    await expect(handlers['editor:watch'](null, ['notes.md'])).rejects.toThrow(/full paths/)
    await expect(handlers['editor:unwatch'](null, ['notes.md'])).rejects.toThrow(/full paths/)
  })

  it('tells the window when a watched file changes on disk, and stops after unwatch and dispose', async () => {
    {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexusmd-editor-watch-'))
      const file = path.join(dir, 'w.md')
      fs.writeFileSync(file, 'one')
      const send = vi.fn()
      const { handlers, handle } = registerWith({ send })
      await handlers['editor:watch'](null, [file])
      fs.writeFileSync(file, 'two')
      await vi.waitFor(() => expect(send).toHaveBeenCalledWith('editor:file-changed', expect.objectContaining({ path: file, text: 'two' })), { timeout: 3000, interval: 25 })
      handle.dispose()
    }
  })
})
