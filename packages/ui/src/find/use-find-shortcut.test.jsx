import React from 'react'
import { it, expect, vi, afterEach } from 'vitest'
import { render, fireEvent, cleanup } from '@testing-library/react'
import { useFindShortcut } from './use-find-shortcut.js'

afterEach(cleanup)
function Page({ pane, setOpen }) {
  const ref = React.useRef(null)
  useFindShortcut(ref, { setOpen })
  return <div data-pane={pane}><div ref={ref}/></div>
}
it('Ctrl+F opens only in the pane in use', () => {
  const left = vi.fn(), right = vi.fn()
  const ui = (a, b) => <><Page pane={a} setOpen={left}/><Page pane={b} setOpen={right}/></>
  const { rerender } = render(ui('other', 'current'))
  fireEvent.keyDown(window, { key: 'f', ctrlKey: true })
  expect([left.mock.calls.length, right.mock.calls.length]).toEqual([0, 1])
  rerender(ui('current', 'other'))
  fireEvent.keyDown(window, { key: 'f', ctrlKey: true })
  expect([left.mock.calls.length, right.mock.calls.length]).toEqual([1, 1])
})
it('works as before without panes', () => {
  const open = vi.fn()
  render(<Page setOpen={open}/>)
  fireEvent.keyDown(window, { key: 'f', ctrlKey: true })
  expect(open).toHaveBeenCalledWith(true)
})
