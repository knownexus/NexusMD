// The open screens as tabs, without React: { open, current, shown }.
//   open     the tabs, in the strip's order
//   current  the screen in use
//   shown    the screens to keep mounted, in the order they were first shown. Never reordered: moving a mounted screen in the
//            page would lose its scroll position.
// Every function returns a new state, or the same object when nothing changes.

const show = (s, id) => (s.current === id && s.shown.includes(id) ? s : { ...s, current: id, shown: s.shown.includes(id) ? s.shown : [...s.shown, id] })

/** Opens a screen's tab at the end, or switches to it when it is already open. */
export function openTab(s, id) {
  return show(s.open.includes(id) ? s : { ...s, open: [...s.open, id] }, id)
}

/** Closes several tabs at once (an app switched off). The current one gives way to the next tab still open, else the one before. */
export function dropTabs(s, ids, fallback) {
  const gone = new Set(ids)
  if (!s.open.some(id => gone.has(id))) return s
  const open = s.open.filter(id => !gone.has(id))
  const next = { ...s, open, shown: s.shown.filter(id => !gone.has(id)) }
  if (!gone.has(s.current)) return next
  const at = s.open.indexOf(s.current)
  const neighbour = s.open.slice(at + 1).find(id => !gone.has(id)) ?? s.open.slice(0, at).reverse().find(id => !gone.has(id))
  return openTab(next, neighbour ?? fallback)
}

/** Closes one tab; closing the last opens `fallback`. */
export const closeTab = (s, id, fallback) => dropTabs(s, [id], fallback)

/** Moves a tab to a place in the strip. */
export function moveTab(s, id, toIndex) {
  const from = s.open.indexOf(id)
  if (from < 0) return s
  const open = s.open.filter(x => x !== id)
  const to = Math.max(0, Math.min(open.length, toIndex))
  if (to === from) return s
  open.splice(to, 0, id)
  return { ...s, open }
}

/** The tab `by` places along, wrapping at the ends. */
export function stepTab(s, by) {
  const n = s.open.length
  return show(s, s.open[(((s.open.indexOf(s.current) + by) % n) + n) % n])
}

/**
 * The tabs to start with. `saved` is whatever storage held (it may be damaged or name apps that are gone), `launch` the screen
 * the app was started to show, `first` the screen to open when nothing usable was saved.
 */
export function restoreTabs(saved, { launch = null, first, known }) {
  const list = Array.isArray(saved?.open) ? saved.open : []
  const open = [...new Set(list)].filter(id => typeof id === 'string' && known(id))
  const current = launch || (open.includes(saved?.current) ? saved.current : open[0]) || first
  return openTab({ open, current, shown: [] }, current)
}

export const savedTabs = s => ({ open: s.open, current: s.current })
