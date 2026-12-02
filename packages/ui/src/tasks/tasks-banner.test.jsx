import React from 'react'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'
import { migrateWeeks } from '@nexusmd/core'
import { setPlannerRuntime, getPlannerRuntime } from '../planner/runtime.js'
import { tasksStore } from './tasks-store.js'
import { memStorage } from './test-helpers.js'
import { loadMigrationLog } from './tasks-storage.js'
import { TasksBanner } from './tasks-banner.jsx'

const wk = (week, rows) => ({ week, data: { tasks: rows } })
const r = (id, task, status = 'To Do') => ({ id, task, status })

function seedMigrated(extra = {}) {
  const m = migrateWeeks([
    wk('2026-W47', [r('a', 'Fix login'), r('b', 'Book dentist')]),
    wk('2026-W48', [r('c', 'fix login')]),
    wk('2026-W49', [r('d', 'Fix login', 'Blocked')]),
  ])
  setPlannerRuntime({ storage: memStorage({ 'nexusmd.tasks.migrated': '1', 'nexusmd.tasks': JSON.stringify(m.tasks), 'nexusmd.tasks.migrationLog': JSON.stringify(m.log), ...extra }), namespace: 'nexusmd', getProfileKey: k => k, pushPref: () => {} })
  tasksStore.reload()
}

afterEach(cleanup)

describe('TasksBanner', () => {
  it('says what the move did', () => {
    seedMigrated()
    render(<TasksBanner/>)
    expect(screen.getByText('Moved 2 tasks from 3 weeks · merged 2 carried copies ·', { exact: false })).toBeTruthy()
  })

  it('shows nothing when nothing was moved, or once dismissed', () => {
    setPlannerRuntime({ storage: memStorage({ 'nexusmd.tasks.migrated': '1' }), namespace: 'nexusmd', getProfileKey: k => k })
    const { container } = render(<TasksBanner/>)
    expect(container.textContent).toBe('')
    cleanup()
    seedMigrated()
    render(<TasksBanner/>)
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByText(/Moved 2 tasks/)).toBeNull()
    expect(getPlannerRuntime().storage.getItem('nexusmd.tasks.bannerDismissed')).toBe('1')
    cleanup()
    render(<TasksBanner/>)
    expect(screen.queryByText(/Moved 2 tasks/)).toBeNull()
  })

  it('Review lists each merge and Split turns it back into separate tasks', () => {
    seedMigrated()
    render(<TasksBanner/>)
    fireEvent.click(screen.getByRole('button', { name: 'Review' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('Fix login')).toBeTruthy()
    expect(within(dialog).getByText('W47 · W48 · W49')).toBeTruthy()
    expect(within(dialog).queryByText('Book dentist')).toBeNull()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Split' }))
    expect(tasksStore.getTasks().filter(t => /fix login/i.test(t.title)).map(t => t.week)).toEqual(['2026-W47', '2026-W48', '2026-W49'])
    expect(within(screen.getByRole('dialog')).queryByText('Fix login')).toBeNull()
    expect(new Set(loadMigrationLog().map(e => e.taskId)).size).toBe(4)
  })

  it('Review does not show a confidential task\'s title', () => {
    const m = migrateWeeks([wk('2026-W48', [{ id: 'a', task: 'Secret plan', status: 'To Do', _confidential: true }]), wk('2026-W49', [{ id: 'b', task: 'secret plan', status: 'To Do', _confidential: true }])])
    setPlannerRuntime({ storage: memStorage({ 'nexusmd.tasks.migrated': '1', 'nexusmd.tasks': JSON.stringify(m.tasks), 'nexusmd.tasks.migrationLog': JSON.stringify(m.log) }), namespace: 'nexusmd', getProfileKey: k => k, pushPref: () => {} })
    tasksStore.reload()
    render(<TasksBanner/>)
    fireEvent.click(screen.getByRole('button', { name: 'Review' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).queryByText(/Secret plan/i)).toBeNull()
    expect(within(dialog).getByText('Locked task')).toBeTruthy()
  })
})
