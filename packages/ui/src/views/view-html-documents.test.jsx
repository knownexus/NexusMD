import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react'
import { NexusDataProvider, DocumentsView } from '../index.js'
import { HtmlDocumentsView } from './view-html-documents.jsx'
import { linkedHtmlFile as file } from './linked-html-file.js'

const MB = 1024 * 1024
const data = { storage: localStorage, getProfileKey: k => `p.${k}`, pushPref: () => {} }
const show = ui => render(<NexusDataProvider value={data}>{ui}</NexusDataProvider>)
const button = name => screen.getByRole('button', { name })
const box = () => screen.queryByRole('textbox', { name: 'HTML' })
const type = value => fireEvent.change(box(), { target: { value } })
const stored = () => JSON.parse(localStorage.getItem('p.html_documents') ?? '[]')
const seed = docs => localStorage.setItem('p.html_documents', JSON.stringify(docs.map(d => ({ name: null, autoName: 'Untitled', createdAt: 1, updatedAt: 1, ...d }))))

let editor, picker
const desktop = () => {
  editor = { read: vi.fn(async () => ({ text: '<p>disk</p>', stamp: 's1', bom: false })), write: vi.fn(async () => ({ ok: true, stamp: 's2' })) }
  picker = { pickFile: vi.fn(async () => ({ path: '/d/a.html', name: 'a.html' })) }
  window.electronAPI = { editor, picker }
}
beforeEach(() => localStorage.clear())
afterEach(() => { vi.useRealTimers(); cleanup(); act(() => file.close()); delete window.electronAPI; vi.restoreAllMocks() })

describe('saved HTML documents', () => {
  it('saves as you type, named by the title', () => {
    vi.useFakeTimers()
    show(<HtmlDocumentsView/>)
    type('<title>My page</title>')
    act(() => vi.advanceTimersByTime(1500))
    expect(stored()).toMatchObject([{ autoName: 'My page', content: '<title>My page</title>' }])
  })
  it('previews what is being edited', () => {
    show(<HtmlDocumentsView/>)
    type('<title>My page</title><p>x</p>')
    fireEvent.click(button('Preview'))
    expect(screen.getByTitle('Preview of My page').getAttribute('srcdoc')).toContain('<p>x</p>')
    expect(box()).toBeNull()
  })
  it('opens the document asked for as a page, with its storage under its own id', () => {
    seed([{ id: 'one', content: '<p>1</p>', updatedAt: 1 }, { id: 'two', content: '<p>2</p>', updatedAt: 2 }])
    const open = vi.fn(async () => ({ url: 'nexus-page://x/y', token: 't' }))
    window.electronAPI = { pages: { open, close: async () => {} } }
    show(<HtmlDocumentsView openNewest openDocId="one"/>)
    expect(open).toHaveBeenCalledWith({ key: 'p.html_documents#one', name: 'Untitled', text: '<p>1</p>' })
  })
  it('gives each draft storage of its own, which it keeps once saved', () => {
    vi.useFakeTimers()
    const open = vi.fn(async () => ({ url: 'nexus-page://x/y', token: 't' }))
    window.electronAPI = { pages: { open, close: async () => {} } }
    show(<HtmlDocumentsView/>)
    type('<p>a</p>')
    fireEvent.click(button('Preview'))
    act(() => vi.advanceTimersByTime(1500))
    // Saving it did not reload the page under another address.
    expect(open).toHaveBeenCalledTimes(1)
    expect(open.mock.calls[0][0].key).toBe(`p.html_documents#${stored()[0].id}`)
    fireEvent.click(button('New'))
    type('<p>b</p>')
    fireEvent.click(button('Preview'))
    expect(open.mock.calls[1][0].key).not.toBe(open.mock.calls[0][0].key)
  })
  it('does not save a document over 2 MB, and says so', () => {
    vi.useFakeTimers()
    show(<HtmlDocumentsView/>)
    type('x'.repeat(2 * MB + 1))
    act(() => vi.advanceTimersByTime(1500))
    expect(stored()).toEqual([])
    expect(screen.getByRole('alert').textContent).toBe('Too large to keep in the app (2 MB). Export it to save it as a file.')
  })
  it('asks before New throws away text too large to save', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    show(<HtmlDocumentsView/>)
    type('x'.repeat(2 * MB + 1))
    fireEvent.click(button('New'))
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(box().value).toHaveLength(2 * MB + 1)
  })
})

describe('importing, where there are no files on disk to link to', () => {
  const pick = (name, text) => fireEvent.change(screen.getByLabelText('Open'), { target: { files: [Object.assign(new File([text], name, { type: 'text/html' }), { text: async () => text })] } }) // jsdom's File has no text()
  it('adds a copy beside the open document, and shows it', async () => {
    seed([{ id: 'one', content: '<p>1</p>' }])
    show(<HtmlDocumentsView openNewest/>)
    pick('guide.html', '<p>imported</p>')
    expect((await screen.findByTitle('Preview of guide')).getAttribute('srcdoc')).toContain('imported')
    expect(stored().map(d => d.content)).toEqual(['<p>1</p>', '<p>imported</p>'])
  })
  it('refuses one over 2 MB', async () => {
    show(<HtmlDocumentsView/>)
    pick('big.html', 'x'.repeat(2 * MB + 1))
    expect((await screen.findByRole('alert')).textContent).toBe('big.html is too large to keep in the app (2 MB).')
    expect(stored()).toEqual([])
  })
})

describe('a file on disk', () => {
  beforeEach(desktop)
  const openFile = async () => { fireEvent.click(button('Open')); await screen.findByTitle('Preview of a.html') }

  it('opens as a page, without being copied into the app', async () => {
    editor.read.mockResolvedValueOnce({ text: 'y'.repeat(3 * MB), stamp: 's1' })
    show(<HtmlDocumentsView/>)
    await openFile()
    expect(picker.pickFile).toHaveBeenCalledWith({ ext: 'html,htm', pathOnly: true })
    expect(stored()).toEqual([])
    expect(screen.queryByRole('alert')).toBeNull()
  })
  it('saves back to the file, by button or Ctrl+S', async () => {
    show(<HtmlDocumentsView/>)
    await openFile()
    fireEvent.click(button('Edit'))
    type('mine')
    expect(screen.getByText('Unsaved changes')).toBeTruthy()
    await act(async () => { fireEvent.click(button('Save')) })
    expect(editor.write).toHaveBeenLastCalledWith('/d/a.html', 'mine', { expectedStamp: 's1', overwrite: false, bom: false })
    type('again')
    await act(async () => { fireEvent.keyDown(document, { key: 's', ctrlKey: true }) })
    expect(editor.write).toHaveBeenLastCalledWith('/d/a.html', 'again', expect.objectContaining({ expectedStamp: 's2' }))
  })
  it('leaves Ctrl+S alone while another screen is in front', async () => {
    await file.open('/d/a.html'); file.setText('mine')
    show(<HtmlDocumentsView active={false}/>)
    fireEvent.keyDown(document, { key: 's', ctrlKey: true })
    expect(editor.write).not.toHaveBeenCalled()
  })
  it('offers the disk version or mine on a conflict', async () => {
    await file.open('/d/a.html'); file.setText('mine')
    show(<HtmlDocumentsView/>)
    editor.write.mockResolvedValueOnce({ ok: false, conflict: true })
    await act(async () => { fireEvent.click(button('Save')) })
    expect(button('Load the disk version')).toBeTruthy()
    await act(async () => { fireEvent.click(button('Overwrite it with mine')) })
    expect(editor.write).toHaveBeenLastCalledWith('/d/a.html', 'mine', expect.objectContaining({ overwrite: true }))
  })
  it('keeps the open file and its edits when the tool changes', async () => {
    localStorage.setItem('p.documents_active_tab', '"html"')
    show(<DocumentsView/>)
    await openFile()
    fireEvent.click(button('Edit'))
    type('edited')
    fireEvent.click(screen.getByRole('tab', { name: 'JSON Editor' }))
    fireEvent.click(screen.getByRole('tab', { name: 'HTML' }))
    expect(box().value).toBe('edited')
  })
  it('asks before replacing or closing one with unsaved edits', async () => {
    await file.open('/d/a.html'); file.setText('edited')
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    show(<HtmlDocumentsView/>)
    fireEvent.click(button('New'))
    await act(async () => { fireEvent.click(button('Open')) })
    expect(confirm).toHaveBeenCalledTimes(2)
    expect(picker.pickFile).not.toHaveBeenCalled()
    expect(file.getSnapshot().text).toBe('edited')
    confirm.mockReturnValue(true)
    fireEvent.click(button('New'))
    expect(file.getSnapshot()).toBeNull()
    expect(box().value).toBe('')
  })
  it('says why a file could not be opened', async () => {
    editor.read.mockResolvedValueOnce({ missing: true })
    show(<HtmlDocumentsView/>)
    fireEvent.click(button('Open'))
    expect((await screen.findByRole('alert')).textContent).toBe('a.html no longer exists.')
  })
  it('steps aside for a document asked for by name, and can be returned to', async () => {
    seed([{ id: 'one', content: 'saved one' }])
    await file.open('/d/a.html'); file.setText('edited')
    show(<HtmlDocumentsView openNewest openDocId="one"/>)
    expect(screen.getByTitle('Preview of Untitled').getAttribute('srcdoc')).toContain('saved one')
    fireEvent.click(button('Return to a.html'))
    expect(box().value).toBe('edited')
  })
})
