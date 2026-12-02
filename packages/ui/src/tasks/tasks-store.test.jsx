import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import { setPlannerRuntime, getPlannerRuntime } from '../planner/runtime.js'
import { NexusMDToastBus } from '../toast.jsx'
import { createTasksStore, useTasks, tasksStore } from './tasks-store.js'
import { memStorage } from './test-helpers.js'

const now = () => new Date(2026, 11, 2, 12)
const mk = (initial = [], save = () => true) => {
  let saved = initial
  const store = createTasksStore({ load: () => saved, save: (l) => { const ok = save(l); if (ok) saved = l; return ok }, now })
  return store
}

describe('createTasksStore', () => {
  it('adds with a given id and a default one', () => {
    const s = mk()
    expect(s.add({ title: 'a', id: 'r1', week: '2026-W49' })).toMatchObject({ id: 'r1', title: 'a', week: '2026-W49' })
    expect(s.add({ title: 'b' }).id).toMatch(/^t/)
    expect(s.getTasks()).toHaveLength(2)
  })
  it('Done on a repeating task leaves the done one and the next', () => {
    const s = mk()
    const t = s.add({ title: 'R', repeat: { every: 1, unit: 'week' }, due: '2026-12-04', week: '2026-W49' })
    s.setStatus(t.id, 'Done')
    expect(s.getTasks().map(x => [x.status, x.due])).toEqual([['Done', '2026-12-04'], ['To Do', '2026-12-11']])
  })
  it('update with status Done goes through completion too', () => {
    const s = mk()
    const t = s.add({ title: 'R', repeat: { every: 1, unit: 'day' } })
    s.update(t.id, { status: 'Done' })
    expect(s.getTasks()).toHaveLength(2)
  })
  it('setWeek moves a task', () => {
    const s = mk([{ id: 'a', week: '2026-W48', status: 'To Do' }])
    s.setWeek('a', null)
    expect(s.getTasks()[0].week).toBeNull()
  })
  it('remove then undo puts the task back in its place', () => {
    const s = mk([{ id: 'a' }, { id: 'b' }, { id: 'c' }])
    const undo = s.remove('b')
    expect(s.getTasks().map(t => t.id)).toEqual(['a', 'c'])
    undo()
    expect(s.getTasks().map(t => t.id)).toEqual(['a', 'b', 'c'])
  })
  it('reorder puts a task between its new neighbours', () => {
    const s = mk([{ id: 'a', order: 1 }, { id: 'b', order: 2 }, { id: 'c', order: 3 }])
    s.reorder('c', 'b')
    const order = Object.fromEntries(s.getTasks().map(t => [t.id, t.order]))
    expect(order.a < order.c && order.c < order.b).toBe(true)
    s.reorder('a', null)
    const o2 = Object.fromEntries(s.getTasks().map(t => [t.id, t.order]))
    expect(o2.a > o2.b).toBe(true)
  })
  it('a failed save says so and keeps the change in memory', () => {
    const toasts = []
    const off = NexusMDToastBus.subscribe(e => toasts.push(e))
    const s = mk([], () => false)
    s.add({ title: 'a' })
    off()
    expect(s.getTasks()).toHaveLength(1)
    expect(toasts.map(t => t.message)).toEqual(["This change wasn't saved on this device"])
  })
  it('useTasks re-renders on change', () => {
    const s = mk()
    function List() { return <div>{useTasks(s).map(t => t.title).join(',') || 'none'}</div> }
    render(<List/>)
    expect(screen.getByText('none')).toBeTruthy()
    act(() => { s.add({ title: 'hello' }) })
    expect(screen.getByText('hello')).toBeTruthy()
  })
})

describe('deleting a task moved from the Planner', () => {
  const mkSaved = (initial) => { const box = { saved: initial }; const store = createTasksStore({ load: () => box.saved, save: l => { box.saved = l; return true }, now }); return { store, box } }
  it('leaves a hidden marker, so another device\'s copy of it does not come back', () => {
    const { store, box } = mkSaved([{ id: 'm-2026-W49-a', title: 'Moved' }, { id: 't1', title: 'Plain' }])
    store.remove('m-2026-W49-a')
    store.remove('t1')
    expect(store.getTasks()).toEqual([])
    expect(box.saved).toEqual([{ id: 'm-2026-W49-a', deleted: true, updatedAt: now().toISOString() }])
    expect(store.getAll()).toEqual(box.saved)
  })
  it('undo takes the marker away again', () => {
    const { store, box } = mkSaved([{ id: 'm-2026-W49-a', title: 'Moved' }])
    store.remove('m-2026-W49-a')()
    expect(store.getTasks().map(t => t.title)).toEqual(['Moved'])
    expect(box.saved).toEqual([{ id: 'm-2026-W49-a', title: 'Moved' }])
  })
  it('replaceAll keeps the markers', () => {
    const { store, box } = mkSaved([{ id: 'm-x', deleted: true, updatedAt: 'z' }, { id: 'a', title: 'A' }])
    store.replaceAll([{ id: 'a', title: 'A2' }])
    expect(box.saved).toEqual([{ id: 'a', title: 'A2' }, { id: 'm-x', deleted: true, updatedAt: 'z' }])
  })
})

describe('tasksStore (the shared one)', () => {
  beforeEach(() => {
    setPlannerRuntime({ storage: memStorage({ 'nexusmd.tasks.migrated': '1' }), namespace: 'nexusmd', getProfileKey: k => k, pushPref: () => {} })
    tasksStore.reload()
  })
  it('reloads on sync-applied for tasks', () => {
    function List() { return <div>{useTasks().map(t => t.title).join(',') || 'none'}</div> }
    render(<List/>)
    act(() => {
      tasksStore.add({ title: 'local' })
    })
    expect(screen.getByText('local')).toBeTruthy()
    // another device's tasks arrive through cloud sync
    act(() => {
      getPlannerRuntime().storage.setItem('nexusmd.tasks', JSON.stringify([{ id: 'x', title: 'synced', status: 'To Do' }]))
      document.dispatchEvent(new CustomEvent('nexusmd:sync-applied', { detail: { collId: 'tasks' } }))
    })
    expect(screen.getByText('synced')).toBeTruthy()
  })
  it('reads the other profile after a profile switch', () => {
    const storage = memStorage({ 'nexusmd.tasks.migrated': '1', 'nexusmd.p.B.tasks.migrated': '1', 'nexusmd.p.B.tasks': JSON.stringify([{ id: 'b', title: 'B' }]) })
    setPlannerRuntime({ storage, getProfileKey: k => k })
    tasksStore.reload()
    expect(tasksStore.getTasks()).toEqual([])
    setPlannerRuntime({ getProfileKey: k => k.replace('nexusmd.', 'nexusmd.p.B.') })
    expect(tasksStore.getTasks().map(t => t.id)).toEqual(['b'])
  })
})
