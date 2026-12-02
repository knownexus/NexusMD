import { describe, it, expect } from 'vitest'
import { migrateWeeks, splitMerge, importLateRows, normalizeTitle } from '../src/modules/tasks/index.js'

const wk = (week, rows) => ({ week, data: { tasks: rows } })
const r = (id, task, status = 'To Do', extra = {}) => ({ id, task, status, priority: '', due: '', category: '', ...extra })

it('normalizeTitle', () => expect(normalizeTitle('  Fix   LOGIN ')).toBe('fix login'))

describe('migrateWeeks', () => {
  it('chains carried copies into one task', () => {
    const { tasks, merges } = migrateWeeks([
      wk('2026-W47', [r('a', 'Fix  Login')]),
      wk('2026-W48', [r('co1', 'fix login', 'In Progress', { priority: '2 - High' })]),
      wk('2026-W49', [r('co2', 'Fix login', 'Blocked', { priority: '2 - High', due: '2026-12-04' })]),
    ])
    expect(tasks).toHaveLength(1)
    expect(tasks[0]).toMatchObject({ id: 'm-2026-W47-a', title: 'Fix  Login', week: '2026-W47', status: 'Blocked', priority: '2 - High', due: '2026-12-04', createdAt: '2026-11-16T00:00:00.000Z' })
    expect(merges).toEqual([{ taskId: 'm-2026-W47-a', weeks: ['2026-W47', '2026-W48', '2026-W49'] }])
  })
  it('a Done copy breaks the chain', () => {
    expect(migrateWeeks([wk('2026-W47', [r('a', 'X', 'Done')]), wk('2026-W48', [r('b', 'X')])]).tasks).toHaveLength(2)
  })
  it('only the previous week with data counts', () => {
    expect(migrateWeeks([wk('2026-W45', [r('a', 'X')]), wk('2026-W46', [r('z', 'Other')]), wk('2026-W47', [r('b', 'X')])]).tasks).toHaveLength(3)
  })
  it('a week with data but no task rows still breaks a chain', () => {
    expect(migrateWeeks([wk('2026-W45', [r('a', 'X')]), { week: '2026-W46', data: { notes: 'x' } }, wk('2026-W47', [r('b', 'X')])]).tasks).toHaveLength(2)
  })
  it('maps notes and confidentiality', () => {
    const [t] = migrateWeeks([wk('2026-W49', [r('a', 'X', 'To Do', { _notes: 'hello', _confidential: true })])]).tasks
    expect(t.notes).toHaveLength(1)
    expect(t.notes[0]).toMatchObject({ id: 'mig0', title: 'Notes', body: 'hello' })
    expect(t.confidential).toBe(true)
  })
  it('keeps a notes list as it is', () => {
    const list = [{ id: 'n1', title: 'A', body: 'b', createdAt: 'c', updatedAt: 'd' }]
    expect(migrateWeeks([wk('2026-W49', [r('a', 'X', 'To Do', { _notesList: list })])]).tasks[0].notes).toEqual(list)
  })
  it('a Done task gets completedAt from its latest week', () => {
    const [t] = migrateWeeks([wk('2026-W48', [r('a', 'X')]), wk('2026-W49', [r('b', 'X', 'Done')])]).tasks
    expect(t).toMatchObject({ status: 'Done', completedAt: '2026-11-30T00:00:00.000Z' })
  })
  it('skips rows with no title or id', () => {
    expect(migrateWeeks([wk('2026-W49', [r('a', '  '), { task: 'no id' }, null])]).tasks).toHaveLength(0)
  })
  it('logs every source row against its task', () => {
    const { log } = migrateWeeks([wk('2026-W48', [r('a', 'X')]), wk('2026-W49', [r('b', 'X')])])
    expect(log.map(e => [e.week, e.rowId, e.taskId])).toEqual([['2026-W48', 'a', 'm-2026-W48-a'], ['2026-W49', 'b', 'm-2026-W48-a']])
  })
  it('is deterministic', () => {
    const input = [wk('2026-W48', [r('a', 'X')]), wk('2026-W49', [r('b', 'X'), r('c', 'Y', 'Done')])]
    expect(migrateWeeks(input)).toEqual(migrateWeeks(structuredClone(input)))
  })
})

it('splitMerge rebuilds the separate tasks', () => {
  const m = migrateWeeks([wk('2026-W48', [r('a', 'X')]), wk('2026-W49', [r('b', 'X', 'Blocked')])])
  const other = { id: 'keep', title: 'Other' }
  const split = splitMerge([...m.tasks, other], m.log, 'm-2026-W48-a')
  expect(split.map(t => [t.id, t.week, t.status])).toEqual([['m-2026-W48-a', '2026-W48', 'Blocked'], ['m-2026-W49-b', '2026-W49', 'Blocked'], ['keep', undefined, undefined]])
})

describe('importLateRows', () => {
  it('adds rows the log has not seen, once', () => {
    const m = migrateWeeks([wk('2026-W49', [r('a', 'X')])])
    const once = importLateRows(m.tasks, m.log, '2026-W49', [r('a', 'X'), r('n', 'New')])
    expect(once.added).toBe(1)
    expect(once.tasks.map(t => t.id)).toEqual(['m-2026-W49-a', 'm-2026-W49-n'])
    expect(importLateRows(once.tasks, once.log, '2026-W49', [r('a', 'X'), r('n', 'New')]).added).toBe(0)
  })
  it('merges a late row into an open task of an earlier week with the same title', () => {
    const m = migrateWeeks([wk('2026-W48', [r('a', 'X')])])
    const res = importLateRows(m.tasks, m.log, '2026-W49', [r('b', 'x', 'Blocked')])
    expect(res.added).toBe(1)
    expect(res.tasks).toHaveLength(1)
    expect(res.tasks[0]).toMatchObject({ id: 'm-2026-W48-a', week: '2026-W48', status: 'To Do' })
  })
})

describe('fixes from review', () => {
  it('order comes from the week, not from which other weeks a device has', () => {
    const a = migrateWeeks([wk('2026-W49', [r('a', 'X')])]).tasks[0].order
    const b = migrateWeeks([{ week: '2026-W40', data: { notes: 'x' } }, wk('2026-W49', [r('a', 'X')])]).tasks[0].order
    expect(a).toBe(b)
  })
  it('importLateRows skips a row whose task is already here (synced from a device that moved it)', () => {
    const synced = [{ ...migrateWeeks([wk('2026-W48', [r('a', 'X')])]).tasks[0], status: 'Done' }]
    const res = importLateRows(synced, [], '2026-W48', [r('a', 'X')])
    expect(res.added).toBe(0)
    expect(res.tasks).toEqual(synced)
  })
  it('a late copy of an earlier task is logged against it but does not overwrite it', () => {
    const edited = [{ ...migrateWeeks([wk('2026-W48', [r('a', 'X')])]).tasks[0], status: 'In Progress', priority: '1 - Critical' }]
    const res = importLateRows(edited, [], '2026-W49', [r('co', 'x', 'To Do')])
    expect(res.tasks).toEqual(edited)
    expect(res.log).toEqual([expect.objectContaining({ week: '2026-W49', rowId: 'co', taskId: 'm-2026-W48-a' })])
  })
  it('Split keeps what the task holds now on the part that keeps its id', () => {
    const m = migrateWeeks([wk('2026-W48', [r('a', 'X')]), wk('2026-W49', [r('b', 'X', 'Blocked')])])
    const now = m.tasks.map(t => ({ ...t, status: 'In Progress', steps: [{ id: 's', text: 'step', done: false }], repeat: { every: 1, unit: 'week' } }))
    const [kept, other] = splitMerge(now, m.log, 'm-2026-W48-a')
    expect(kept).toMatchObject({ id: 'm-2026-W48-a', week: '2026-W48', status: 'In Progress', steps: [{ text: 'step' }], repeat: { every: 1, unit: 'week' } })
    expect(other).toMatchObject({ id: 'm-2026-W49-b', status: 'Blocked' })
  })
})

it('the move keeps a locked row\'s hint and reminder date', () => {
  const [t] = migrateWeeks([wk('2026-W49', [r('a', 'X', 'To Do', { _confidential: true, _hint: 'h', _reminderDate: '2026-12-10' })])]).tasks
  expect(t).toMatchObject({ confidential: true, hint: 'h', lockReminder: '2026-12-10' })
})
