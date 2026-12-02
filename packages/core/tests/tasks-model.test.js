import { describe, it, expect } from 'vitest'
import { weekKey, weekKeyMonday, newTask, patchTask, nextDue, completeTask } from '../src/modules/tasks/index.js'

describe('weekKey', () => {
  it('pads the week', () => expect(weekKey(new Date(2026, 1, 25))).toBe('2026-W09'))
  it('uses the ISO year', () => expect(weekKey(new Date(2021, 0, 1))).toBe('2020-W53'))
  it('round-trips through weekKeyMonday', () => expect(weekKey(weekKeyMonday('2026-W49'))).toBe('2026-W49'))
  it('weekKeyMonday is the local Monday', () => {
    const d = weekKeyMonday('2026-W49')
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getDay()]).toEqual([2026, 10, 30, 1])
  })
})

describe('newTask / patchTask', () => {
  const now = new Date('2026-12-02T10:00:00Z')
  it('fills defaults', () => expect(newTask({ title: 'x' }, { now, id: 'a' })).toMatchObject({
    id: 'a', title: 'x', status: 'To Do', priority: '', category: '', due: '', week: null, steps: [], notes: [],
    repeat: null, remind: null, confidential: false, completedAt: null, createdAt: now.toISOString(), updatedAt: now.toISOString(), order: now.getTime(),
  }))
  it('makes an id when none is given', () => expect(newTask({}, { now }).id).toMatch(/^t\d+[0-9a-z]{4}$/))
  it('stamps completedAt on Done and clears it after', () => {
    const d = patchTask(newTask({}, { now, id: 'a' }), { status: 'Done' }, now)
    expect(d.completedAt).toBe(now.toISOString())
    expect(patchTask(d, { status: 'To Do' }, now).completedAt).toBeNull()
  })
  it('sets updatedAt', () => {
    const later = new Date('2026-12-03T10:00:00Z')
    expect(patchTask(newTask({}, { now, id: 'a' }), { title: 'y' }, later)).toMatchObject({ title: 'y', updatedAt: later.toISOString() })
  })
  it('drops the reminder when the due date goes', () => expect(patchTask(newTask({ due: '2026-12-04', remind: { at: '09:00' } }, { now, id: 'a' }), { due: '' }, now).remind).toBeNull())
})

describe('nextDue', () => {
  const today = new Date(2026, 11, 2)
  it('every 2 weeks', () => expect(nextDue('2026-12-04', { every: 2, unit: 'week' }, today)).toBe('2026-12-18'))
  it('every 3 days', () => expect(nextDue('2026-12-30', { every: 3, unit: 'day' }, today)).toBe('2027-01-02'))
  it('monthly from the 31st lands on the last day', () => expect(nextDue('2027-01-31', { every: 1, unit: 'month' }, today)).toBe('2027-02-28'))
  it('leap year', () => expect(nextDue('2028-01-31', { every: 1, unit: 'month' }, today)).toBe('2028-02-29'))
  it('no due date counts from today', () => expect(nextDue('', { every: 1, unit: 'day' }, today)).toBe('2026-12-03'))
})

describe('completeTask', () => {
  const now = new Date(2026, 11, 2, 12)
  it('plain task has no next', () => {
    const { done, next } = completeTask(newTask({}, { now, id: 'a' }), now)
    expect(done.status).toBe('Done')
    expect(next).toBeNull()
  })
  it('repeating task with a week: next gets the week of its new due, steps unticked', () => {
    const t = newTask({ title: 'R', due: '2026-12-04', week: '2026-W49', repeat: { every: 1, unit: 'week' }, steps: [{ id: 's', text: 'a', done: true }], remind: { at: '09:00' } }, { now, id: 'a' })
    const { done, next } = completeTask(t, now)
    expect(done.status).toBe('Done')
    expect(next).toMatchObject({ title: 'R', due: '2026-12-11', week: '2026-W50', status: 'To Do', remind: { at: '09:00' }, repeat: { every: 1, unit: 'week' }, steps: [{ id: 's', text: 'a', done: false }], completedAt: null })
    expect(next.id).not.toBe('a')
  })
  it('repeating Inbox task stays in the Inbox', () => expect(completeTask(newTask({ repeat: { every: 1, unit: 'day' } }, { now, id: 'a' }), now).next.week).toBeNull())
})
