import React from 'react'
import { DIVIDER } from './tabs.js'

const STEP = 20

/**
 * The bar between two panes. Dragging it, or Left and Right while it has focus, sets the left pane's share of `width`; a
 * double-click resets it. `left` is the left pane's width in px.
 */
export function PaneDivider({ left, width, onChange, onReset }) {
  const grip = React.useRef(null) // how far the pointer is from the left pane's edge, while dragging
  const room = width - DIVIDER
  const move = px => onChange(px / room)
  const release = () => { grip.current = null }
  return (
    <div role="separator" aria-orientation="vertical" aria-label="Resize panes" aria-valuenow={Math.round((left / room) * 100)} tabIndex={0}
      className="pane-divider" title="Drag to resize · double-click for halves"
      onPointerDown={e => {
        if (e.button !== 0) return
        // Held, so the drag goes on over a preview (a page of its own) and outside the window.
        e.currentTarget.setPointerCapture(e.pointerId)
        grip.current = e.clientX - left
      }}
      onMouseDown={e => { e.preventDefault(); e.currentTarget.focus() }} // no text selected along the way
      onPointerMove={e => { if (grip.current !== null) move(e.clientX - grip.current) }}
      onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}
      onKeyDown={e => {
        const by = { ArrowLeft: -STEP, ArrowRight: STEP }[e.key]
        if (!by) return
        e.preventDefault()
        move(left + by)
      }}
      onDoubleClick={onReset} />
  )
}
