// planner-adapter.js — the Planner's "My tasks" editors work on rows ({ id, task, status, … }); tasks live in the
// tasks store. These turn a task into a row and an edited row list back into store calls, so the inline, quick-add
// and drawer editors keep working unchanged.

const FIELDS = [['task', 'title'], ['category', 'category'], ['due', 'due'], ['priority', 'priority'], ['status', 'status'], ['_notesList', 'notes'], ['_confidential', 'confidential']]

/** A task as a My tasks row. `_week` is the task's week, read-only to the editors. */
export function taskToRow(t) {
  return {
    id: t.id, task: t.title || '', category: t.category || '', due: t.due || '', priority: t.priority || '', status: t.status || '',
    _notesList: Array.isArray(t.notes) ? t.notes : [], _confidential: !!t.confidential, _week: t.week ?? null,
  }
}

/** The task fields a row gives (no id or week). */
export function rowToTaskPatch(row) {
  return {
    title: row.task ?? '', category: row.category ?? '', due: row.due ?? '', priority: row.priority ?? '', status: row.status || 'To Do',
    notes: Array.isArray(row._notesList) ? row._notesList : [], confidential: !!row._confidential,
  }
}

const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b)

/** What an editor did to the rows: rows added, row fields changed (as row keys), rows removed. */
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
  return { added, changed, removed }
}

const toTaskKeys = (rowPatch) => Object.fromEntries(Object.entries(rowPatch).map(([k, v]) => {
  const f = FIELDS.find(([rk]) => rk === k)
  return [f ? f[1] : k, k === '_confidential' ? !!v : v]
}))

/** Makes the store match an editor's change; rows added in a week's table get that week. */
export function applyRowDiff(store, { added, changed, removed }, week) {
  for (const row of added) store.add({ ...rowToTaskPatch(row), id: row.id, week })
  for (const { id, patch } of changed) {
    const { status, ...rest } = toTaskKeys(patch)
    if (Object.keys(rest).length) store.update(id, status !== undefined ? { ...rest, status } : rest)
    else if (status !== undefined) store.setStatus(id, status)
  }
  for (const id of removed) store.remove(id)
}
