// tasks/model.js — a task on its own (not a Planner row): its shape, its week, and what Done does to a repeating one.
// Pure: every function takes the time it needs. Dates are 'YYYY-MM-DD' (local); weeks 'YYYY-Www', zero-padded, the
// text the Planner's week storage uses, so string order is time order.
import { getIsoYearWeek, plFmtYmd, plParseYmd } from '../planner/index.js'

/** The 'YYYY-Www' of the ISO week a date falls in. */
export function weekKey(date) {
  const { year, week } = getIsoYearWeek(date)
  return `${year}-W${String(week).padStart(2, '0')}`
}

/** The local Monday (midnight) of a 'YYYY-Www' week. */
export function weekKeyMonday(key) {
  const [y, w] = String(key).split('-W').map(Number)
  // 4 January is always in ISO week 1.
  const jan4 = new Date(y, 0, 4)
  const monday = new Date(y, 0, 4 - ((jan4.getDay() + 6) % 7))
  monday.setDate(monday.getDate() + (w - 1) * 7)
  return monday
}

const randomPart = () => Math.random().toString(36).slice(2, 6).padEnd(4, '0')

/** A new task: `partial` over the defaults. */
export function newTask(partial = {}, { now, id } = {}) {
  const at = now.toISOString()
  return {
    id: id ?? partial.id ?? `t${now.getTime()}${randomPart()}`,
    title: '', status: 'To Do', priority: '', category: '', due: '', week: null,
    notes: [], steps: [], repeat: null, remind: null, confidential: false,
    createdAt: at, updatedAt: at, completedAt: null, order: now.getTime(),
    ...partial,
    ...(id ? { id } : {}),
  }
}

/** The task with `patch` applied: Done stamps `completedAt`, leaving Done clears it, no due date means no reminder. */
export function patchTask(task, patch, now) {
  const next = { ...task, ...patch, updatedAt: now.toISOString() }
  if (next.status === 'Done' && task.status !== 'Done') next.completedAt = now.toISOString()
  if (next.status !== 'Done') next.completedAt = null
  if (!next.due) next.remind = null
  return next
}

function addMonths(d, n) {
  const day = d.getDate()
  const target = new Date(d.getFullYear(), d.getMonth() + n, 1)
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
  target.setDate(Math.min(day, last))
  return target
}

/** The next due date of a repeating task: one interval after `due`, or after today when it has none. */
export function nextDue(due, repeat, today) {
  const from = plParseYmd(due) || new Date(today.getFullYear(), today.getMonth(), today.getDate())
  const every = Math.max(1, Number(repeat?.every) || 1)
  if (repeat?.unit === 'month') return plFmtYmd(addMonths(from, every))
  const d = new Date(from)
  d.setDate(d.getDate() + every * (repeat?.unit === 'week' ? 7 : 1))
  return plFmtYmd(d)
}

/** Marks a task Done; a repeating one also gives the next occurrence (steps unticked, week moved with its due date). */
export function completeTask(task, now) {
  const done = patchTask(task, { status: 'Done' }, now)
  if (!task.repeat) return { done, next: null }
  const due = nextDue(task.due, task.repeat, now)
  const next = newTask({
    title: task.title, priority: task.priority, category: task.category, notes: task.notes,
    repeat: task.repeat, remind: task.remind, confidential: task.confidential, due,
    week: task.week ? weekKey(plParseYmd(due)) : null,
    steps: (task.steps || []).map(s => ({ ...s, done: false })),
  }, { now })
  return { done, next }
}
