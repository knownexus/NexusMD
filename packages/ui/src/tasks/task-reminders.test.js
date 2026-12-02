import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { setPlannerRuntime } from '../planner/runtime.js'
import { createTasksStore } from './tasks-store.js'
import { memStorage } from './test-helpers.js'
import { startTaskReminders, intervalNotifier, setTaskNotifier, getTaskNotifier } from './task-reminders.js'

const T = (o) => ({ id: 'a', title: 'Call vendor', status: 'To Do', due: '2026-12-02', remind: { at: '09:00' }, week: null, confidential: false, steps: [], notes: [], ...o })
function storeOf(tasks) { let saved = tasks; return createTasksStore({ load: () => saved, save: l => { saved = l; return true } }) }

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 2, 8, 0)) })
afterEach(() => vi.useRealTimers())

describe('startTaskReminders', () => {
  it('syncs on start and again after changes settle', () => {
    const store = storeOf([T()])
    const notifier = { sync: vi.fn() }
    const stop = startTaskReminders({ store, notifier })
    expect(notifier.sync).toHaveBeenCalledTimes(1)
    expect(notifier.sync.mock.calls[0][0].map(r => r.taskId)).toEqual(['a'])
    store.update('a', { title: 'x' }); store.update('a', { title: 'y' })
    vi.advanceTimersByTime(499)
    expect(notifier.sync).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1)
    expect(notifier.sync).toHaveBeenCalledTimes(2)
    stop()
    store.update('a', { title: 'z' })
    vi.advanceTimersByTime(1000)
    expect(notifier.sync).toHaveBeenCalledTimes(2)
  })
  it('asks for today\'s past ones only for a notifier that runs while open', () => {
    const store = storeOf([T({ remind: { at: '07:00' } })])
    const a = { sync: vi.fn() }, b = { sync: vi.fn(), whileOpen: true }
    startTaskReminders({ store, notifier: a })()
    startTaskReminders({ store, notifier: b })()
    expect(a.sync.mock.calls[0][0]).toEqual([])
    expect(b.sync.mock.calls[0][0].map(r => r.taskId)).toEqual(['a'])
  })
  it('makes its notifier the one the task detail asks about permission', () => {
    const notifier = { sync: vi.fn() }
    startTaskReminders({ store: storeOf([]), notifier })()
    expect(getTaskNotifier()).toBe(notifier)
    setTaskNotifier(null)
  })
})

describe('intervalNotifier', () => {
  let storage
  beforeEach(() => {
    storage = memStorage()
    setPlannerRuntime({ storage, namespace: 'nexusmd', getProfileKey: k => k })
  })
  const reminder = (o = {}) => ({ key: 'a|2026-12-02', taskId: 'a', title: 'Call vendor', body: 'Due 2026-12-02', at: new Date(2026, 11, 2, 9, 0), ...o })

  it('sends each reminder once, when its time comes', () => {
    const send = vi.fn()
    const n = intervalNotifier({ send, permission: async () => 'granted' })
    expect(n.whileOpen).toBe(true)
    n.sync([reminder()])
    expect(send).not.toHaveBeenCalled()
    vi.setSystemTime(new Date(2026, 11, 2, 9, 0, 30))
    vi.advanceTimersByTime(60000)
    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0].slice(0, 2)).toEqual(['Call vendor', 'Due 2026-12-02'])
    vi.advanceTimersByTime(60000)
    n.sync([reminder()])
    expect(send).toHaveBeenCalledTimes(1)
    n.stop()
  })
  it('remembers what it sent across a reload', () => {
    vi.setSystemTime(new Date(2026, 11, 2, 9, 5))
    const send = vi.fn()
    intervalNotifier({ send }).sync([reminder()])
    expect(send).toHaveBeenCalledTimes(1)
    const again = vi.fn()
    intervalNotifier({ send: again }).sync([reminder()])
    expect(again).not.toHaveBeenCalled()
    expect(JSON.parse(storage.getItem('nexusmd.tasks.reminded'))).toEqual(['a|2026-12-02'])
  })
  it('a click opens the task', () => {
    vi.setSystemTime(new Date(2026, 11, 2, 9, 5))
    const send = vi.fn()
    const seen = []
    const on = e => seen.push(e.detail)
    window.addEventListener('nexusmd:navigate', on)
    intervalNotifier({ send }).sync([reminder()])
    send.mock.calls[0][2].onClick()
    window.removeEventListener('nexusmd:navigate', on)
    expect(seen).toEqual([{ view: 'tasks', filter: { taskId: 'a', list: null } }])
  })
})
