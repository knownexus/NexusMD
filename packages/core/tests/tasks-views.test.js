import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { listTasks, openTaskCount, smartView, inWeek, earlierOpen, sortTasks, weekList, searchTasks, parseQuickAdd, SMART_VIEWS } from '../src/modules/tasks/index.js'

const today = new Date(2026, 11, 2) // Wed, 2026-W49
const T = (o) => ({ status: 'To Do', due: '', week: null, priority: '', order: 0, steps: [], notes: [], title: '', ...o })

describe('smart views', () => {
  const ts = [T({ id: 'a', due: '2026-12-02' }), T({ id: 'b', due: '2026-11-30' }), T({ id: 'c', due: '2026-12-08' }), T({ id: 'd', week: '2026-W49' }),
    T({ id: 'e', status: 'Done', due: '2026-11-01', completedAt: '2026-11-02T00:00:00.000Z' }), T({ id: 'f', status: 'Done', completedAt: '2026-11-05T00:00:00.000Z' })]
  it('lists the views', () => expect(SMART_VIEWS).toEqual(['today', 'overdue', 'upcoming', 'inbox', 'done']))
  it('today', () => expect(smartView(ts, 'today', today).map(t => t.id)).toEqual(['a']))
  it('overdue', () => expect(smartView(ts, 'overdue', today).map(t => t.id)).toEqual(['b']))
  it('upcoming', () => expect(smartView(ts, 'upcoming', today).map(t => t.id)).toEqual(['a', 'c']))
  it('inbox', () => expect(smartView(ts, 'inbox', today).map(t => t.id)).toEqual(['a', 'b', 'c']))
  it('done, newest first', () => expect(smartView(ts, 'done', today).map(t => t.id)).toEqual(['f', 'e']))
})

describe('weeks', () => {
  it('inWeek', () => expect(inWeek([T({ id: 'a', week: '2026-W49' }), T({ id: 'b', week: '2026-W48' })], '2026-W49').map(t => t.id)).toEqual(['a']))
  it('earlierOpen across a year boundary', () => {
    const ts = [T({ id: 'x', week: '2020-W53' }), T({ id: 'y', week: '2021-W01' }), T({ id: 'z', week: '2020-W52', status: 'Done' }), T({ id: 'i' })]
    expect(earlierOpen(ts, '2021-W01').map(t => t.id)).toEqual(['x'])
  })
  it('weekList hides empty weeks but keeps the current one', () => {
    expect(weekList([T({ week: '2026-W47' }), T({ week: '2026-W47', status: 'Done' })], '2026-W49'))
      .toEqual([{ week: '2026-W49', open: 0, total: 0 }, { week: '2026-W47', open: 1, total: 2 }])
  })
})

it('sortTasks: overdue, due, priority, order', () => {
  const ts = [T({ id: 'none', order: 1 }), T({ id: 'late', due: '2026-11-01', order: 9 }), T({ id: 'p1', priority: '1 - Critical', order: 3 }), T({ id: 'soon', due: '2026-12-03' })]
  expect(sortTasks(ts, today).map(t => t.id)).toEqual(['late', 'soon', 'p1', 'none'])
})

it('searchTasks matches title, notes and steps', () => {
  const ts = [T({ id: 'a', title: 'x', notes: [{ body: 'Vendor call' }] }), T({ id: 'b', title: 'y', steps: [{ text: 'vendor' }] }), T({ id: 'c', title: 'z' }), T({ id: 'd', title: 'Call VENDOR' })]
  expect(searchTasks(ts, 'VENDOR').map(t => t.id)).toEqual(['a', 'b', 'd'])
})

describe('parseQuickAdd', () => {
  // qaParseDue (the Planner's due: parser) reads the clock, so the clock is pinned to `today`.
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 2, 9)) })
  afterEach(() => vi.useRealTimers())
  const o = { today, currentWeek: '2026-W49' }
  it('priority, due and week', () => expect(parseQuickAdd('Fix login p2 due:fri w50', o)).toEqual({ title: 'Fix login', priority: '2 - High', due: '2026-12-04', week: '2026-W50' }))
  it('inbox', () => expect(parseQuickAdd('Dentist inbox', o)).toEqual({ title: 'Dentist', week: null }))
  it('every weekday sets the due date', () => expect(parseQuickAdd('Roadmap every mon', o)).toEqual({ title: 'Roadmap', repeat: { every: 1, unit: 'week' }, due: '2026-12-07' }))
  it('every n weeks', () => expect(parseQuickAdd('Backup every 2 weeks', o)).toEqual({ title: 'Backup', repeat: { every: 2, unit: 'week' } }))
  it('daily / monthly', () => {
    expect(parseQuickAdd('Stretch daily', o)).toEqual({ title: 'Stretch', repeat: { every: 1, unit: 'day' } })
    expect(parseQuickAdd('Invoices every month', o)).toEqual({ title: 'Invoices', repeat: { every: 1, unit: 'month' } })
  })
  it('plain text', () => expect(parseQuickAdd('  Just   a task ', o)).toEqual({ title: 'Just a task' }))
  it('wNN picks the nearest such week, across the new year', () => {
    expect(parseQuickAdd('Plan w1', { today, currentWeek: '2026-W52' }).week).toBe('2027-W01')
    expect(parseQuickAdd('Review w52', { today, currentWeek: '2027-W01' }).week).toBe('2026-W52')
    expect(parseQuickAdd('Mid w30', { today, currentWeek: '2026-W49' }).week).toBe('2026-W30')
  })
  it('a week 53 that does not exist is not a week', () => {
    expect(parseQuickAdd('Thing w53', { today, currentWeek: '2025-W30' })).toEqual({ title: 'Thing w53' })
    expect(parseQuickAdd('Thing w53', { today, currentWeek: '2026-W40' }).week).toBe('2026-W53')
  })
})

it('openTaskCount: open tasks of the week plus those still open from earlier weeks', () => {
  const ts = [T({ week: '2026-W49' }), T({ week: '2026-W49', status: 'Done' }), T({ week: '2026-W48' }), T({ week: '2026-W50' }), T({})]
  expect(openTaskCount(ts, '2026-W49')).toBe(2)
})

describe('listTasks', () => {
  const ts = [T({ id: 'w', week: '2026-W49' }), T({ id: 'wd', week: '2026-W49', status: 'Done' }), T({ id: 'i' }), T({ id: 'id', status: 'Done' }), T({ id: 'od', due: '2026-11-01', week: '2026-W45' })]
  const ids = (l, f) => listTasks(ts, l, f, today).map(t => t.id).sort()
  it('a week, filtered open / done / all', () => {
    expect(ids('week:2026-W49', 'open')).toEqual(['w'])
    expect(ids('week:2026-W49', 'done')).toEqual(['wd'])
    expect(ids('week:2026-W49', 'all')).toEqual(['w', 'wd'])
  })
  it('the Inbox, filtered', () => {
    expect(ids('inbox', 'open')).toEqual(['i'])
    expect(ids('inbox', 'done')).toEqual(['id'])
  })
  it('smart views ignore the filter', () => {
    expect(ids('overdue', 'done')).toEqual(['od'])
    expect(ids('done', 'open')).toEqual(['id', 'wd'])
  })
  it('an unknown list is empty', () => expect(ids('nope', 'all')).toEqual([]))
})
