import { describe, it, expect, vi } from 'vitest'
import { taskToRow, rowToTaskPatch, diffTaskRows, applyRowDiff } from './planner-adapter.js'

const task = { id: 'a', title: 'Fix', category: 'Technical', due: '2026-12-04', priority: '2 - High', status: 'In Progress', notes: [{ id: 'n', body: 'x' }], confidential: true, hint: 'the usual', lockReminder: '2026-12-10', week: '2026-W49', steps: [], order: 1 }

describe('taskToRow / rowToTaskPatch', () => {
  it('maps a task to a My tasks row', () => {
    expect(taskToRow(task)).toEqual({ id: 'a', task: 'Fix', category: 'Technical', due: '2026-12-04', priority: '2 - High', status: 'In Progress', _notesList: task.notes, _confidential: true, _hint: 'the usual', _reminderDate: '2026-12-10', _week: '2026-W49', _order: 1 })
  })
  it('round-trips every mapped field', () => {
    expect(rowToTaskPatch(taskToRow(task))).toEqual({ title: 'Fix', category: 'Technical', due: '2026-12-04', priority: '2 - High', status: 'In Progress', notes: task.notes, confidential: true, hint: 'the usual', lockReminder: '2026-12-10' })
  })
  it('a row without notes or lock gives empty notes and no lock', () => {
    expect(rowToTaskPatch({ id: 'r', task: 'X', status: 'To Do' })).toMatchObject({ notes: [], confidential: false })
  })
})

describe('diffTaskRows', () => {
  const rows = [taskToRow(task), taskToRow({ ...task, id: 'b', title: 'B' }), taskToRow({ ...task, id: 'c', title: 'C' })]
  it('reports added, changed and removed rows', () => {
    const next = [{ ...rows[0], status: 'Blocked' }, rows[1], { id: 'new', task: 'New', status: 'To Do' }]
    expect(diffTaskRows(rows, next)).toEqual({ added: [next[2]], changed: [{ id: 'a', patch: { status: 'Blocked' } }], removed: ['c'], reordered: [] })
  })
  it('nothing changed', () => expect(diffTaskRows(rows, rows.map(r => ({ ...r })))).toEqual({ added: [], changed: [], removed: [], reordered: [] }))
})

it('applyRowDiff calls the store with the week', () => {
  const store = { add: vi.fn(), update: vi.fn(), setStatus: vi.fn(), remove: vi.fn() }
  applyRowDiff(store, {
    added: [{ id: 'r1', task: 'New', status: 'To Do', priority: '3 - Medium' }],
    changed: [{ id: 'a', patch: { status: 'Done' } }, { id: 'b', patch: { task: 'Renamed' } }, { id: 'c', patch: { status: 'Blocked', due: '2026-12-05' } }],
    removed: ['d'],
  }, '2026-W49')
  expect(store.add).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1', title: 'New', priority: '3 - Medium', week: '2026-W49' }))
  expect(store.setStatus).toHaveBeenCalledWith('a', 'Done')
  expect(store.update).toHaveBeenCalledWith('b', { title: 'Renamed' })
  expect(store.update).toHaveBeenCalledWith('c', { status: 'Blocked', due: '2026-12-05' })
  expect(store.remove).toHaveBeenCalledWith('d')
})

it('edits to a locked row\'s hint and reminder date reach the task', () => {
  const store = { add: vi.fn(), update: vi.fn(), setStatus: vi.fn(), remove: vi.fn() }
  const prev = [taskToRow(task)]
  const next = [{ ...prev[0], _hint: 'new hint', _reminderDate: '2026-12-20' }]
  applyRowDiff(store, diffTaskRows(prev, next), '2026-W49')
  expect(store.update).toHaveBeenCalledWith('a', { hint: 'new hint', lockReminder: '2026-12-20' })
})

describe('dragging rows in My tasks', () => {
  const R = (id, order) => ({ ...taskToRow({ ...task, id, title: id, order }) })
  it('becomes new orders, the rows\' own orders handed out in the new sequence', () => {
    const prev = [R('a', 10), R('b', 20), R('c', 30)]
    expect(diffTaskRows(prev, [prev[2], prev[0], prev[1]]).reordered).toEqual([{ id: 'c', order: 10 }, { id: 'a', order: 20 }, { id: 'b', order: 30 }])
  })
  it('rows with the same order still move', () => {
    const prev = [R('a', 0), R('b', 0)]
    expect(diffTaskRows(prev, [prev[1], prev[0]]).reordered).toEqual([{ id: 'a', order: 1 }])
  })
  it('applyRowDiff gives the store the new orders', () => {
    const store = { add: vi.fn(), update: vi.fn(), setStatus: vi.fn(), remove: vi.fn() }
    applyRowDiff(store, { added: [], changed: [], removed: [], reordered: [{ id: 'c', order: 10 }] }, '2026-W49')
    expect(store.update).toHaveBeenCalledWith('c', { order: 10 })
  })
})
