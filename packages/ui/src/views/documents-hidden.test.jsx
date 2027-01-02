// The Documents page kept open behind another screen (`active` false) leaves that screen's paste, drop and keys alone.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react'
import { DocumentsView } from './view-documents.jsx'
import { JsonEditorView } from './view-json-editor.jsx'

const editor = () => document.querySelector('textarea')
const paste = (text) => act(() => {
  const e = new Event('paste', { bubbles: true, cancelable: true })
  e.clipboardData = { getData: () => text }
  document.body.dispatchEvent(e)
})
const drop = () => {
  const e = new Event('drop', { bubbles: true, cancelable: true })
  e.dataTransfer = { files: [new File(['dropped'], 'd.md')] }
  act(() => { document.body.dispatchEvent(e) })
  return e
}
beforeEach(() => localStorage.clear())
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('Documents behind another screen', () => {
  it('a paste does not replace the document', () => {
    const { rerender } = render(<DocumentsView active={false}/>)
    const before = editor().value
    paste('for the other screen')
    expect(editor().value).toBe(before)
    rerender(<DocumentsView/>)
    paste('for Documents')
    expect(editor().value).toBe('for Documents')
  })
  it('a dropped file is not loaded', () => {
    const read = vi.spyOn(FileReader.prototype, 'readAsText').mockImplementation(() => {})
    const { rerender } = render(<DocumentsView active={false}/>)
    expect(drop().defaultPrevented).toBe(false)
    expect(read).not.toHaveBeenCalled()
    rerender(<DocumentsView/>)
    drop()
    expect(read).toHaveBeenCalledTimes(1)
  })
  it('Ctrl+S, Ctrl+Z and Ctrl+Y do nothing in the JSON editor', () => {
    const write = vi.fn().mockResolvedValue({ ok: true, stamp: 'v2' })
    window.electronAPI = { editor: { write } }
    const source = { path: '/x/a.json', name: 'a.json', text: '{"a":1}', stamp: 'v1' }
    const { rerender } = render(<JsonEditorView source={source} active={false}/>)
    for (const key of ['s', 'z', 'y']) expect(fireEvent.keyDown(document.body, { key, ctrlKey: true })).toBe(true)
    expect(write).not.toHaveBeenCalled()
    rerender(<JsonEditorView source={source}/>)
    expect(fireEvent.keyDown(document.body, { key: 's', ctrlKey: true })).toBe(false)
    delete window.electronAPI
  })
  it('its node sheet is not shown over the other screen, and keeps what was typed', () => {
    const source = { path: '/x/a.json', name: 'a.json', text: '{"name":"Ann"}', stamp: 'v1' }
    const { rerender } = render(<JsonEditorView source={source}/>)
    fireEvent.click(document.querySelector('.je-actions button'))
    const input = () => document.querySelector('.m-sheet-overlay input')
    fireEvent.change(input(), { target: { value: 'typed' } })
    rerender(<JsonEditorView source={source} active={false}/>)
    expect(document.querySelector('.m-sheet-overlay').style.display).toBe('none')
    fireEvent.keyDown(document.body, { key: 'Escape' })
    rerender(<JsonEditorView source={source}/>)
    expect(document.querySelector('.m-sheet-overlay').style.display).toBe('')
    expect(input().value).toBe('typed')
  })
  it('something dragged that is not a file is left alone', () => {
    render(<DocumentsView/>)
    const e = new Event('dragover', { bubbles: true, cancelable: true })
    e.dataTransfer = { types: ['text/plain'], files: [] }
    act(() => { document.body.dispatchEvent(e) })
    expect(e.defaultPrevented).toBe(false)
    const d = new Event('dragover', { bubbles: true, cancelable: true })
    d.dataTransfer = { types: ['Files'], files: [] }
    act(() => { document.body.dispatchEvent(d) })
    expect(d.defaultPrevented).toBe(true)
  })

  it('its node sheet stays while another pane is in use', () => {
    const source = { path: '/x/a.json', name: 'a.json', text: '{"name":"Ann"}', stamp: 'v1' }
    const { rerender } = render(<JsonEditorView source={source}/>)
    fireEvent.click(document.querySelector('.je-actions button'))
    rerender(<JsonEditorView source={source} active={false} visible/>)
    expect(document.querySelector('.m-sheet-overlay').style.display).toBe('')
  })
})

describe('Documents beside another screen', () => {
  const page = (inUse) => (
    <>
      <nav data-testid="sidebar"/>
      <div data-pane={inUse ? 'current' : 'other'} data-testid="own"><DocumentsView active={inUse} visible/></div>
      <div data-pane={inUse ? 'other' : 'current'} data-testid="next"/>
    </>
  )
  const dropOn = (id) => {
    const e = new Event('drop', { bubbles: true, cancelable: true })
    e.dataTransfer = { files: [new File(['dropped'], 'd.md')] }
    act(() => { screen.getByTestId(id).dispatchEvent(e) })
  }
  let read
  beforeEach(() => { read = vi.spyOn(FileReader.prototype, 'readAsText').mockImplementation(() => {}) })
  it.each([true, false])('a file dropped on its pane opens there (in use: %s)', (inUse) => {
    render(page(inUse))
    dropOn('own')
    expect(read).toHaveBeenCalledTimes(1)
  })
  it.each([true, false])('a file dropped on the other pane is not taken (in use: %s)', (inUse) => {
    render(page(inUse))
    dropOn('next')
    expect(read).not.toHaveBeenCalled()
  })
  it('a file dropped outside both panes goes to the one in use', () => {
    const { rerender } = render(page(false))
    dropOn('sidebar')
    expect(read).not.toHaveBeenCalled()
    rerender(page(true))
    dropOn('sidebar')
    expect(read).toHaveBeenCalledTimes(1)
  })
})
