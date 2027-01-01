import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react'
import documents from './index.js'
import { DocumentsApp } from './documents-app.jsx'
import { openedFiles } from './opened.js'

const warning = () => documents.closeWarning('markdown')
const type = value => fireEvent.change(document.querySelector('textarea'), { target: { value } })
beforeEach(() => localStorage.clear())
afterEach(() => { cleanup(); delete window.electronAPI })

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
