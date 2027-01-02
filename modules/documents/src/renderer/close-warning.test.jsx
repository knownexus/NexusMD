import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react'
import documents from './index.js'
import { DocumentsApp } from './documents-app.jsx'
import { openedFiles } from './opened.js'
import { linkedHtmlFile } from '@nexusmd/ui'

const warning = () => documents.closeWarning('markdown')
const type = value => fireEvent.change(document.querySelector('textarea'), { target: { value } })
beforeEach(() => localStorage.clear())
afterEach(() => { cleanup(); delete window.electronAPI })

describe('an HTML file with unsaved changes', () => {
  const edit = async () => {
    window.electronAPI = { editor: { read: async () => ({ text: 'a', stamp: 's' }) } }
    await linkedHtmlFile.open('/x/a.html')
    linkedHtmlFile.setText('b')
  }
  afterEach(() => linkedHtmlFile.close())
  it('is warned about whichever tool is showing', async () => {
    await edit()
    render(<DocumentsApp/>)
    expect(warning()).toBe('Unsaved changes to a.html will be lost.')
  })
  it('holds the window open, until it is saved or closed', async () => {
    documents.activate({ capabilities: { provide() {} } })
    const leave = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented }
    expect(leave()).toBe(false)
    await edit()
    expect(leave()).toBe(true)
  })
})

describe('closing Documents', () => {
  it('asks about a JSON file with unsaved changes, until it is saved', async () => {
    const write = vi.fn().mockResolvedValue({ ok: true, stamp: 'v2' })
    window.electronAPI = { editor: { write } }
    render(<DocumentsApp/>)
    act(() => { openedFiles.add({ path: '/x/data.json', name: 'data.json', text: '{"a":1}', stamp: 'v1' }) })
    expect(warning()).toBeNull()
    type('{"a":2}')
    expect(warning()).toBe('Unsaved changes to data.json will be lost.')
    type('{"a":1}')
    expect(warning()).toBeNull()
    type('{"a":3}')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(warning()).toBeNull())
    expect(write).toHaveBeenCalledTimes(1)
  })
  it('still asks when the save was refused', async () => {
    const write = vi.fn().mockResolvedValue({ ok: false, conflict: true })
    window.electronAPI = { editor: { write } }
    render(<DocumentsApp/>)
    act(() => { openedFiles.add({ path: '/x/b.json', name: 'b.json', text: '{"a":1}', stamp: 'v1' }) })
    type('{"a":2}')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText(/File changed on disk/)
    expect(warning()).toBe('Unsaved changes to b.json will be lost.')
  })
  it('asks nothing once the screen is gone', () => {
    const { unmount } = render(<DocumentsApp/>)
    act(() => { openedFiles.add({ path: '/x/c.json', name: 'c.json', text: '{"a":1}', stamp: 'v1' }) })
    type('{"a":2}')
    unmount()
    expect(warning()).toBeNull()
  })
  it('asks nothing for a Markdown file tab: its edits are kept', () => {
    render(<DocumentsApp/>)
    act(() => { openedFiles.add({ path: '/x/a.md', name: 'a.md', text: '# a', stamp: 'v1' }) })
    type('# changed')
    expect(openedFiles.getSnapshot().tabs[0].dirty).toBe(true)
    expect(warning()).toBeNull()
  })
})
