// The open screens as tabs, without React: { open, current, shown, panes, ratio, recent }.
//   open     the tabs, in the strip's order
//   current  the screen in use
//   shown    the screens to keep mounted, in the order they were first shown. Never reordered: moving a mounted screen in the
//            page would lose its scroll position.
//   panes    null, or the two screens side by side [left, right]; the one in use is always one of them
//   ratio    the left pane's share of the width
//   recent   the screens used, latest first (not saved)
// Every function returns a new state, or the same object when nothing changes.

/** The narrowest a pane gets, and the width of the divider between two, in px. */
export const PANE_MIN = 400
export const DIVIDER = 6
const HALF = 0.5
const inRange = ratio => Math.max(0.1, Math.min(0.9, ratio))

// Puts a screen in use: in its own pane when it is already on show, else in place of the one in use.
function show(s, id) {
  if (s.current === id && s.shown.includes(id)) return s
  return {
    ...s, current: id,
    shown: s.shown.includes(id) ? s.shown : [...s.shown, id],
    panes: s.panes && !s.panes.includes(id) ? s.panes.map(p => (p === s.current ? id : p)) : s.panes,
    recent: [id, ...(s.recent ?? [s.current]).filter(x => x !== id)],
  }
}

/** Opens a screen's tab at the end, or switches to it when it is already open. */
export function openTab(s, id) {
  return show(s.open.includes(id) ? s : { ...s, open: [...s.open, id] }, id)
}

/** Closes several tabs at once (an app switched off). The current one gives way to the next tab still open, else the one before. */
export function dropTabs(s, ids, fallback) {
  const gone = new Set(ids)
  if (!s.open.some(id => gone.has(id))) return s
  const open = s.open.filter(id => !gone.has(id))
  const next = { ...s, open, shown: s.shown.filter(id => !gone.has(id)), recent: (s.recent ?? []).filter(id => !gone.has(id)) }
  if (s.panes?.some(id => gone.has(id))) {
    next.panes = null
    const left = s.panes.find(id => !gone.has(id))
    if (left) return show(next, left)
  }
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
  const current = (open.includes(saved?.current) ? saved.current : open[0]) || launch || first
  const ratio = Number.isFinite(saved?.ratio) ? inRange(saved.ratio) : HALF
  const p = saved?.panes
  const panes = Array.isArray(p) && p.length === 2 && p[0] !== p[1] && p.every(id => open.includes(id)) && p.includes(current) ? [...p] : null
  const s = openTab({ open, current, shown: [], panes, ratio, recent: [] }, launch || current)
  return { ...s, shown: s.panes ?? [s.current], recent: [s.current] }
}

export const savedTabs = s => ({ open: s.open, current: s.current, panes: s.panes, ratio: s.ratio })

// The tab used last before the current one, else the next in the strip.
function otherTab(s) {
  const last = (s.recent ?? []).find(id => id !== s.current && s.open.includes(id))
  return last ?? s.open[(s.open.indexOf(s.current) + 1) % s.open.length]
}

const withPanes = (s, panes, current) => show({ ...s, panes, shown: [...s.shown, ...panes.filter(id => !s.shown.includes(id))] }, current)

/** Puts an open tab in the right pane and in use; a screen that was in the left one changes places with it. */
export function openBeside(s, id) {
  if (!s.open.includes(id)) return s
  if (s.panes) return withPanes(s, s.panes[0] === id ? [s.panes[1], id] : [s.panes[0], id], id)
  const left = s.current === id ? otherTab(s) : s.current
  return left === id ? s : withPanes(s, [left, id], id)
}

/** Opens the split on the tab used last, or closes it. The screen in use stays in use. */
export function toggleSplit(s) {
  if (s.panes) return { ...s, panes: null }
  const other = otherTab(s)
  return other === s.current ? s : withPanes(s, [s.current, other], s.current)
}

/** Closes one pane; its tab stays. */
export function closePane(s, id) {
  if (!s.panes?.includes(id)) return s
  return show({ ...s, panes: null }, s.panes.find(x => x !== id))
}

export function setRatio(s, ratio) {
  if (!Number.isFinite(ratio) || inRange(ratio) === s.ratio) return s
  return { ...s, ratio: inRange(ratio) }
}

/** The screens to display in a window with `width` px for them (0: not measured yet): both panes, or only the one in use. */
export const visiblePanes = (s, width) => (s.panes && (!width || width >= 2 * PANE_MIN + DIVIDER) ? s.panes : [s.current])

/** The left pane's width in px. */
export function leftWidth(ratio, width) {
  const room = width - DIVIDER
  return Math.round(Math.max(PANE_MIN, Math.min(room - PANE_MIN, room * ratio)))
}
