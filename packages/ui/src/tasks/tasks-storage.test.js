import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setPlannerRuntime } from '../planner/runtime.js'
import { memStorage } from './test-helpers.js'
import { tasksDamaged, startNewTaskList, loadTasks, saveTasks, ensureTasksMigrated, isTasksMigrated, loadMigrationLog, saveMigrationLog } from './tasks-storage.js'

let storage, pushPref
beforeEach(() => {
  storage = memStorage()
  pushPref = vi.fn()
  setPlannerRuntime({ storage, namespace: 'nexusmd', getProfileKey: k => k, pushPref })
})

describe('saveTasks / loadTasks', () => {
  it('saves, pushes the bare key and announces the change', () => {
    const seen = []
    const on = e => seen.push(e.detail)
    document.addEventListener('nexusmd:data-changed', on)
    expect(saveTasks([{ id: 't1' }])).toBe(true)
    document.removeEventListener('nexusmd:data-changed', on)
    expect(JSON.parse(storage.getItem('nexusmd.tasks'))).toEqual([{ id: 't1' }])
    expect(pushPref).toHaveBeenCalledWith('nexusmd.tasks', JSON.stringify([{ id: 't1' }]))
    expect(seen).toEqual([{ collId: 'tasks' }])
    expect(loadTasks()).toEqual([{ id: 't1' }])
  })
  it('a failed write pushes and announces nothing', () => {
    storage.setItem = () => { throw new Error('full') }
    const on = vi.fn()
    document.addEventListener('nexusmd:data-changed', on)
    expect(saveTasks([{ id: 't1' }])).toBe(false)
    document.removeEventListener('nexusmd:data-changed', on)
    expect(pushPref).not.toHaveBeenCalled()
    expect(on).not.toHaveBeenCalled()
  })
  it('damaged text opens empty and is kept aside', () => {
    storage.setItem('nexusmd.tasks', '{bad')
    expect(loadTasks()).toEqual([])
    expect([...storage._map.keys()].some(k => k.startsWith('nexusmd.sync.quarantine.tasks.data.'))).toBe(true)
  })
  it('while the saved list is damaged nothing is saved over it, until a new list is started', () => {
    storage.setItem('nexusmd.tasks', '{bad')
    expect(loadTasks()).toEqual([])
    expect(tasksDamaged()).toBe(true)
    expect(saveTasks([{ id: 't1' }])).toBe(false)
    expect(storage.getItem('nexusmd.tasks')).toBe('{bad')
    expect(pushPref).not.toHaveBeenCalled()
    startNewTaskList()
    expect(tasksDamaged()).toBe(false)
    expect(storage.getItem('nexusmd.tasks')).toBe('[]')
    expect(saveTasks([{ id: 't1' }])).toBe(true)
  })
  it('the migration log round-trips', () => {
    saveMigrationLog([{ week: '2026-W49', rowId: 'a', taskId: 'x' }])
    expect(loadMigrationLog()).toEqual([{ week: '2026-W49', rowId: 'a', taskId: 'x' }])
  })
})

describe('ensureTasksMigrated', () => {
  const week = (w, rows) => [`nexusmd.planner.week.${w}`, JSON.stringify({ data: { tasks: rows }, themes: {} })]
  it('moves the weeks once, leaving week data as it was', () => {
    const weeks = Object.fromEntries([
      week('2026-W48', [{ id: 'a', task: 'Fix login', status: 'To Do' }]),
      week('2026-W49', [{ id: 'co1', task: 'fix login', status: 'Blocked' }]),
    ])
    storage = memStorage(weeks)
    setPlannerRuntime({ storage, namespace: 'nexusmd', getProfileKey: k => k, pushPref })
    expect(ensureTasksMigrated()).toEqual({ ran: true, moved: 1, weeks: 2, merged: 1 })
    expect(isTasksMigrated()).toBe(true)
    expect(loadTasks()).toHaveLength(1)
    expect(loadMigrationLog()).toHaveLength(2)
    for (const [k, v] of Object.entries(weeks)) expect(storage.getItem(k)).toBe(v)
    expect(ensureTasksMigrated()).toEqual({ ran: false, moved: 0, weeks: 0, merged: 0 })
  })
  it('keeps tasks already stored (synced from another device)', () => {
    storage = memStorage(Object.fromEntries([week('2026-W49', [{ id: 'a', task: 'X', status: 'To Do' }]), ['nexusmd.tasks', JSON.stringify([{ id: 'other', title: 'Y' }])]]))
    setPlannerRuntime({ storage, namespace: 'nexusmd', getProfileKey: k => k, pushPref })
    ensureTasksMigrated()
    expect(loadTasks().map(t => t.id).sort()).toEqual(['m-2026-W49-a', 'other'])
  })
  it('does not bring back a moved task deleted on another device (its marker synced first)', () => {
    storage = memStorage(Object.fromEntries([week('2026-W49', [{ id: 'a', task: 'X', status: 'To Do' }]), ['nexusmd.tasks', JSON.stringify([{ id: 'm-2026-W49-a', deleted: true, updatedAt: 'z' }])]]))
    setPlannerRuntime({ storage, namespace: 'nexusmd', getProfileKey: k => k, pushPref })
    ensureTasksMigrated()
    expect(loadTasks()).toEqual([{ id: 'm-2026-W49-a', deleted: true, updatedAt: 'z' }])
  })
  it('does not set the flag when the tasks cannot be saved', () => {
    storage = memStorage(Object.fromEntries([week('2026-W49', [{ id: 'a', task: 'X', status: 'To Do' }])]))
    const setItem = storage.setItem
    storage.setItem = (k, v) => { if (k === 'nexusmd.tasks') throw new Error('full'); setItem(k, v) }
    setPlannerRuntime({ storage, namespace: 'nexusmd', getProfileKey: k => k, pushPref })
    expect(ensureTasksMigrated().ran).toBe(false)
    expect(isTasksMigrated()).toBe(false)
  })
})
