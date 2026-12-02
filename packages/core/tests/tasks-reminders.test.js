import { describe, it, expect } from 'vitest'
import { dueReminders, reminderId } from '../src/modules/tasks/index.js'

const now = new Date(2026, 11, 2, 8, 0) // Wed 2 Dec 2026, 08:00 local
const T = (o) => ({ id: 'a', title: 'Call vendor', status: 'To Do', due: '2026-12-02', remind: { at: '09:00' }, week: '2026-W49', confidential: false, ...o })

describe('dueReminders', () => {
  it('a reminder at its due date and time, with the week in the body', () => {
    const [r] = dueReminders([T()], { now })
    expect(r).toMatchObject({ key: 'a|2026-12-02', taskId: 'a', title: 'Call vendor', body: 'Due 2026-12-02 · W49' })
    expect(r.at.getTime()).toBe(new Date(2026, 11, 2, 9, 0).getTime())
    expect(r.nid).toBe(reminderId('a|2026-12-02'))
  })
  it('leaves out done, confidential, unscheduled, past and far-off ones', () => {
    const ts = [T({ id: 'd', status: 'Done' }), T({ id: 'c', confidential: true }), T({ id: 'n', remind: null }), T({ id: 'e', due: '' }),
      T({ id: 'p', remind: { at: '07:00' } }), T({ id: 'f', due: '2026-12-17' }), T({ id: 'ok', due: '2026-12-15', week: null })]
    expect(dueReminders(ts, { now }).map(r => [r.taskId, r.body])).toEqual([['ok', 'Due 2026-12-15']])
  })
  it('a past one can be kept for a while-open checker', () => {
    expect(dueReminders([T({ remind: { at: '07:00' } })], { now, includePast: true }).map(r => r.taskId)).toEqual(['a'])
  })
})

describe('reminderId', () => {
  it('is a stable positive 31-bit number', () => {
    const id = reminderId('a|2026-12-02')
    expect(id).toBe(reminderId('a|2026-12-02'))
    expect(id).toBeGreaterThan(0)
    expect(id).toBeLessThan(2 ** 31)
    expect(reminderId('b|2026-12-02')).not.toBe(id)
  })
})
