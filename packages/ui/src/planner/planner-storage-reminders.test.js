import { describe, it, expect } from 'vitest'
import { setPlannerRuntime } from './runtime.js'
import { memStorage } from '../tasks/test-helpers.js'
import { checkConfidentialReminders } from './planner-storage.js'

describe('checkConfidentialReminders and tasks', () => {
  it('reads a locked task\'s reminder from the tasks, not from the week\'s old task rows', () => {
    setPlannerRuntime({ namespace: 'nexusmd', getProfileKey: k => k, storage: memStorage({
      'nexusmd.planner.week.2026-W49': JSON.stringify({ data: { tasks: [{ id: 'old', _reminderDate: '2020-01-01' }], oneOnOnes: [{ id: 'o', _reminderDate: '2020-01-01' }] } }),
      'nexusmd.tasks': JSON.stringify([
        { id: 'm-2026-W49-a', confidential: true, lockReminder: '2020-01-02', week: '2026-W49', status: 'To Do' },
        { id: 'gone', deleted: true, lockReminder: '2020-01-02' },
      ]),
    }) })
    const due = checkConfidentialReminders().map(r => [r.rowId, r.sectionId, r.reminderDate])
    expect(due.sort()).toEqual([['m-2026-W49-a', 'tasks', '2020-01-02'], ['o', 'oneOnOnes', '2020-01-01']])
  })
})
