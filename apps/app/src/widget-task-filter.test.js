import { describe, it, expect } from 'vitest'
import { TASK_FILTERS, keepTask, taskFilterLabel } from './widget-task-filter.js'

const ctx = { today: '2026-12-02', thisWeek: '2026-W49', weekStart: '2026-11-30', weekEnd: '2026-12-06' }
const T = (o) => ({ due: '', week: '', ...o })

describe('the Tasks widget filter (mirrors TaskFilter.java)', () => {
  it('has four filters with their header labels, today first', () => {
    expect(TASK_FILTERS).toEqual([
      { id: 'today', label: 'Today + overdue' }, { id: 'week', label: 'This week' },
      { id: 'open', label: 'All open' }, { id: 'inbox', label: 'Inbox' },
    ])
    expect(taskFilterLabel('week')).toBe('This week')
    expect(taskFilterLabel('nonsense')).toBe('Today + overdue')
  })
  it.each([
    ['today', T({ due: '2026-12-02' }), true],
    ['today', T({ due: '2026-11-20' }), true],
    ['today', T({ due: '2026-12-03' }), false],
    ['today', T({}), false],
    ['week', T({ week: '2026-W49' }), true],
    ['week', T({ week: '2026-W48', due: '2026-12-04' }), true],
    ['week', T({ week: '2026-W48' }), false],
    ['week', T({ due: '2026-12-07' }), false],
    ['open', T({}), true],
    ['inbox', T({}), true],
    ['inbox', T({ week: '2026-W49' }), false],
    ['nonsense', T({ due: '2026-12-01' }), true],
  ])('%s keeps %j: %s', (filter, item, want) => {
    expect(keepTask(filter, item, ctx)).toBe(want)
  })
})
