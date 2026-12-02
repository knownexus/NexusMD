import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react'
import { weekKey } from '@nexusmd/core'
import { createTasksStore, useTasks } from './tasks-store.js'
import { NexusMDToastBus } from '../toast.jsx'
import { TaskDetail } from './task-detail.jsx'
import { setTaskNotifier } from './task-reminders.js'

const NOW = weekKey(new Date())
let store
function Harness({ id = 'a', onOpenPlanner = () => {} }) {
  const tasks = useTasks(store)
  const task = tasks.find(t => t.id === id) || null
  return task ? <TaskDetail task={task} store={store} onClose={() => {}} onOpenPlanner={onOpenPlanner}/> : <div>gone</div>
}
const T = (o) => ({ id: 'a', title: 'Fix login', status: 'To Do', due: '', priority: '', category: '', week: NOW, steps: [], notes: [], repeat: null, remind: null, order: 0, ...o })
function seed(...tasks) { let saved = tasks; store = createTasksStore({ load: () => saved, save: l => { saved = l; return true } }) }
const get = () => store.getTasks().find(t => t.id === 'a')

afterEach(() => { cleanup(); setTaskNotifier(null) })

describe('TaskDetail', () => {
  it('sets the status from its buttons', () => {
    seed(T())
    render(<Harness/>)
    fireEvent.click(screen.getByRole('button', { name: 'Blocked' }))
    expect(get().status).toBe('Blocked')
    expect(screen.getByRole('button', { name: 'Blocked' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('edits the title, priority and category', () => {
    seed(T())
    render(<Harness/>)
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Fix logout' } })
    fireEvent.change(screen.getByLabelText('Priority'), { target: { value: '1 - Critical' } })
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'Technical' } })
    expect(get()).toMatchObject({ title: 'Fix logout', priority: '1 - Critical', category: 'Technical' })
  })

  it('moves the task to the Inbox and back to a week', () => {
    seed(T())
    render(<Harness/>)
    fireEvent.click(screen.getByRole('button', { name: 'Remove from week' }))
    expect(get().week).toBeNull()
    fireEvent.change(screen.getByLabelText('Week'), { target: { value: NOW } })
    expect(get().week).toBe(NOW)
  })

  it('adds, ticks, edits and deletes steps', () => {
    seed(T())
    render(<Harness/>)
    const add = screen.getByLabelText('Add a step')
    fireEvent.change(add, { target: { value: 'Reproduce' } })
    fireEvent.keyDown(add, { key: 'Enter' })
    expect(screen.getByText('Steps · 0 of 1')).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Reproduce' }))
    expect(screen.getByText('Steps · 1 of 1')).toBeTruthy()
    expect(get().steps).toEqual([expect.objectContaining({ text: 'Reproduce', done: true })])
    fireEvent.change(screen.getByDisplayValue('Reproduce'), { target: { value: 'Reproduce on staging' } })
    expect(get().steps[0].text).toBe('Reproduce on staging')
    fireEvent.click(screen.getByRole('button', { name: 'Delete step Reproduce on staging' }))
    expect(get().steps).toEqual([])
  })

  it('a weekly repeat makes the next task in the next week when done', () => {
    seed(T({ due: '2026-12-04', week: '2026-W49' }))
    render(<Harness/>)
    fireEvent.change(screen.getByLabelText('Repeats'), { target: { value: 'week' } })
    expect(get().repeat).toEqual({ every: 1, unit: 'week' })
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(store.getTasks().map(t => [t.status, t.due, t.week])).toEqual([['Done', '2026-12-04', '2026-W49'], ['To Do', '2026-12-11', '2026-W50']])
  })

  it('a custom repeat takes a number and a unit', () => {
    seed(T())
    render(<Harness/>)
    fireEvent.change(screen.getByLabelText('Repeats'), { target: { value: 'custom' } })
    fireEvent.change(screen.getByLabelText('Repeat every'), { target: { value: '3' } })
    fireEvent.change(screen.getByLabelText('Repeat unit'), { target: { value: 'day' } })
    expect(get().repeat).toEqual({ every: 3, unit: 'day' })
  })

  it('the reminder needs a due date', () => {
    seed(T())
    render(<Harness/>)
    expect(screen.getByLabelText('Reminder').disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Due'), { target: { value: '2026-12-04' } })
    expect(screen.getByLabelText('Reminder').disabled).toBe(false)
    fireEvent.change(screen.getByLabelText('Reminder'), { target: { value: '09:00' } })
    expect(get().remind).toEqual({ at: '09:00' })
  })

  it('delete can be undone from the toast', () => {
    seed(T(), T({ id: 'b', title: 'Other' }))
    const toasts = []
    const off = NexusMDToastBus.subscribe(e => toasts.push(e))
    render(<Harness/>)
    fireEvent.click(screen.getByRole('button', { name: 'Delete task' }))
    off()
    expect(screen.getByText('gone')).toBeTruthy()
    expect(toasts[0]).toMatchObject({ message: 'Task deleted', duration: 5000 })
    act(() => toasts[0].action.onClick())
    expect(store.getTasks().map(t => t.id)).toEqual(['a', 'b'])
  })

  it('offers Open in Planner only for a task with a week', () => {
    const onOpenPlanner = vi.fn()
    seed(T())
    render(<Harness onOpenPlanner={onOpenPlanner}/>)
    fireEvent.click(screen.getByRole('button', { name: 'Open in Planner' }))
    expect(onOpenPlanner).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }))
    cleanup()
    seed(T({ week: null }))
    render(<Harness/>)
    expect(screen.queryByRole('button', { name: 'Open in Planner' })).toBeNull()
  })

  it('says when notifications are off', async () => {
    setTaskNotifier({ sync() {}, permission: async () => 'denied', openSettings: vi.fn() })
    seed(T({ due: '2026-12-04', remind: { at: '09:00' } }))
    render(<Harness/>)
    expect(await screen.findByText(/^Notifications are off for NexusMD/)).toBeTruthy()
  })

  it('says a reminder on web or desktop only shows while the app is open', async () => {
    setTaskNotifier({ sync() {}, whileOpen: true, permission: async () => 'granted' })
    seed(T({ due: '2026-12-04' }))
    render(<Harness/>)
    expect(await screen.findByText('Only while NexusMD is open')).toBeTruthy()
  })

  it('asks for permission the first time a reminder is set', async () => {
    const request = vi.fn(async () => 'granted')
    setTaskNotifier({ sync() {}, permission: async () => 'prompt', request })
    seed(T({ due: '2026-12-04' }))
    render(<Harness/>)
    await act(async () => {})
    fireEvent.change(screen.getByLabelText('Reminder'), { target: { value: '09:00' } })
    await act(async () => {})
    expect(request).toHaveBeenCalledTimes(1)
  })
})
