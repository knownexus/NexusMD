// file-tabs.js — the files open while reading a repository (Git Workspace's tab row, the Android viewer's chips).
// Pure: each function takes a state and gives the next one.
//   state = { tabs, current, clock }
//   tab   = { path, temporary, used, view, scrollTop, find, jump, gone }
// A temporary tab (opened by a single pick) is reused by the next temporary open; a kept one stays until closed.

export const emptyTabs = () => ({ tabs: [], current: null, clock: 0 })

const fresh = (path, used, view, temporary) => ({ path, temporary, used, view, scrollTop: 0, find: null, jump: null, gone: false })

/** Shows `path`: its tab if open, else the temporary tab reused, else a new tab right of the current one. */
export function openTab(state, path, { temporary = true, limit = Infinity, view = null } = {}) {
  const clock = state.clock + 1
  if (state.tabs.some(t => t.path === path)) {
    return { ...state, clock, current: path, tabs: state.tabs.map(t => (t.path === path ? { ...t, used: clock } : t)) }
  }
  const temp = temporary ? state.tabs.findIndex(t => t.temporary) : -1
  let tabs
  if (temp >= 0) {
    tabs = state.tabs.map((t, i) => (i === temp ? fresh(path, clock, view, true) : t))
  } else {
    const at = state.tabs.findIndex(t => t.path === state.current)
    tabs = [...state.tabs]
    tabs.splice(at + 1, 0, fresh(path, clock, view, temporary))
  }
  // Over the limit: the least recently used kept tab that is not the one just shown.
  while (tabs.length > limit) {
    const kept = tabs.filter(t => !t.temporary && t.path !== path)
    if (!kept.length) break
    const oldest = kept.reduce((a, b) => (b.used < a.used ? b : a))
    tabs = tabs.filter(t => t !== oldest)
  }
  return { tabs, current: path, clock }
}

export const keepTab = (state, path) => ({ ...state, tabs: state.tabs.map(t => (t.path === path ? { ...t, temporary: false } : t)) })

export function switchTab(state, path) {
  if (!state.tabs.some(t => t.path === path)) return state
  const clock = state.clock + 1
  return { ...state, clock, current: path, tabs: state.tabs.map(t => (t.path === path ? { ...t, used: clock } : t)) }
}

/** The next (1) or previous (-1) tab, wrapping. */
export function stepTab(state, dir) {
  if (!state.tabs.length) return state
  const at = state.tabs.findIndex(t => t.path === state.current)
  const next = state.tabs[(at + dir + state.tabs.length) % state.tabs.length]
  return switchTab(state, next.path)
}

/** Closes `path`; when it was current, its right neighbour shows, else its left, else nothing. */
export function closeTab(state, path) {
  const at = state.tabs.findIndex(t => t.path === path)
  if (at < 0) return state
  const tabs = state.tabs.filter(t => t.path !== path)
  if (state.current !== path) return { ...state, tabs }
  const next = tabs[at] ?? tabs[at - 1] ?? null
  return next ? switchTab({ ...state, tabs, current: null }, next.path) : { ...state, tabs, current: null }
}

export const patchTab = (state, path, patch) => ({ ...state, tabs: state.tabs.map(t => (t.path === path ? { ...t, ...patch } : t)) })

/** Marks the tabs whose file is not in `present` (a Set of paths) as gone, and the others as not. */
export function markGone(state, present) {
  let changed = false
  const tabs = state.tabs.map(t => {
    const gone = !present.has(t.path)
    if (gone === t.gone) return t
    changed = true
    return { ...t, gone }
  })
  return changed ? { ...state, tabs } : state
}

const nameOf = p => p.slice(p.lastIndexOf('/') + 1)
const folderOf = p => (p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '')

/** Each tab's label: its file name, with its folder when another open tab has the same name. */
export function tabLabels(tabs) {
  const count = new Map()
  for (const t of tabs) count.set(nameOf(t.path), (count.get(nameOf(t.path)) ?? 0) + 1)
  return new Map(tabs.map(t => {
    const name = nameOf(t.path)
    return [t.path, count.get(name) > 1 && folderOf(t.path) ? `${name} — ${folderOf(t.path)}` : name]
  }))
}
