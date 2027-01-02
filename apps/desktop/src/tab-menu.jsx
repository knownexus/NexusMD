import React from 'react'
import { createPortal } from 'react-dom'

/**
 * A tab's menu, at the pointer. `menu` is { x, y, label, from, items: [{ label, onSelect, disabled }] } or null. It closes on a
 * choice, Escape (the focus then goes back to `from`), a press elsewhere, or the window losing focus. Up and Down move between the items.
 */
export function TabMenu({ menu, onClose }) {
  const root = React.useRef(null)
  const close = React.useRef(onClose)
  close.current = onClose
  const items = () => [...root.current.querySelectorAll('[role="menuitem"]:not(:disabled)')]
  React.useEffect(() => {
    if (!menu) return undefined
    const away = e => { if (!root.current?.contains(e.target)) close.current() }
    const blur = () => close.current()
    window.addEventListener('pointerdown', away)
    window.addEventListener('blur', blur)
    ;(items()[0] ?? root.current).focus()
    return () => {
      window.removeEventListener('pointerdown', away)
      window.removeEventListener('blur', blur)
    }
  }, [menu])
  if (!menu) return null
  const onKeyDown = e => {
    e.stopPropagation() // the menu has the keys while it is open
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); onClose(); menu.from?.focus() }
    if (!by) return
    e.preventDefault()
    const all = items()
    if (all.length) all[(all.indexOf(document.activeElement) + by + all.length) % all.length].focus()
  }
  // Last in the page, over a sheet covering the window: the header under it drags the window, and there the system takes the mouse
  // before the page sees it. Areas apply in page order, so these must come after the header's.
  return createPortal(<>
    <div className="tab-menu-sheet" />
    <div ref={root} role="menu" aria-label={menu.label} tabIndex={-1} className="tab-menu" style={{ left: Math.min(menu.x, window.innerWidth - 190), top: menu.y }} onKeyDown={onKeyDown}>
      {menu.items.map(it => (
        <button key={it.label} type="button" role="menuitem" disabled={it.disabled} onClick={() => { onClose(); it.onSelect() }}>{it.label}</button>
      ))}
    </div>
  </>, document.body)
}
