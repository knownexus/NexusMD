// The Planner kept open behind another screen (`active` false): nothing it holds may be lost, left unlocked or go stale.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react'
import { weekKey, hashPassword } from '@nexusmd/core'
import { setPlannerRuntime } from '../planner/runtime.js'
import { tasksStore } from '../tasks/tasks-store.js'
import { memStorage } from '../tasks/test-helpers.js'
import { PlannerView } from './view-planner.jsx'

const stored = (w) => JSON.parse(storage.getItem(`nexusmd.planner.week.${w}`))
const week = (rows, more = {}) => JSON.stringify({ data: { meetSched: rows, ...more }, themes: {} })
const meeting = (id, title) => ({ id, meeting: title, status: 'To Do' })
const shift = (days) => { const d = new Date(); d.setDate(d.getDate() + days); return weekKey(d) }

let storage, setPlannerData
function Harness({ active = true, visible }) {
  const [data, setData] = React.useState({})
  const [themes, setThemes] = React.useState({})
  setPlannerData = setData
  return <PlannerView data={data} setData={setData} themes={themes} setThemes={setThemes} active={active} visible={visible}/>
}
function setup(extra = {}) {
  storage = memStorage({ 'nexusmd.planner.landing': 'sections', 'nexusmd.planner.entry': 'inline', 'nexusmd.planner.nav': 'scroll', 'nexusmd.planner.legacyMigrated': '1', 'nexusmd.tasks.migrated': '1', ...extra })
  setPlannerRuntime({ storage, namespace: 'nexusmd', getProfileKey: k => k, pushPref: () => {} })
  tasksStore.reload()
}
const pass = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const editMeeting = (rows) => act(() => { setPlannerData(d => ({ ...d, meetSched: rows })) })

beforeEach(() => {
  window.matchMedia = window.matchMedia || ((q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }))
  if (!document.scrollingElement) Object.defineProperty(document, 'scrollingElement', { configurable: true, value: document.documentElement })
  Element.prototype.scrollTo = Element.prototype.scrollTo || (() => {})
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2027, 0, 6, 10))
  window.NexusMDNav = null
})
afterEach(() => { cleanup(); vi.useRealTimers() })

describe('the Planner kept open behind another screen', () => {
  it('saves a pending edit the moment it is hidden', async () => {
    const now = weekKey(new Date())
    setup({ [`nexusmd.planner.week.${now}`]: week([meeting('m1', 'Standup')]) })
    const { rerender } = render(<Harness/>)
    await pass(100)
    editMeeting([meeting('m1', 'Standup moved')])
    expect(stored(now).data.meetSched[0].meeting).toBe('Standup')
    rerender(<Harness active={false}/>)
    expect(stored(now).data.meetSched[0].meeting).toBe('Standup moved')
  })

  it('locks confidential sections again when hidden', async () => {
    vi.useRealTimers()
    const hash = await hashPassword('pw')
    const now = weekKey(new Date())
    setup({ [`nexusmd.planner.week.${now}`]: week([meeting('m1', 'Secret talk')]), 'nexusmd.planner.confidential': JSON.stringify({ sections: ['meetSched'], hash }) })
    const { rerender, container } = render(<Harness/>)
    const text = () => container.textContent + [...container.querySelectorAll('input,textarea')].map(i => i.value).join()
    expect(text()).not.toContain('Secret talk')
    fireEvent.click(screen.getAllByTitle('1 locked')[0])
    fireEvent.change(container.querySelector('input[type=password]') || document.querySelector('input[type=password]'), { target: { value: 'pw' } })
    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }))
    await vi.waitFor(() => expect(text()).toContain('Secret talk'))
    rerender(<Harness active={false} visible/>) // another pane is in use: still on show, still unlocked
    expect(text()).toContain('Secret talk')
    rerender(<Harness/>)
    expect(text()).toContain('Secret talk')
    rerender(<Harness active={false}/>)
    expect(text()).not.toContain('Secret talk')
    rerender(<Harness/>)
    expect(text()).not.toContain('Secret talk')
    expect(screen.getAllByTitle('1 locked').length).toBeGreaterThan(0)
  })

  it('shows what changed in storage while it was hidden', async () => {
    const now = weekKey(new Date()), key = `nexusmd.planner.week.${now}`
    setup({ [key]: week([meeting('m1', 'Standup')]) })
    const { rerender, container } = render(<Harness/>)
    await pass(100)
    rerender(<Harness active={false}/>)
    storage.setItem(key, week([meeting('m1', 'Changed elsewhere')]))
    storage.setItem('nexusmd.planner.confidential', JSON.stringify({ sections: ['chatsIn'], hash: 'h' }))
    rerender(<Harness/>)
    await pass(1000)
    expect(container.innerHTML).toContain('Changed elsewhere')
    expect(screen.getAllByTitle('1 locked').length).toBeGreaterThan(0)
    expect(stored(now).data.meetSched[0].meeting).toBe('Changed elsewhere')
  })

  it('shows a note added elsewhere while hidden, and keeps it on the next edit', async () => {
    setup({ [`nexusmd.planner.week.${weekKey(new Date())}`]: week([meeting('m1', 'Standup')]) })
    const { rerender } = render(<Harness/>)
    await pass(100)
    rerender(<Harness active={false}/>)
    const { saveGlobalNotes, loadGlobalNotes } = await import('../planner/planner-notes.jsx')
    saveGlobalNotes([{ id: 'n1', title: 'From the Dashboard', body: 'x', status: 'open', createdAt: '2027-01-06T10:00:00Z', updatedAt: '2027-01-06T10:00:00Z' }])
    rerender(<Harness/>)
    await pass(100)
    expect(loadGlobalNotes()).toHaveLength(1)
    expect(document.body.textContent).toContain('From the Dashboard')
  })

  it('an edit made elsewhere through the planner store while hidden is kept', async () => {
    const now = weekKey(new Date())
    setup({ [`nexusmd.planner.week.${now}`]: week([meeting('m1', 'Standup')]) })
    const { rerender } = render(<Harness/>)
    await pass(100)
    rerender(<Harness active={false}/>)
    act(() => { setPlannerData(d => ({ ...d, notes: 'Quick note' })) })
    rerender(<Harness/>)
    await pass(1000)
    expect(stored(now).data.notes).toBe('Quick note')
    editMeeting([meeting('m1', 'Later')])
    await pass(1000)
    expect(stored(now).data).toMatchObject({ notes: 'Quick note', meetSched: [{ meeting: 'Later' }] })
  })

  it('keeps a new, still empty week open', async () => {
    setup()
    const { rerender } = render(<Harness/>)
    await pass(100)
    fireEvent.click(screen.getByText('Make new entry'))
    await pass(1000)
    rerender(<Harness active={false}/>)
    rerender(<Harness/>)
    await pass(100)
    expect(screen.queryByText('Make new entry')).toBeNull()
  })

  it('never saves last week into the new week', async () => {
    vi.setSystemTime(new Date(2027, 0, 10, 23, 59))
    const old = weekKey(new Date()), raw = week([meeting('m1', 'Old week')])
    setup({ [`nexusmd.planner.week.${old}`]: raw })
    const { rerender, container } = render(<Harness/>)
    await pass(100)
    rerender(<Harness active={false}/>)
    vi.setSystemTime(new Date(2027, 0, 11, 9))
    const now = weekKey(new Date())
    expect(now).not.toBe(old)
    rerender(<Harness/>)
    await pass(1000)
    expect(stored(old).data.meetSched[0].meeting).toBe('Old week')
    expect(storage.getItem(`nexusmd.planner.week.${now}`)).toBeNull()
    expect(container.innerHTML).not.toContain('Old week')
  })

  it('an edit made just before midnight is saved to the week it was made in', async () => {
    vi.setSystemTime(new Date(2027, 0, 10, 23, 59, 59, 500))
    const old = weekKey(new Date())
    setup({ [`nexusmd.planner.week.${old}`]: week([meeting('m1', 'Before')]) })
    render(<Harness/>)
    await pass(100)
    editMeeting([meeting('m1', 'Late edit')])
    await pass(1000)
    expect(weekKey(new Date())).not.toBe(old)
    expect(stored(old).data.meetSched[0].meeting).toBe('Late edit')
    expect(storage.getItem(`nexusmd.planner.week.${weekKey(new Date())}`)).toBeNull()
  })

  it('stays on another week it was showing when the calendar moves on', async () => {
    vi.setSystemTime(new Date(2027, 0, 10, 12))
    const next = shift(7)
    setup({ [`nexusmd.planner.week.${next}`]: week([meeting('m1', 'Next week plan')]) })
    window.NexusMDNav = { view: 'planner', pendingFilter: { week: next } }
    const { rerender, container } = render(<Harness/>)
    await pass(100)
    expect(container.innerHTML).toContain('Next week plan')
    rerender(<Harness active={false}/>)
    vi.setSystemTime(new Date(2027, 0, 11, 9))
    rerender(<Harness/>)
    await pass(1000)
    expect(container.innerHTML).toContain('Next week plan')
  })

  it('takes a link to a week while already open', async () => {
    const other = shift(-7)
    setup({ [`nexusmd.planner.week.${other}`]: week([meeting('m1', 'Linked week')]) })
    const { container } = render(<Harness/>)
    await pass(100)
    window.NexusMDNav = { view: 'planner', pendingFilter: { week: other } }
    act(() => { window.dispatchEvent(new Event('nexusmd:nav-link')) })
    await pass(1000)
    expect(container.innerHTML).toContain('Linked week')
    expect(window.NexusMDNav).toBeNull()
  })

  it('an edit made just before going to another week is saved to its own week', async () => {
    const now = weekKey(new Date()), other = shift(-7)
    setup({ [`nexusmd.planner.week.${now}`]: week([meeting('m1', 'Before')]), [`nexusmd.planner.week.${other}`]: week([meeting('m2', 'Other week')]) })
    render(<Harness/>)
    await pass(100)
    editMeeting([meeting('m1', 'Quick edit')])
    window.NexusMDNav = { view: 'planner', pendingFilter: { week: other } }
    act(() => { window.dispatchEvent(new Event('nexusmd:nav-link')) })
    await pass(1000)
    expect(stored(now).data.meetSched[0].meeting).toBe('Quick edit')
    expect(stored(other).data.meetSched[0].meeting).toBe('Other week')
  })

  it('leaves a link for another screen alone', () => {
    setup()
    render(<Harness/>)
    const link = { view: 'tasks', pendingFilter: { list: 'inbox' } }
    window.NexusMDNav = link
    act(() => { window.dispatchEvent(new Event('nexusmd:nav-link')) })
    expect(window.NexusMDNav).toBe(link)
  })

  it('names, and deletes, the week it shows after the calendar moved on', async () => {
    const before = weekKey(new Date()), after = shift(7)
    setup({ [`nexusmd.planner.week.${before}`]: week([meeting('m1', 'Old')]), [`nexusmd.planner.week.${after}`]: week([meeting('m2', 'New')]) })
    const { rerender, container } = render(<Harness/>)
    await pass(100)
    expect(container.textContent).toMatch(/\b4 Jan|Jan 4\b/) // the day and month in either order: it follows the computer's language
    rerender(<Harness active={false}/>)
    vi.setSystemTime(new Date(2027, 0, 13, 10))
    rerender(<Harness/>)
    await pass(100)
    expect(container.textContent).toMatch(/\b11 Jan|Jan 11\b/)
    expect(container.textContent).not.toMatch(/\b4 Jan|Jan 4\b/)
  })

  it('takes up the layout chosen in Settings meanwhile', async () => {
    setup({ [`nexusmd.planner.week.${weekKey(new Date())}`]: week([meeting('m1', 'Standup')]) })
    const { rerender, container } = render(<Harness/>)
    await pass(700)
    const before = container.innerHTML
    rerender(<Harness active={false}/>)
    storage.setItem('nexusmd.planner.nav', 'rail')
    storage.setItem('nexusmd.planner.entry', 'quickadd')
    rerender(<Harness/>)
    await pass(100)
    expect(container.innerHTML).not.toBe(before)
    const now = container.innerHTML
    expect([storage.getItem('nexusmd.planner.nav'), storage.getItem('nexusmd.planner.entry')]).toEqual(['rail', 'quickadd'])
    cleanup()
    const fresh = render(<Harness/>)
    await pass(100)
    await pass(600)
    expect(now).toBe(fresh.container.innerHTML) // as if opened with that choice
  })
})
