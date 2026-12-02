// tasks/views.js — which tasks a list shows and in what order: the smart views, a Planner week, the weeks in the
// Tasks page's rail, and search. Pure; `today` is a local Date.
import { PL_OPEN, plFmtYmd } from '../planner/index.js'

export const SMART_VIEWS = ['today', 'overdue', 'upcoming', 'inbox', 'done']

export const isOpen = (t) => PL_OPEN(t?.status || '')

const ymd = (d) => plFmtYmd(d)
const plusDays = (d, n) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x }

/** The tasks a smart view lists (unsorted, except Done: newest first). */
export function smartView(tasks, view, today) {
  const t0 = ymd(today), t7 = ymd(plusDays(today, 7))
  const open = tasks.filter(isOpen)
  switch (view) {
    case 'today': return open.filter(t => t.due === t0)
    case 'overdue': return open.filter(t => t.due && t.due < t0)
    case 'upcoming': return open.filter(t => t.due && t.due >= t0 && t.due <= t7)
    case 'inbox': return open.filter(t => !t.week)
    case 'done': return tasks.filter(t => t.status === 'Done').sort((a, b) => String(b.completedAt || '').localeCompare(String(a.completedAt || '')))
    default: return []
  }
}

/** The tasks that belong to a week. */
export const inWeek = (tasks, week) => tasks.filter(t => t.week === week)

/** Open tasks of weeks before `week` (week keys sort as text). */
export const earlierOpen = (tasks, week) => tasks.filter(t => isOpen(t) && t.week && t.week < week)

/** Open tasks of the current week and still open from earlier ones: the count on badges and Home. */
export const openTaskCount = (tasks, currentWeek) => inWeek(tasks, currentWeek).filter(isOpen).length + earlierOpen(tasks, currentWeek).length

const prioRank = (p) => { const n = parseInt(p, 10); return n >= 1 && n <= 4 ? n : 9 }

/** Overdue first, then by due date (none last), then priority (none last), then the order the user gave them. */
export function sortTasks(tasks, today) {
  const t0 = ymd(today)
  const overdue = (t) => (isOpen(t) && t.due && t.due < t0 ? 0 : 1)
  return [...tasks].sort((a, b) =>
    overdue(a) - overdue(b)
    || (a.due || '9999').localeCompare(b.due || '9999')
    || prioRank(a.priority) - prioRank(b.priority)
    || (a.order ?? 0) - (b.order ?? 0))
}

/** The weeks in the rail, newest first, with open and total counts. Weeks without tasks are left out, except the current one. */
export function weekList(tasks, currentWeek) {
  const by = new Map([[currentWeek, { week: currentWeek, open: 0, total: 0 }]])
  for (const t of tasks) {
    if (!t.week) continue
    const w = by.get(t.week) || { week: t.week, open: 0, total: 0 }
    w.total++
    if (isOpen(t)) w.open++
    by.set(t.week, w)
  }
  return [...by.values()].sort((a, b) => b.week.localeCompare(a.week))
}

/** Tasks whose title, note text or step text contains `query` (any case). */
export function searchTasks(tasks, query) {
  const q = String(query || '').trim().toLowerCase()
  if (!q) return []
  const has = (s) => String(s || '').toLowerCase().includes(q)
  return tasks.filter(t => has(t.title)
    || (t.notes || []).some(n => has(n.title) || has(n.body))
    || (t.steps || []).some(s => has(s.text)))
}

/**
 * The tasks of one list on the Tasks page: 'week:YYYY-Www' or 'inbox' (narrowed by `filter`: 'open' | 'done' |
 * 'all'), or a smart view ('today', 'overdue', 'upcoming', 'done'), which the filter does not change.
 */
export function listTasks(tasks, list, filter, today) {
  const by = (xs) => (filter === 'done' ? xs.filter(t => t.status === 'Done') : filter === 'all' ? xs : xs.filter(isOpen))
  if (typeof list === 'string' && list.startsWith('week:')) return by(inWeek(tasks, list.slice(5)))
  if (list === 'inbox') return by(tasks.filter(t => !t.week))
  if (SMART_VIEWS.includes(list)) return smartView(tasks, list, today)
  return []
}
