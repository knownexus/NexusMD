import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createCapabilities } from '@nexusmd/shell-sdk'

const { store, navigateToTasks } = vi.hoisted(() => ({
  store: { getTasks: vi.fn(() => [{ id: 'a', status: 'To Do', week: '2026-W49' }]), add: vi.fn(t => ({ id: 'n', ...t })), update: vi.fn(), setWeek: vi.fn(), remove: vi.fn(() => () => {}) },
  navigateToTasks: vi.fn(),
}))
vi.mock('@nexusmd/ui', () => ({ tasksStore: store, navigateToTasks, TasksView: () => null }))

import app from './index.js'
import manifest from '../../app.manifest.json'

beforeEach(() => { store.add.mockClear(); store.setWeek.mockClear(); navigateToTasks.mockClear() })

describe('Tasks app', () => {
  it('owns the tasks view named in its manifest', () => {
    expect(app.id).toBe('tasks')
    expect(manifest.nav[0].id).toBe('tasks')
    expect(typeof app.views.tasks).toBe('function')
  })
  it('offers its tasks to the other apps', () => {
    const capabilities = createCapabilities()
    app.activate({ capabilities })
    for (const n of ['tasks.list', 'tasks.add', 'tasks.update', 'tasks.setWeek', 'tasks.remove', 'tasks.open']) expect(capabilities.has(n)).toBe(true)
    expect(capabilities.call('tasks.add', { title: 'x' })).toMatchObject({ id: 'n', title: 'x' })
    expect(store.add).toHaveBeenCalledWith({ title: 'x' })
    capabilities.call('tasks.setWeek', 'a', null)
    expect(store.setWeek).toHaveBeenCalledWith('a', null)
    expect(capabilities.call('tasks.list', t => t.week === '2026-W49')).toHaveLength(1)
    capabilities.call('tasks.open', 'a')
    expect(navigateToTasks).toHaveBeenCalledWith({ taskId: 'a' })
  })
})
