// tasks/widget-actions.js — what the Android widget queued while the app was closed (its quick sheet's status
// changes, quick adds and ticks), applied to the tasks in order. A bad or stale action is dropped with a reason;
// it never stops the rest.
import { PL_STATUSES } from '../planner/index.js'
import { newTask, patchTask, completeTask } from './model.js'

const STATUSES = new Set(PL_STATUSES.filter(Boolean))

/** @returns {{ tasks: object[], applied: number, dropped: { action, reason }[] }} */
export function applyWidgetActions(tasks, actions, { now }) {
  let out = [...tasks]
  let applied = 0
  const dropped = []
  const drop = (action, reason) => dropped.push({ action, reason })
  for (const a of Array.isArray(actions) ? actions : []) {
    if (a?.op === 'add') {
      const title = String(a.title || '').trim()
      if (!title) { drop(a, 'no title'); continue }
      if (out.some(t => t.id === a.tempId)) { applied++; continue } // already taken in
      out.push(newTask({ title, week: a.week || null, due: a.due || '', priority: a.priority || '' }, { now, id: a.tempId ? String(a.tempId) : undefined }))
      applied++
    } else if (a?.op === 'status') {
      if (!STATUSES.has(a.status)) { drop(a, 'unknown status'); continue }
      const at = out.findIndex(t => t.id === String(a.id))
      if (at < 0) { drop(a, 'no such task'); continue }
      const t = out[at]
      if (a.status === 'Done' && t.status !== 'Done') {
        const { done, next } = completeTask(t, now)
        out = [...out.slice(0, at), done, ...(next ? [next] : []), ...out.slice(at + 1)]
      } else {
        out = out.map((x, i) => (i === at ? patchTask(x, { status: a.status }, now) : x))
      }
      applied++
    } else {
      drop(a, 'unknown action')
    }
  }
  return { tasks: out, applied, dropped }
}
