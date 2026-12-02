import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, act, cleanup, within } from '@testing-library/react'
import { weekKey } from '@nexusmd/core'
import { setPlannerRuntime } from '../planner/runtime.js'
import { tasksStore } from '../tasks/tasks-store.js'
import { memStorage } from '../tasks/test-helpers.js'
import { PlannerView } from './view-planner.jsx'

const NOW = weekKey(new Date())
const prevWeekKey = () => { const d = new Date(); d.setDate(d.getDate() - 7); return weekKey(d) }
const PREV = prevWeekKey()
const weekStorageKey = (w) => `nexusmd.planner.week.${w}`

let storage
function Harness({ initial = {}, onExportDocx }) {
  const [data, setData] = React.useState(initial)
  const [themes, setThemes] = React.useState({})
  return <PlannerView data={data} setData={setData} themes={themes} setThemes={setThemes} showGlobalNotesTab={false} onExportDocx={onExportDocx}/>
}

function setup(extra = {}) {
  storage = memStorage({ 'nexusmd.planner.landing': 'sections', 'nexusmd.planner.entry': 'quickadd', 'nexusmd.planner.legacyMigrated': '1', ...extra })
  setPlannerRuntime({ storage, namespace: 'nexusmd', getProfileKey: k => k, pushPref: () => {} })
  tasksStore.reload()
}
const T = (o) => ({ status: 'To Do', due: '', priority: '', category: '', steps: [], notes: [], order: 0, ...o })
const mySection = () => document.getElementById('sec-tasks')

beforeEach(() => {
  window.matchMedia = window.matchMedia || ((q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }))
})
afterEach(() => { cleanup(); vi.useRealTimers() })

describe('My tasks reads the tasks store', () => {
  it("shows only the shown week's tasks and leaves the week's old rows alone", async () => {
    const oldRows = [{ id: 'a', task: 'Old row', status: 'To Do' }]
    setup({
      [weekStorageKey(NOW)]: JSON.stringify({ data: { tasks: oldRows }, themes: {} }),
    })
    // the move turns the old row into a task of this week
    render(<Harness/>)
    expect(within(mySection()).getByText('Old row')).toBeTruthy()
    act(() => { tasksStore.add({ title: 'Other week', week: PREV }) })
    expect(within(mySection()).queryByText('Other week')).toBeNull()
    expect(JSON.parse(storage.getItem(weekStorageKey(NOW))).data.tasks).toEqual(oldRows)
  })

  it('quick add creates a task in the shown week', () => {
    setup({ 'nexusmd.tasks.migrated': '1' })
    render(<Harness/>)
    fireEvent.click(screen.getByText('Make new entry'))
    const input = within(mySection()).getByLabelText('Add to My tasks')
    fireEvent.change(input, { target: { value: 'Brand new p2' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    const t = tasksStore.getTasks().find(x => x.title === 'Brand new')
    expect(t).toMatchObject({ week: NOW, priority: '2 - High' })
  })

  it('store edit re-renders the Planner', () => {
    setup({ 'nexusmd.tasks.migrated': '1', 'nexusmd.tasks': JSON.stringify([T({ id: 'x', title: 'Before', week: NOW })]) })
    render(<Harness/>)
    expect(within(mySection()).getByText('Before')).toBeTruthy()
    act(() => { tasksStore.update('x', { title: 'After' }) })
    expect(within(mySection()).getByText('After')).toBeTruthy()
  })

  it('Remove from week sends the task to the Inbox', () => {
    setup({ 'nexusmd.tasks.migrated': '1', 'nexusmd.tasks': JSON.stringify([T({ id: 'x', title: 'Movable', week: NOW })]) })
    render(<Harness/>)
    fireEvent.click(within(mySection()).getByText('Movable'))
    fireEvent.click(within(mySection()).getByTitle('Remove from week'))
    expect(tasksStore.getTasks()[0].week).toBeNull()
    expect(within(mySection()).queryByText('Movable')).toBeNull()
  })

  it('the current week lists tasks still open from earlier weeks and moves one in', () => {
    setup({ 'nexusmd.tasks.migrated': '1', 'nexusmd.tasks': JSON.stringify([T({ id: 'x', title: 'Leftover', week: PREV })]) })
    render(<Harness/>)
    fireEvent.click(within(mySection()).getByText('Still open from earlier weeks (1)'))
    fireEvent.click(within(mySection()).getByText('Move to this week'))
    expect(tasksStore.getTasks()[0].week).toBe(NOW)
    expect(within(mySection()).queryByText('Still open from earlier weeks (1)')).toBeNull()
  })

  it('rows found in week data that the move has not seen are taken in once', () => {
    setup({
      'nexusmd.tasks.migrated': '1', 'nexusmd.tasks': '[]', 'nexusmd.tasks.migrationLog': '[]',
      [weekStorageKey(NOW)]: JSON.stringify({ data: { tasks: [{ id: 'late', task: 'Imported', status: 'To Do' }] }, themes: {} }),
    })
    render(<Harness/>)
    expect(tasksStore.getTasks().map(t => t.title)).toEqual(['Imported'])
    cleanup()
    render(<Harness/>)
    expect(tasksStore.getTasks()).toHaveLength(1)
  })

  it("exports the week's tasks from the store to Word", () => {
    setup({ 'nexusmd.tasks.migrated': '1', 'nexusmd.tasks': JSON.stringify([T({ id: 'x', title: 'For the doc', week: NOW })]) })
    const onExportDocx = vi.fn()
    render(<Harness onExportDocx={onExportDocx}/>)
    for (const b of document.querySelectorAll('button.btn.sm.ghost')) {
      fireEvent.click(b)
      if (screen.queryByText('Export Word (.docx)')) break
    }
    fireEvent.click(screen.getByText('Export Word (.docx)'))
    expect(onExportDocx.mock.calls[0][0].tasks.map(r => r.task)).toEqual(['For the doc'])
  })

  it('opens on the week (and task) a Tasks page link points to', () => {
    setup({ 'nexusmd.tasks.migrated': '1', 'nexusmd.tasks': JSON.stringify([T({ id: 'x', title: 'Last week task', week: PREV })]) })
    window.NexusMDNav = { view: 'planner', pendingFilter: { week: PREV, taskId: 'x' } }
    render(<Harness/>)
    expect(within(mySection()).getByText('Last week task')).toBeTruthy()
    expect(window.NexusMDNav).toBeNull()
  })

  it('moving between weeks never copies one week\'s old rows into another', () => {
    setup({
      [weekStorageKey(PREV)]: JSON.stringify({ data: { tasks: [{ id: 'a', task: 'Write report', status: 'To Do' }] }, themes: {} }),
      [weekStorageKey(NOW)]: JSON.stringify({ data: { tasks: [{ id: 'b', task: 'Old thing', status: 'To Do' }] }, themes: {} }),
    })
    render(<Harness/>)
    expect(tasksStore.getTasks()).toHaveLength(2)
    fireEvent.click(screen.getAllByTitle('Previous week')[0])
    fireEvent.click(screen.getAllByTitle('Next week')[0])
    fireEvent.click(screen.getAllByTitle('Previous week')[0])
    expect(tasksStore.getTasks().map(t => [t.id, t.week]).sort()).toEqual([[`m-${PREV}-a`, PREV], [`m-${NOW}-b`, NOW]])
  })

  it('a moved task deleted (here or on another device) does not come back from its old row', () => {
    setup({
      'nexusmd.tasks.migrated': '1', 'nexusmd.tasks.migrationLog': '[]',
      'nexusmd.tasks': JSON.stringify([{ id: `m-${NOW}-a`, deleted: true, updatedAt: 'z' }]),
      [weekStorageKey(NOW)]: JSON.stringify({ data: { tasks: [{ id: 'a', task: 'Gone', status: 'To Do' }] }, themes: {} }),
    })
    render(<Harness/>)
    expect(tasksStore.getTasks()).toEqual([])
  })

  it('lists the week\'s tasks in their own order', () => {
    setup({ 'nexusmd.tasks.migrated': '1', 'nexusmd.tasks': JSON.stringify([T({ id: 'x', title: 'Second', week: NOW, order: 2 }), T({ id: 'y', title: 'First', week: NOW, order: 1 })]) })
    render(<Harness/>)
    const text = mySection().textContent
    expect(text.indexOf('First')).toBeLessThan(text.indexOf('Second'))
  })
})
