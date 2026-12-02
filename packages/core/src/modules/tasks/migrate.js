// tasks/migrate.js — moves the Planner's "My tasks" rows (one array per saved week) into tasks, once.
// Carry-over used to copy an unfinished row into the next week under a new id, so the same task can sit in several
// weeks. A row continues a chain when the previous week that has saved data holds an open row of the same title;
// the chain becomes one task with the earliest week and the latest copy's values.
//
// Everything here is derived from the week data alone — no clock, no randomness — so two devices that move the
// same synced weeks make identical tasks, which the row-by-row sync merge then sees as one.
import { PL_OPEN, plFmtYmd } from '../planner/index.js'
import { weekKeyMonday } from './model.js'

/** Title as compared for merging: lower case, trimmed, inner spaces collapsed. */
export const normalizeTitle = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase()

const stamp = (week) => `${plFmtYmd(weekKeyMonday(week))}T00:00:00.000Z`
// Order from the week itself (its Monday as UTC ms, then the row's place), the same on every device.
const orderFor = (week, ri) => { const m = weekKeyMonday(week); return Date.UTC(m.getFullYear(), m.getMonth(), m.getDate()) + ri }
const taskIdFor = (week, rowId) => `m-${week}-${rowId}`
const usable = (row) => row && typeof row === 'object' && row.id != null && normalizeTitle(row.task)

function rowNotes(row, at) {
  if (Array.isArray(row._notesList)) return row._notesList
  if (String(row._notes || '').trim()) return [{ id: 'mig0', title: 'Notes', body: row._notes, createdAt: at, updatedAt: at }]
  return []
}

// The values a row gives its task (the latest copy's win when copies merge).
function rowValues(row, week) {
  return {
    status: row.status || 'To Do', priority: row.priority || '', due: row.due || '', category: row.category || '',
    notes: rowNotes(row, stamp(week)), confidential: !!row._confidential, hint: row._hint || '', lockReminder: row._reminderDate || '',
    completedAt: row.status === 'Done' ? stamp(week) : null,
  }
}

function taskFromRow(row, week, order) {
  const at = stamp(week)
  return {
    id: taskIdFor(week, row.id), title: String(row.task).trim(), week,
    steps: [], repeat: null, remind: null, createdAt: at, updatedAt: at, order,
    ...rowValues(row, week),
  }
}

/**
 * Tasks from saved weeks (`[{ week: 'YYYY-Www', data }]`, any order).
 * @returns {{ tasks: object[], log: {week,rowId,row,taskId}[], merges: {taskId,weeks:string[]}[] }}
 */
export function migrateWeeks(weeks) {
  const sorted = [...weeks].filter(w => w && w.week).sort((a, b) => a.week.localeCompare(b.week))
  const tasks = new Map(), log = [], weeksOf = new Map()
  let heads = new Map() // normalized title → task id, for open rows of the previous week with data
  sorted.forEach(({ week, data }) => {
    const next = new Map()
    const rows = Array.isArray(data?.tasks) ? data.tasks : []
    rows.forEach((row, ri) => {
      if (!usable(row)) return
      const key = normalizeTitle(row.task)
      const headId = heads.get(key)
      let id
      if (headId && !next.has(key)) {
        id = headId
        tasks.set(id, { ...tasks.get(id), ...rowValues(row, week) })
        weeksOf.get(id).push(week)
      } else {
        const t = taskFromRow(row, week, orderFor(week, ri))
        id = t.id
        tasks.set(id, t)
        weeksOf.set(id, [week])
      }
      log.push({ week, rowId: String(row.id), row, taskId: id })
      if (PL_OPEN(row.status || '')) next.set(key, id)
    })
    heads = next
  })
  const merges = [...weeksOf].filter(([, ws]) => ws.length > 1).map(([taskId, ws]) => ({ taskId, weeks: ws }))
  return { tasks: [...tasks.values()], log, merges }
}

/** The tasks with one merged task replaced by the separate tasks its source rows would have made alone. */
export function splitMerge(tasks, log, taskId) {
  const sources = log.filter(e => e.taskId === taskId)
  if (sources.length < 2) return tasks
  const current = tasks.find(t => t.id === taskId)
  const order = current?.order ?? 0
  // The part that keeps the id keeps what the task holds now (edits since the move); the others come from their rows.
  const parts = sources.map((e, i) => {
    const part = taskFromRow(e.row, e.week, order + i / 100)
    return part.id === taskId && current ? current : part
  })
  return tasks.flatMap(t => (t.id === taskId ? parts : [t]))
}

/**
 * Takes in task rows found in a week's data that the move has not seen (a DOCX import, a restored backup).
 * A row whose task is already here (moved on another device and synced) is only logged. A copy of an open task of an
 * earlier week (same title) is logged against it and changes nothing: the task may have been edited since. Anything
 * else becomes a task of `week`.
 */
export function importLateRows(tasks, log, week, rows) {
  const seen = new Set(log.filter(e => e.week === week).map(e => e.rowId))
  let out = tasks, added = 0
  const nextLog = [...log]
  ;(Array.isArray(rows) ? rows : []).forEach((row, ri) => {
    if (!usable(row) || seen.has(String(row.id))) return
    const own = taskIdFor(week, row.id)
    seen.add(String(row.id))
    if (out.some(t => t.id === own)) { nextLog.push({ week, rowId: String(row.id), row, taskId: own }); return }
    const key = normalizeTitle(row.task)
    const head = out.find(t => !t.deleted && t.week && t.week < week && PL_OPEN(t.status || '') && normalizeTitle(t.title) === key)
    let taskId
    if (head) taskId = head.id
    else {
      const t = taskFromRow(row, week, orderFor(week, ri))
      taskId = t.id
      out = [...out, t]
    }
    nextLog.push({ week, rowId: String(row.id), row, taskId })
    added++
  })
  return { tasks: out, log: nextLog, added }
}
