import React from 'react'
import { Icon } from '@nexusmd/ui'
import './tabs.css'

/**
 * The open screens as tabs, in the window's top row. `end` (the window buttons) sits at its right.
 * `shown` are the screens side by side, if two are.
 * Click selects; ×, a middle-click or Delete closes, unless `canClose` is false; dragging a tab onto another moves it there.
 * `onMenu` is asked for a tab's menu (right-click, menu key); `onDragTab` hears which tab is dragged, and null when that ends.
 * Left, Right, Home and End move focus between the tabs. A full strip scrolls sideways.
 */
export function TabStrip({ tabs, current, shown = [], canClose, onSelect, onClose, onMove, onMenu, onDragTab, end = null }) {
  const list = React.useRef(null)
  const [dragId, setDragId] = React.useState(null)
  const [overId, setOverId] = React.useState(null)
  const endDrag = () => { setDragId(null); setOverId(null); onDragTab?.(null) }

  const buttons = () => [...list.current.querySelectorAll('[role="tab"]')]
  const order = tabs.map(t => t.id).join('\n')
  // The current tab is kept in view: when it changes, when tabs are added or moved, and when the strip or the tab changes size
  // (the window, the sidebar).
  React.useEffect(() => {
    const tab = buttons().find(b => b.getAttribute('aria-selected') === 'true')?.parentElement
    const reveal = () => tab?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    reveal()
    if (!tab || typeof ResizeObserver === 'undefined') return undefined
    const sizes = new ResizeObserver(reveal)
    sizes.observe(list.current)
    sizes.observe(tab)
    return () => sizes.disconnect()
  }, [current, order])
  // A tab closed from the keyboard takes the focus with it: give it to the current one.
  const closedByKey = React.useRef(false)
  React.useEffect(() => {
    if (closedByKey.current) buttons().find(b => b.getAttribute('aria-selected') === 'true')?.focus()
    closedByKey.current = false
  }, [order])

  const onKeyDown = id => e => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
    if (e.key === 'Delete') {
      if (canClose) { closedByKey.current = true; onClose(id) }
    } else {
      const all = buttons()
      const at = all.indexOf(e.currentTarget)
      const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: all.length - 1 }[e.key]
      if (to === undefined) return
      all[(to + all.length) % all.length].focus()
    }
    // The key was the strip's, not the screen's below.
    e.preventDefault()
    e.stopPropagation()
  }

  return (
    <div className="tab-strip">
      <div ref={list} role="tablist" aria-label="Open screens" className="tab-strip-list"
        onWheel={e => { if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY }}>
        {tabs.map((t, i) => (
          <div key={t.id} role="presentation" className="tab-strip-tab" data-current={t.id === current || undefined}
            data-shown={(t.id !== current && shown.includes(t.id)) || undefined}
            data-dragging={dragId === t.id || undefined} data-over={(overId === t.id && dragId !== t.id) || undefined}
            draggable
            onDragStart={e => { setDragId(t.id); onDragTab?.(t.id); e.dataTransfer.effectAllowed = 'move' }}
            onDragEnd={endDrag}
            onDragOver={e => { if (!dragId) return; e.preventDefault(); setOverId(t.id) }}
            onDrop={e => { if (!dragId) return; e.preventDefault(); if (dragId !== t.id) onMove(dragId, i); endDrag() }}
            onContextMenu={e => {
              if (!onMenu) return
              e.preventDefault()
              const from = e.currentTarget.querySelector('[role="tab"]')
              const at = from.getBoundingClientRect()
              // The menu key has no pointer: the menu opens under the tab.
              onMenu(t.id, e.clientX || e.clientY ? { x: e.clientX, y: e.clientY, from } : { x: at.left, y: at.bottom, from })
            }}
            // Chromium starts its scroll-anywhere mode on a middle press.
            onMouseDown={e => { if (e.button === 1) e.preventDefault() }}
            onAuxClick={e => { if (e.button === 1 && canClose) onClose(t.id) }}>
            <button type="button" role="tab" aria-selected={t.id === current} tabIndex={t.id === current ? 0 : -1} title={t.label}
              onClick={() => onSelect(t.id)} onKeyDown={onKeyDown(t.id)}>
              <Icon name={t.icon} size={14} />
              <span>{t.label}</span>
            </button>
            {canClose && (
              <button type="button" className="tab-strip-x" tabIndex={-1} aria-label={`Close ${t.label}`} title="Close" onClick={() => onClose(t.id)}>
                <Icon name="x" size={12} />
              </button>
            )}
          </div>
        ))}
      </div>
      {end}
    </div>
  )
}
