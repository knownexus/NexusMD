import React from 'react'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, within, act } from '@testing-library/react'
import { weekKey, plFmtYmd, hashPassword } from '@nexusmd/core'
import { setPlannerRuntime } from '../planner/runtime.js'
import { tasksStore } from './tasks-store.js'
import { memStorage } from './test-helpers.js'
import { TasksView } from './tasks-view.jsx'

const NOW = weekKey(new Date())
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d }
const PREV = weekKey(daysAgo(7))
const TODAY = plFmtYmd(new Date())
const T = (o) => ({ status: 'To Do', due: '', priority: '', category: '', steps: [], notes: [], order: 0, week: null, ...o })

function seed(tasks) {
  setPlannerRuntime({ storage: memStorage({ 'nexusmd.tasks.migrated': '1', 'nexusmd.tasks': JSON.stringify(tasks) }), namespace: 'nexusmd', getProfileKey: k => k, pushPref: () => {} })
  tasksStore.reload()
}
const setNarrow = (narrow) => {
  window.matchMedia = (q) => ({ matches: narrow && q.includes('max-width'), media: q, addEventListener() {}, removeEventListener() {} })
}
const list = () => screen.getByRole('list', { name: 'Tasks' })
const rail = () => screen.getByRole('navigation', { name: 'Task lists' })

beforeEach(() => { setNarrow(false); window.NexusMDNav = null })
afterEach(cleanup)

describe('TasksView', () => {
  it("opens on this week's open tasks", () => {
    seed([T({ id: 'a', title: 'This week', week: NOW }), T({ id: 'b', title: 'In the inbox' }), T({ id: 'c', title: 'Done one', week: NOW, status: 'Done' })])
    render(<TasksView/>)
    expect(within(list()).getByText('This week')).toBeTruthy()
    expect(within(list()).queryByText('In the inbox')).toBeNull()
    expect(within(list()).queryByText('Done one')).toBeNull()
  })

  it('shows view counts in the rail, the overdue one in red', () => {
    seed([T({ id: 'a', due: TODAY }), T({ id: 'b', due: plFmtYmd(daysAgo(3)) }), T({ id: 'c', week: NOW })])
    render(<TasksView/>)
    expect(within(rail()).getByRole('button', { name: /Today\s*1/ })).toBeTruthy()
    const overdue = within(rail()).getByRole('button', { name: /Overdue\s*1/ })
    expect(overdue.querySelector('.tk-cnt.bad')).toBeTruthy()
    expect(within(rail()).getByRole('button', { name: /Inbox.*2/ })).toBeTruthy()
  })

  it('lists Planner weeks newest first with open counts, the current one marked', () => {
    seed([T({ id: 'a', week: PREV }), T({ id: 'b', week: PREV, status: 'Done' })])
    render(<TasksView/>)
    const weeks = within(rail()).getAllByRole('button', { name: /^W\d+/ }).map(b => b.textContent)
    expect(weeks[0]).toMatch(/this week/)
    expect(weeks[1]).toMatch(/1$/)
  })

  it('the Inbox lists open tasks without a week', () => {
    seed([T({ id: 'a', title: 'Week task', week: NOW }), T({ id: 'b', title: 'Loose task' })])
    render(<TasksView/>)
    fireEvent.click(within(rail()).getByRole('button', { name: /Inbox/ }))
    expect(within(list()).getByText('Loose task')).toBeTruthy()
    expect(within(list()).queryByText('Week task')).toBeNull()
  })

  it('the Done filter shows the done tasks of the week', () => {
    seed([T({ id: 'a', title: 'Open one', week: NOW }), T({ id: 'b', title: 'Done one', week: NOW, status: 'Done' })])
    render(<TasksView/>)
    fireEvent.click(screen.getByRole('tab', { name: 'Done' }))
    expect(within(list()).getByText('Done one')).toBeTruthy()
    expect(within(list()).queryByText('Open one')).toBeNull()
  })

  it('ticking a row marks the task Done', () => {
    seed([T({ id: 'a', title: 'Tick me', week: NOW })])
    render(<TasksView/>)
    fireEvent.click(within(list()).getByRole('checkbox', { name: 'Done: Tick me' }))
    expect(tasksStore.getTasks()[0].status).toBe('Done')
  })

  it('the current week ends with tasks still open from earlier weeks', () => {
    seed([T({ id: 'a', title: 'Leftover', week: PREV })])
    render(<TasksView/>)
    expect(screen.getByText('Still open from earlier weeks (1)')).toBeTruthy()
  })

  it('on a phone the lists sit in a drawer opened from the header', () => {
    setNarrow(true)
    seed([T({ id: 'a', title: 'Loose task' })])
    render(<TasksView/>)
    expect(screen.queryByRole('navigation', { name: 'Task lists' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Lists' }))
    fireEvent.click(within(rail()).getByRole('button', { name: /Inbox/ }))
    expect(screen.queryByRole('navigation', { name: 'Task lists' })).toBeNull()
    expect(within(list()).getByText('Loose task')).toBeTruthy()
  })

  it('opens on the task a link points to, in its list', () => {
    seed([T({ id: 'x', title: 'Linked', week: PREV })])
    window.NexusMDNav = { view: 'tasks', pendingFilter: { taskId: 'x' } }
    render(<TasksView/>)
    expect(within(list()).getByText('Linked').closest('[aria-selected]').getAttribute('aria-selected')).toBe('true')
    expect(window.NexusMDNav).toBeNull()
  })

  it('selecting a task opens it beside the list', () => {
    seed([T({ id: 'a', title: 'Open me', week: NOW })])
    render(<TasksView/>)
    fireEvent.click(within(list()).getByText('Open me'))
    expect(screen.getByLabelText('Title').value).toBe('Open me')
  })

  it('New task opens an empty task in the shown week', () => {
    seed([])
    render(<TasksView/>)
    fireEvent.click(screen.getByRole('button', { name: /New task/ }))
    expect(screen.getByLabelText('Title').value).toBe('')
    expect(tasksStore.getTasks()[0].week).toBe(NOW)
  })

  it('on a phone a task opens as its own screen with a way back', () => {
    setNarrow(true)
    seed([T({ id: 'a', title: 'Phone task', week: NOW })])
    render(<TasksView/>)
    fireEvent.click(within(list()).getByText('Phone task'))
    expect(screen.queryByRole('list', { name: 'Tasks' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Back/ }))
    expect(within(list()).getByText('Phone task')).toBeTruthy()
  })

  it('shows what the move did at the top of the page', () => {
    setPlannerRuntime({ storage: memStorage({ 'nexusmd.tasks.migrated': '1', 'nexusmd.tasks': JSON.stringify([T({ id: 'm-2026-W49-a', title: 'Moved', week: NOW })]),
      'nexusmd.tasks.migrationLog': JSON.stringify([{ week: '2026-W49', rowId: 'a', taskId: 'm-2026-W49-a', row: { id: 'a', task: 'Moved' } }]) }), namespace: 'nexusmd', getProfileKey: k => k, pushPref: () => {} })
    tasksStore.reload()
    render(<TasksView/>)
    expect(screen.getByText(/Moved 1 task from 1 week/)).toBeTruthy()
  })

  it('starts a new task when opened for one (the widget\'s More options), and when already open', () => {
    seed([])
    window.NexusMDNav = { view: 'tasks', action: 'new-task', pendingFilter: null }
    render(<TasksView/>)
    expect(screen.getByLabelText('Title').value).toBe('')
    expect(tasksStore.getTasks()).toHaveLength(1)
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'First' } }) // an empty one would be dropped
    window.NexusMDNav = { view: 'tasks', action: 'new-task' }
    fireEvent(window, new CustomEvent('helm:widget-action', { detail: { action: 'new-task' } }))
    expect(tasksStore.getTasks()).toHaveLength(2)
    expect(window.NexusMDNav).toBeNull()
  })

  it('says when the saved tasks could not be read, and lets the user start a new list', () => {
    setPlannerRuntime({ storage: memStorage({ 'nexusmd.tasks.migrated': '1', 'nexusmd.tasks': '{bad' }), namespace: 'nexusmd', getProfileKey: k => k, pushPref: () => {} })
    tasksStore.reload()
    render(<TasksView/>)
    expect(screen.getByText(/Your saved tasks could not be read/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Start a new list' }))
    expect(screen.queryByText(/Your saved tasks could not be read/)).toBeNull()
  })

  it('a link to a task while the page is already open selects it', () => {
    seed([T({ id: 'a', title: 'Here', week: NOW }), T({ id: 'x', title: 'Linked', week: PREV })])
    render(<TasksView/>)
    act(() => {
      window.NexusMDNav = { view: 'tasks', pendingFilter: { taskId: 'x' } }
      window.dispatchEvent(new CustomEvent('helm:navigate', { detail: { view: 'tasks', filter: { taskId: 'x' } } }))
    })
    expect(screen.getByLabelText('Title').value).toBe('Linked')
    expect(window.NexusMDNav).toBeNull()
  })

  it('a new task left empty is gone when you move on, one with a title stays', () => {
    seed([T({ id: 'a', title: 'Existing', week: NOW })])
    render(<TasksView/>)
    fireEvent.click(screen.getByRole('button', { name: /New task/ }))
    expect(tasksStore.getTasks()).toHaveLength(2)
    fireEvent.click(within(list()).getByText('Existing'))
    expect(tasksStore.getTasks().map(t => t.title)).toEqual(['Existing'])
    fireEvent.click(screen.getByRole('button', { name: /New task/ }))
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Kept' } })
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(tasksStore.getTasks().map(t => t.title).sort()).toEqual(['Existing', 'Kept'])
  })
})

describe('TasksView kept open behind another screen', () => {
  const link = (nav) => act(() => { window.NexusMDNav = nav; window.dispatchEvent(new Event('nexusmd:nav-link')) })

  it('leaves keys alone while hidden', () => {
    seed([T({ id: 'a', title: 'Mine', week: NOW })])
    const { rerender } = render(<TasksView/>)
    fireEvent.click(within(list()).getByText('Mine'))
    rerender(<TasksView active={false}/>)
    fireEvent.keyDown(document.body, { key: 'x' })
    fireEvent.keyDown(document.body, { key: 'n' })
    expect(tasksStore.getTasks().map(t => t.status)).toEqual(['To Do'])
    rerender(<TasksView/>)
    fireEvent.keyDown(document.body, { key: 'x' })
    expect(tasksStore.getTasks()[0].status).toBe('Done')
  })

  it('locks confidential tasks again when hidden', async () => {
    const hash = await hashPassword('pw')
    setPlannerRuntime({ storage: memStorage({ 'nexusmd.tasks.migrated': '1', 'nexusmd.planner.confidential': JSON.stringify({ sections: [], hash }),
      'nexusmd.tasks': JSON.stringify([T({ id: 'a', title: 'Secret thing', week: NOW, confidential: true })]) }), namespace: 'nexusmd', getProfileKey: k => k, pushPref: () => {} })
    tasksStore.reload()
    const { rerender } = render(<TasksView/>)
    expect(screen.queryByText('Secret thing')).toBeNull()
    fireEvent.click(screen.getByText(/Locked task/))
    fireEvent.change(document.querySelector('input[type=password]'), { target: { value: 'pw' } })
    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }))
    expect(await screen.findByText('Secret thing')).toBeTruthy()
    rerender(<TasksView active={false} visible/>) // another pane is in use: still on show, still unlocked
    expect(screen.getByText('Secret thing')).toBeTruthy()
    rerender(<TasksView active={false}/>)
    expect(screen.queryByText('Secret thing')).toBeNull()
    rerender(<TasksView/>)
    expect(screen.queryByText('Secret thing')).toBeNull()
  })

  it('takes a link to a list while already open', () => {
    seed([T({ id: 'b', title: 'Loose task' })])
    render(<TasksView/>)
    link({ view: 'tasks', pendingFilter: { list: 'inbox' } })
    expect(within(list()).getByText('Loose task')).toBeTruthy()
  })

  it('a link taken while open does not open again on the next mount', () => {
    seed([T({ id: 'x', title: 'Linked', week: PREV })])
    const { unmount } = render(<TasksView/>)
    link({ view: 'tasks', pendingFilter: { taskId: 'x' } })
    expect(screen.getByLabelText('Title').value).toBe('Linked')
    expect(window.NexusMDNav).toBeNull()
    unmount()
    render(<TasksView/>)
    expect(screen.queryByLabelText('Title')).toBeNull()
  })

  it('leaves a link for another screen alone', () => {
    seed([])
    render(<TasksView/>)
    link({ view: 'planner', pendingFilter: 'notes' })
    expect(window.NexusMDNav.view).toBe('planner')
  })
})

describe('TasksView in a narrow pane', () => {
  it('uses the narrow layout in a wide window', () => {
    setNarrow(false)
    seed([T({ id: 'a', title: 'Mine', week: NOW })])
    const { rerender, container } = render(<TasksView/>)
    expect(container.querySelector('.tk-page.narrow')).toBeNull()
    rerender(<TasksView narrow/>)
    expect(container.querySelector('.tk-page.narrow')).not.toBeNull()
  })
})
