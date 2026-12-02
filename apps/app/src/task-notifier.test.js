import { describe, it, expect, vi } from 'vitest'
import { capacitorNotifier, listenForReminderTaps } from './task-notifier.js'

function fakePlugin({ pending = [], display = 'granted' } = {}) {
  const listeners = {}
  return {
    getPending: vi.fn(async () => ({ notifications: pending })),
    cancel: vi.fn(async () => {}),
    schedule: vi.fn(async () => {}),
    checkPermissions: vi.fn(async () => ({ display })),
    requestPermissions: vi.fn(async () => ({ display: 'granted' })),
    addListener: vi.fn((name, fn) => { listeners[name] = fn; return { remove: vi.fn() } }),
    _fire: (name, e) => listeners[name](e),
  }
}
const at = new Date(2026, 11, 2, 9, 0)
const reminder = { key: 'a|2026-12-02', nid: 123, taskId: 'a', title: 'Call vendor', body: 'Due 2026-12-02', at }

describe('capacitorNotifier', () => {
  it('cancels the task reminders it scheduled before and schedules the new ones', async () => {
    const LN = fakePlugin({ pending: [{ id: 7, extra: { kind: 'task' } }, { id: 9, extra: { kind: 'other' } }] })
    await capacitorNotifier(LN).sync([reminder])
    expect(LN.cancel).toHaveBeenCalledWith({ notifications: [{ id: 7 }] })
    expect(LN.schedule).toHaveBeenCalledWith({ notifications: [{ id: 123, title: 'Call vendor', body: 'Due 2026-12-02', schedule: { at, allowWhileIdle: true }, extra: { kind: 'task', taskId: 'a' } }] })
  })
  it('schedules nothing for no reminders, and never throws', async () => {
    const LN = fakePlugin()
    await capacitorNotifier(LN).sync([])
    expect(LN.schedule).not.toHaveBeenCalled()
    LN.getPending.mockRejectedValueOnce(new Error('no'))
    await expect(capacitorNotifier(LN).sync([reminder])).resolves.toBeUndefined()
  })
  it('reports and asks for permission in the shared words', async () => {
    expect(await capacitorNotifier(fakePlugin({ display: 'prompt-with-rationale' })).permission()).toBe('prompt')
    expect(await capacitorNotifier(fakePlugin({ display: 'denied' })).permission()).toBe('denied')
    expect(await capacitorNotifier(fakePlugin()).request()).toBe('granted')
  })
})

it('a tapped reminder opens its task', () => {
  const LN = fakePlugin()
  const open = vi.fn()
  listenForReminderTaps(LN, open)
  LN._fire('localNotificationActionPerformed', { notification: { extra: { kind: 'task', taskId: 'a' } } })
  LN._fire('localNotificationActionPerformed', { notification: { extra: { kind: 'other' } } })
  expect(open.mock.calls).toEqual([['a']])
})

describe('the app starts the reminders', () => {
  it('with the phone notifier, and opens a tapped reminder\'s task', async () => {
    const fs = await import('node:fs'), path = await import('node:path')
    const app = fs.readFileSync(path.resolve(import.meta.dirname, 'app.jsx'), 'utf8')
    expect(app).toMatch(/startTaskReminders\(\{ store: tasksStore, notifier: capacitorNotifier\(LocalNotifications\) \}\)/)
    expect(app).toMatch(/listenForReminderTaps\(LocalNotifications, \(taskId\) => window\.dispatchEvent\(new CustomEvent\('helm:navigate', \{ detail: \{ view: 'tasks', filter: \{ taskId \} \} \}\)\)\)/)
  })
})
