import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createLinkedHtmlFile } from './linked-html-file.js'

let api, f
beforeEach(async () => {
  api = {
    read: vi.fn(async () => ({ text: 'a\r\nb\r\n', stamp: 's1', bom: true })),
    write: vi.fn(async () => ({ ok: true, stamp: 's2' })),
  }
  f = createLinkedHtmlFile({ api: () => api })
  await f.open('/d/a.html')
})

describe('the HTML file open from disk', () => {
  it('writes back with the file\'s own line endings and stamp', async () => {
    expect(f.getSnapshot()).toMatchObject({ path: '/d/a.html', name: 'a.html', text: 'a\nb\n' })
    f.setText('a\nc\n')
    expect(f.unsavedName()).toBe('a.html')
    expect(await f.save()).toBe(true)
    expect(api.write).toHaveBeenCalledWith('/d/a.html', 'a\r\nc\r\n', { expectedStamp: 's1', overwrite: false, bom: true })
    expect(f.unsavedName()).toBeNull()
    expect(f.getSnapshot()).toMatchObject({ stamp: 's2', saving: false })
  })
  it('keeps the edits and reports a conflict when the file changed, until one side is chosen', async () => {
    f.setText('mine')
    api.write.mockResolvedValueOnce({ ok: false, conflict: true })
    expect(await f.save()).toBe(false)
    expect(f.getSnapshot()).toMatchObject({ conflict: true, text: 'mine' })
    expect(await f.save({ overwrite: true })).toBe(true)
    expect(api.write.mock.calls.at(-1)[2].overwrite).toBe(true)
    expect(f.getSnapshot().conflict).toBe(false)
  })
  it('takes the disk\'s version on reload', async () => {
    f.setText('mine')
    api.read.mockResolvedValueOnce({ text: 'theirs', stamp: 's9', bom: false })
    await f.reload()
    expect(f.getSnapshot()).toMatchObject({ text: 'theirs', saved: 'theirs', stamp: 's9', conflict: false })
  })
  it('says why a save failed, and when the file is gone lets the next save create it', async () => {
    f.setText('mine')
    api.write.mockRejectedValueOnce(new Error("Error invoking remote method 'editor:write': Error: disk full"))
    expect(await f.save()).toBe(false)
    expect(f.getSnapshot()).toMatchObject({ error: 'disk full', saving: false, text: 'mine' })
    api.write.mockResolvedValueOnce({ ok: false, missing: true })
    await f.save()
    expect(f.getSnapshot()).toMatchObject({ error: 'a.html no longer exists. Save again to create it.', stamp: null })
  })
  it('keeps text typed during a save as unsaved', async () => {
    f.setText('one')
    const saving = f.save()
    f.setText('two')
    await saving
    expect(f.getSnapshot()).toMatchObject({ text: 'two', saved: 'one' })
    expect(f.unsavedName()).toBe('a.html')
  })
  it('does not put a finished save onto a file opened meanwhile', async () => {
    f.setText('one')
    const saving = f.save()
    await f.open('/d/b.html')
    await saving
    expect(f.getSnapshot()).toMatchObject({ path: '/d/b.html', stamp: 's1', saving: false })
  })
  it('keeps the open file when another cannot be read', async () => {
    api.read.mockResolvedValueOnce({ missing: true })
    await expect(f.open('/d/gone.html')).rejects.toThrow('gone.html no longer exists.')
    expect(f.getSnapshot().path).toBe('/d/a.html')
  })
  it('tells its listeners, and closes', () => {
    const fn = vi.fn()
    const off = f.subscribe(fn)
    f.setText('x'); f.close(); off()
    expect(fn).toHaveBeenCalledTimes(2)
    expect(f.getSnapshot()).toBeNull()
    expect(f.unsavedName()).toBeNull()
  })
})
