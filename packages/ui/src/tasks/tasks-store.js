// tasks-store.js — the tasks in memory, shared by the Tasks page, the Planner's "My tasks", Home and the widget glue,
// so an edit in one shows in the others at once. Every change goes through the core task functions and is saved;
// a failed save is said once and the change stays in memory (as the Planner does).
import React from 'react'
import { newTask, patchTask, completeTask } from '@nexusmd/core'
import { toast } from '../toast.jsx'
import { loadTasks, saveTasks, ensureTasksMigrated, tasksStorageKey } from './tasks-storage.js'

export const SAVE_FAILED = "This change wasn't saved on this device"

// A task moved from the Planner (id 'm-…') that is deleted leaves { id, deleted, updatedAt }: another device that moves
// the same rows makes the same id, and the newer marker wins the sync merge, so the task stays deleted. Markers are
// saved and synced but never shown.
const isMarker = (t) => !!t?.deleted
const isMoved = (id) => typeof id === 'string' && id.startsWith('m-')

export function createTasksStore({ load, save, now = () => new Date(), sourceKey = () => '' }) {
  let all = null      // everything saved, markers included
  let tasks = null    // what is shown: all without markers
  let loadedFrom = null
  const listeners = new Set()
  const emit = () => listeners.forEach(fn => fn())
  const set = (next) => { all = next; tasks = next.filter(t => !isMarker(t)) }

  const getAll = () => {
    const key = sourceKey()
    if (all === null || key !== loadedFrom) { set(load()); loadedFrom = key }
    return all
  }
  const getTasks = () => { getAll(); return tasks }
  const markers = (except) => getAll().filter(t => isMarker(t) && !except.has(t.id))
  // Shown tasks in, markers kept (a marker whose task comes back is dropped).
  const commit = (shown) => {
    const next = [...shown, ...markers(new Set(shown.map(t => t.id)))]
    set(next)
    emit()
    if (!save(next)) toast(SAVE_FAILED, 'error')
  }
  const replace = (id, fn) => commit(getTasks().flatMap(t => (t.id === id ? fn(t) : [t])))

  const store = {
    getTasks,
    getAll,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    add(partial = {}) {
      const t = newTask(partial, { now: now() })
      commit([...getTasks(), t])
      return t
    },
    setStatus(id, status) {
      replace(id, t => {
        if (status === 'Done' && t.status !== 'Done') {
          const { done, next } = completeTask(t, now())
          return next ? [done, next] : [done]
        }
        return [patchTask(t, { status }, now())]
      })
    },
    update(id, patch) {
      const { status, ...rest } = patch
      if (Object.keys(rest).length) replace(id, t => [patchTask(t, rest, now())])
      if (status !== undefined) store.setStatus(id, status)
    },
    setWeek(id, week) { store.update(id, { week: week || null }) },
    remove(id) {
      const list = getTasks()
      const at = list.findIndex(t => t.id === id)
      if (at < 0) return () => {}
      const task = list[at]
      const rest = list.filter(t => t.id !== id)
      if (isMoved(id)) {
        const next = [...rest, ...markers(new Set([id])), { id, deleted: true, updatedAt: now().toISOString() }]
        set(next); emit()
        if (!save(next)) toast(SAVE_FAILED, 'error')
      } else commit(rest)
      return () => {
        const cur = getTasks()
        if (cur.some(t => t.id === id)) return
        commit([...cur.slice(0, at), task, ...cur.slice(at)])
      }
    },
    // Moves a task before another (null: to the end) by giving it an order between its new neighbours.
    reorder(id, beforeId) {
      const others = getTasks().filter(t => t.id !== id).sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      let order
      if (beforeId == null) order = (others.length ? others[others.length - 1].order ?? 0 : 0) + 1
      else {
        const i = others.findIndex(t => t.id === beforeId)
        if (i < 0) return
        const before = others[i].order ?? 0
        order = i > 0 ? ((others[i - 1].order ?? 0) + before) / 2 : before - 1
      }
      replace(id, t => [patchTask(t, { order }, now())])
    },
    // `next` may carry markers of its own (a list built from getAll()); they are kept, not shown.
    replaceAll(next) {
      const own = next.filter(isMarker)
      const shown = next.filter(t => !isMarker(t))
      const keep = markers(new Set(next.map(t => t.id)))
      const merged = [...shown, ...own, ...keep]
      set(merged); emit()
      if (!save(merged)) toast(SAVE_FAILED, 'error')
    },
    reload() { set(load()); loadedFrom = sourceKey(); emit() },
  }
  return store
}

// The shared store: moves the Planner's rows in on first read (once per profile), reads again when the profile
// changes, and when the cloud sync brings in tasks from another device.
export const tasksStore = createTasksStore({
  load: () => { ensureTasksMigrated(); return loadTasks() },
  save: saveTasks,
  sourceKey: tasksStorageKey,
})

if (typeof document !== 'undefined') {
  document.addEventListener('nexusmd:sync-applied', (e) => { if (e?.detail?.collId === 'tasks') tasksStore.reload() })
}

/** The tasks, re-rendering on every change. */
export function useTasks(store = tasksStore) {
  return React.useSyncExternalStore(store.subscribe, store.getTasks)
}
