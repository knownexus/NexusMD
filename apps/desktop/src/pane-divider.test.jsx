import React from 'react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { PaneDivider } from './pane-divider.jsx'

afterEach(cleanup)
// jsdom has no PointerEvent: a mouse event under the pointer's name carries the coordinates.
const pointer = (el, type, clientX, button = 0) => fireEvent(el, new MouseEvent(type, { bubbles: true, cancelable: true, clientX, button }))
function setup() {
  const onChange = vi.fn(), onReset = vi.fn()
  render(<PaneDivider left={500} width={1006} onChange={onChange} onReset={onReset}/>)
  const bar = screen.getByRole('separator', { name: 'Resize panes' })
  bar.setPointerCapture = vi.fn()
  return { bar, onChange, onReset }
}
describe('PaneDivider', () => {
  it('drags, holding on to the pointer so a preview beneath cannot take it', () => {
    const { bar, onChange } = setup()
    pointer(bar, 'pointermove', 700)
    expect(onChange).not.toHaveBeenCalled()
    pointer(bar, 'pointerdown', 503)
    expect(bar.setPointerCapture).toHaveBeenCalled()
    pointer(bar, 'pointermove', 603)
    expect(onChange).toHaveBeenLastCalledWith(0.6)
  })
  it.each(['pointerup', 'pointercancel', 'lostpointercapture'])('lets go on %s', end => {
    const { bar, onChange } = setup()
    pointer(bar, 'pointerdown', 503)
    pointer(bar, end, 503)
    pointer(bar, 'pointermove', 700)
    expect(onChange).not.toHaveBeenCalled()
  })
  it('ignores the right button', () => {
    const { bar, onChange } = setup()
    pointer(bar, 'pointerdown', 503, 2)
    pointer(bar, 'pointermove', 700)
    expect(onChange).not.toHaveBeenCalled()
  })
  it('moves with the arrow keys, and a double-click resets it', () => {
    const { bar, onChange, onReset } = setup()
    fireEvent.keyDown(bar, { key: 'ArrowLeft' })
    fireEvent.keyDown(bar, { key: 'ArrowRight' })
    expect(onChange.mock.calls).toEqual([[0.48], [0.52]])
    fireEvent.doubleClick(bar)
    expect(onReset).toHaveBeenCalled()
  })
})
