import React from 'react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
vi.mock('@nexusmd/editor-kit/code-editor.jsx', () => ({
  languageForPath: () => 'plaintext',
  CodeEditor: ({ value, ariaLabel }) => <textarea aria-label={ariaLabel} value={value} readOnly />,
}))
import { TextPreview } from './file-preview.jsx'

afterEach(cleanup)
const load = () => Promise.resolve({ text: 'one\nfoo\nthree\n' })
const scroller = () => document.querySelector('.nx-gw-fx-code')

describe('TextPreview kept state', () => {
  it('puts back the scroll and the find of a tab, without counting it as the user', async () => {
    const onKeep = vi.fn()
    render(<TextPreview path="a.txt" load={load} loadKey={1} keptState={{ scrollTop: 300, find: { open: true, query: 'foo', matchCase: false } }} onKeep={onKeep} />)
    await waitFor(() => expect(scroller().scrollTop).toBe(300))
    expect(screen.getByRole('textbox', { name: 'Find in file' }).value).toBe('foo')
    fireEvent.scroll(scroller())
    expect(onKeep.mock.calls.some(([, o]) => o?.user)).toBe(false)
  })

  it('a scroll by the user is kept and counts as the user', async () => {
    const onKeep = vi.fn()
    render(<TextPreview path="a.txt" load={load} loadKey={1} keptState={null} onKeep={onKeep} />)
    await waitFor(() => expect(scroller()).toBeTruthy())
    scroller().scrollTop = 120
    fireEvent.scroll(scroller())
    await waitFor(() => expect(onKeep).toHaveBeenCalledWith({ scrollTop: 120 }, { user: true }))
  })

  it('opening find is kept and counts as the user', async () => {
    const onKeep = vi.fn()
    render(<TextPreview path="a.txt" load={load} loadKey={1} keptState={null} onKeep={onKeep} />)
    await waitFor(() => expect(scroller()).toBeTruthy())
    fireEvent.keyDown(document.querySelector('.nx-gw-fx-code'), { key: 'f', ctrlKey: true })
    await waitFor(() => expect(onKeep.mock.calls.some(([p, o]) => p.find?.open && o?.user)).toBe(true))
  })
})
