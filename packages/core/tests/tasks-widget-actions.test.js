import { describe, it, expect } from 'vitest'
import { applyWidgetActions } from '../src/modules/tasks/index.js'

const now = new Date(2026, 11, 2, 12)
const T = (o) => ({ id: 'a', title: 'Task', status: 'To Do', due: '', week: '2026-W49', priority: '', steps: [], notes: [], repeat: null, remind: null, order: 0, ...o })

describe('applyWidgetActions', () => {
  it('adds a task and then sets its status, in order', () => {
    const { tasks, applied, dropped } = applyWidgetActions([], [
      { op: 'add', tempId: 'w1', title: 'Renew permit', week: '2026-W49', due: '2026-12-03', priority: '3 - Medium' },
      { op: 'status', id: 'w1', status: 'In Progress' },
    ], { now })
    expect(tasks).toEqual([expect.objectContaining({ id: 'w1', title: 'Renew permit', week: '2026-W49', due: '2026-12-03', priority: '3 - Medium', status: 'In Progress' })])
    expect(applied).toBe(2)
    expect(dropped).toEqual([])
  })
  it('an add with no week goes to the Inbox', () => {
    expect(applyWidgetActions([], [{ op: 'add', tempId: 'w1', title: 'X', week: '' }], { now }).tasks[0].week).toBeNull()
  })
  it('drops unknown ids and keeps going', () => {
    const { tasks, applied, dropped } = applyWidgetActions([T()], [
      { op: 'status', id: 'gone', status: 'Done' },
      { op: 'status', id: 'a', status: 'Blocked' },
    ], { now })
    expect(tasks[0].status).toBe('Blocked')
    expect(applied).toBe(1)
    expect(dropped).toEqual([{ action: { op: 'status', id: 'gone', status: 'Done' }, reason: 'no such task' }])
  })
  it('drops bad actions with a reason', () => {
    const { dropped } = applyWidgetActions([T()], [
      { op: 'fly' }, { op: 'add', tempId: 'w2', title: '  ' }, { op: 'status', id: 'a', status: 'Maybe' }, null,
    ], { now })
    expect(dropped.map(d => d.reason)).toEqual(['unknown action', 'no title', 'unknown status', 'unknown action'])
  })
  it('applying the same add twice adds it once', () => {
    const add = { op: 'add', tempId: 'w1', title: 'Once' }
    const first = applyWidgetActions([], [add], { now })
    expect(applyWidgetActions(first.tasks, [add], { now }).tasks).toHaveLength(1)
  })
  it('Done on a repeating task adds the next one', () => {
    const { tasks } = applyWidgetActions([T({ due: '2026-12-04', repeat: { every: 1, unit: 'week' } })], [{ op: 'status', id: 'a', status: 'Done' }], { now })
    expect(tasks.map(t => [t.status, t.due])).toEqual([['Done', '2026-12-04'], ['To Do', '2026-12-11']])
  })
})
