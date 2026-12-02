// tasks/reminders.js — which task reminders to schedule: open, not confidential (a notification shows on a locked
// screen), with a due date and a reminder time, falling in the next `days` days.
import { isOpen } from './views.js'
import { plParseYmd } from '../planner/index.js'

const DAY = 86400000

/** A stable positive 31-bit id for a reminder key (Android notification ids are ints). FNV-1a. */
export function reminderId(key) {
  let h = 0x811c9dc5
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 0x01000193) }
  return (h >>> 1) || 1
}

/**
 * Reminders between now and `days` ahead, soonest first: { key, nid, taskId, at, title, body }. `includePast` also
 * keeps those of the last day that are already due (for a checker that runs only while the app is open).
 */
export function dueReminders(tasks, { now, days = 14, includePast = false }) {
  const from = includePast ? now.getTime() - DAY : now.getTime()
  const to = now.getTime() + days * DAY
  const out = []
  for (const t of tasks) {
    if (!t || !isOpen(t) || t.confidential || !t.due || !t.remind?.at) continue
    const d = plParseYmd(t.due)
    const [h, m] = String(t.remind.at).split(':').map(Number)
    if (!d || Number.isNaN(h)) continue
    const at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m || 0)
    if (at.getTime() < from || at.getTime() > to) continue
    const key = `${t.id}|${t.due}`
    out.push({ key, nid: reminderId(key), taskId: t.id, at, title: t.title || 'Task', body: `Due ${t.due}${t.week ? ` · W${t.week.slice(-2).replace(/^0/, '')}` : ''}` })
  }
  return out.sort((a, b) => a.at - b.at)
}
