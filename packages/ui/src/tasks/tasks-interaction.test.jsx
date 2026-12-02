import React from 'react'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'
import { weekKey, hashPassword } from '@nexusmd/core'
import { setPlannerRuntime } from '../planner/runtime.js'
import { tasksStore } from './tasks-store.js'
import { memStorage } from './test-helpers.js'
import { TasksView } from './tasks-view.jsx'

const NOW = weekKey(new Date())
const PREV = (() => { const d = new Date(); d.setDate(d.getDate() - 7); return weekKey(d) })()
const T = (o) => ({ status: 'To Do', due: '', priority: '', category: '', steps: [], notes: [], order: 0, week: null, ...o })
function seed(tasks, extra = {}) {
  setPlannerRuntime({ storage: memStorage({ 'nexusmd.tasks.migrated': '1', 'nexusmd.tasks': JSON.stringify(tasks), ...extra }), namespace: 'nexusmd', getProfileKey: k => k, pushPref: () => {} })
  tasksStore.reload()
}
const list = () => screen.getByRole('list', { name: 'Tasks' })
const rail = () => screen.getByRole('navigation', { name: 'Task lists' })
const byTitle = (title) => tasksStore.getTasks().find(t => t.title === title)

beforeEach(() => {
  window.matchMedia = (q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })
  window.NexusMDNav = null
})
afterEach(cleanup)

describe('quick add', () => {
  it('adds to the shown week, with shortcuts', () => {
    seed([])
    render(<TasksView/>)
    const input = screen.getByLabelText('Add a task')
    expect(input.placeholder).toMatch(/^Add a task to W\d+…$/)
    fireEvent.change(input, { target: { value: 'Fix p1 due:2026-12-04' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(byTitle('Fix')).toMatchObject({ priority: '1 - Critical', due: '2026-12-04', week: NOW })
    expect(input.value).toBe('')
  })
  it('a shortcut week wins; the Inbox adds without a week', () => {
    seed([])
    render(<TasksView/>)
    const input = screen.getByLabelText('Add a task')
    fireEvent.change(input, { target: { value: 'Loose inbox' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(byTitle('Loose').week).toBeNull()
    fireEvent.click(within(rail()).getByRole('button', { name: /Inbox/ }))
    fireEvent.change(screen.getByLabelText('Add a task'), { target: { value: 'Plain' } })
    fireEvent.keyDown(screen.getByLabelText('Add a task'), { key: 'Enter' })
    expect(byTitle('Plain').week).toBeNull()
  })
})

describe('search', () => {
  it('finds tasks by title, notes and steps across lists, grouped by week', () => {
    seed([T({ id: 'a', title: 'Call vendor', week: PREV }), T({ id: 'b', title: 'Renew', steps: [{ id: 's', text: 'ask the vendor', done: false }] }), T({ id: 'c', title: 'Unrelated', week: NOW })])
    render(<TasksView/>)
    fireEvent.change(screen.getByLabelText('Search tasks'), { target: { value: 'vendor' } })
    const results = screen.getByRole('region', { name: 'Search results' })
    expect(within(results).getByText('Call vendor')).toBeTruthy()
    expect(within(results).getByText('Renew')).toBeTruthy()
    expect(within(results).queryByText('Unrelated')).toBeNull()
    expect(within(results).getByRole('heading', { name: 'Inbox' })).toBeTruthy()
    expect(within(results).getByRole('heading', { name: new RegExp(`^W${Number(PREV.slice(-2))}`) })).toBeTruthy()
  })
})

describe('keys', () => {
  it('j moves, x ticks, 1 sets Critical, Escape closes, n starts a task', () => {
    seed([T({ id: 'a', title: 'First', week: NOW, order: 1 }), T({ id: 'b', title: 'Second', week: NOW, order: 2 })])
    render(<TasksView/>)
    fireEvent.keyDown(document.body, { key: 'j' })
    expect(screen.getByLabelText('Title').value).toBe('First')
    fireEvent.keyDown(document.body, { key: 'j' })
    expect(screen.getByLabelText('Title').value).toBe('Second')
    fireEvent.keyDown(document.body, { key: '1' })
    expect(byTitle('Second').priority).toBe('1 - Critical')
    fireEvent.keyDown(document.body, { key: 'x' })
    expect(byTitle('Second').status).toBe('Done')
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(screen.queryByLabelText('Title')).toBeNull()
    fireEvent.keyDown(document.body, { key: 'n' })
    expect(screen.getByLabelText('Title').value).toBe('')
  })
  it('keys typed into a field are left alone', () => {
    seed([T({ id: 'a', title: 'First', week: NOW })])
    render(<TasksView/>)
    fireEvent.keyDown(screen.getByLabelText('Search tasks'), { key: 'n' })
    expect(tasksStore.getTasks()).toHaveLength(1)
  })
  it('/ goes to search', () => {
    seed([])
    render(<TasksView/>)
    fireEvent.keyDown(document.body, { key: '/' })
    expect(document.activeElement).toBe(screen.getByLabelText('Search tasks'))
  })
})

describe('drag', () => {
  const dt = (id) => ({ dataTransfer: { getData: () => id, setData() {}, effectAllowed: '', dropEffect: '' } })
  it('dropping a task on a rail week or the Inbox moves it there', () => {
    seed([T({ id: 'a', title: 'Mover', week: NOW }), T({ id: 'z', title: 'Old', week: PREV })])
    render(<TasksView/>)
    fireEvent.drop(within(rail()).getByRole('button', { name: /Inbox/ }), dt('a'))
    expect(byTitle('Mover').week).toBeNull()
    fireEvent.drop(within(rail()).getByRole('button', { name: new RegExp(`^W${Number(PREV.slice(-2))}`) }), dt('a'))
    expect(byTitle('Mover').week).toBe(PREV)
  })
  it('dropping a task on another row puts it before that row', () => {
    seed([T({ id: 'a', title: 'A', week: NOW, order: 1 }), T({ id: 'b', title: 'B', week: NOW, order: 2 })])
    render(<TasksView/>)
    fireEvent.drop(within(list()).getByText('A').closest('li'), dt('b'))
    expect(within(list()).getAllByRole('listitem').map(li => li.textContent).join('|')).toMatch(/^B.*\|A/)
  })
})

describe('locked tasks', () => {
  it('show as locked until the Planner password is given', async () => {
    const hash = await hashPassword('pw')
    seed([T({ id: 'a', title: 'Secret thing', week: NOW, confidential: true })], { 'nexusmd.planner.confidential': JSON.stringify({ sections: [], hash }) })
    render(<TasksView/>)
    expect(within(list()).queryByText('Secret thing')).toBeNull()
    fireEvent.click(within(list()).getByText(/Locked task/))
    fireEvent.change(document.querySelector('input[type="password"]'), { target: { value: 'pw' } })
    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }))
    expect(await within(list()).findByText('Secret thing')).toBeTruthy()
  })
})
