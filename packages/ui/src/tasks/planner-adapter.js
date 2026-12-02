// planner-adapter.js — the Planner's "My tasks" editors work on rows ({ id, task, status, … }); tasks live in the
// tasks store. These turn a task into a row and an edited row list back into store calls, so the inline, quick-add
// and drawer editors keep working unchanged.

// Row key ↔ task field. A locked row's hint and reminder date are the task's hint and lockReminder.
const FIELDS = [['task', 'title'], ['category', 'category'], ['due', 'due'], ['priority', 'priority'], ['status', 'status'], ['_notesList', 'notes'], ['_confidential', 'confidential'], ['_hint', 'hint'], ['_reminderDate', 'lockReminder']]

/** A task as a My tasks row. `_week` is the task's week, read-only to the editors. */
export function taskToRow(t) {
  return {
    id: t.id, task: t.title || '', category: t.category || '', due: t.due || '', priority: t.priority || '', status: t.status || '',
    _notesList: Array.isArray(t.notes) ? t.notes : [], _confidential: !!t.confidential, _hint: t.hint || '', _reminderDate: t.lockReminder || '',
    _week: t.week ?? null, _order: t.order ?? 0,
  }
}

/** The task fields a row gives (no id or week). */
export function rowToTaskPatch(row) {
  return {
    title: row.task ?? '', category: row.category ?? '', due: row.due ?? '', priority: row.priority ?? '', status: row.status || 'To Do',
    notes: Array.isArray(row._notesList) ? row._notesList : [], confidential: !!row._confidential,
    hint: row._hint || '', lockReminder: row._reminderDate || '',
  }
}

const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b)

/**
 * What an editor did to the rows: rows added, row fields changed (as row keys), rows removed, and rows dragged into a
 * new sequence (reordered: the rows' own orders handed out again in the new sequence, only those that change).
 */
export function diffTaskRows(prevRows, nextRows) {
  const prev = new Map((prevRows || []).map(r => [r.id, r]))
  const next = new Map((nextRows || []).map(r => [r.id, r]))
  const added = [], changed = [], removed = []
  for (const [id, row] of next) {
    const was = prev.get(id)
    if (!was) { added.push(row); continue }
    const patch = {}
    for (const [k] of FIELDS) if (!same(was[k], row[k])) patch[k] = row[k]
    if (Object.keys(patch).length) changed.push({ id, patch })
  }
  for (const id of prev.keys()) if (!next.has(id)) removed.push(id)
  const before = [...prev.keys()].filter(id => next.has(id))
  const after = [...next.keys()].filter(id => prev.has(id))
  const reordered = []
  if (before.join('\u0000') !== after.join('\u0000')) {
    let values = before.map(id => prev.get(id)._order ?? 0).sort((a, b) => a - b)
    if (new Set(values).size < values.length) values = values.map((_, i) => values[0] + i) // equal orders could not move
    after.forEach((id, i) => { if ((prev.get(id)._order ?? 0) !== values[i]) reordered.push({ id, order: values[i] }) })
  }
  return { added, changed, removed, reordered }
}

const toTaskKeys = (rowPatch) => Object.fromEntries(Object.entries(rowPatch).map(([k, v]) => {
  const f = FIELDS.find(([rk]) => rk === k)
  return [f ? f[1] : k, k === '_confidential' ? !!v : (k === '_hint' || k === '_reminderDate') ? (v || '') : v]
}))

/** Makes the store match an editor's change; rows added in a week's table get that week. */
export function applyRowDiff(store, { added, changed, removed, reordered = [] }, week) {
  for (const row of added) store.add({ ...rowToTaskPatch(row), id: row.id, week })
  for (const { id, patch } of changed) {
    const { status, ...rest } = toTaskKeys(patch)
    if (Object.keys(rest).length) store.update(id, status !== undefined ? { ...rest, status } : rest)
    else if (status !== undefined) store.setStatus(id, status)
  }
  for (const id of removed) store.remove(id)
  for (const { id, order } of reordered) store.update(id, { order })
}
