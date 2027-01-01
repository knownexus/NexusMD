// The Work Items page kept open behind another screen (`active` false).
import React from 'react'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { WorkItemsView } from './view-workitems.jsx'
import { NexusDataProvider } from '../data-context.jsx'

afterEach(cleanup)
const TEAM = [{ id: 'amy', name: 'Amy Adams', initials: 'AA' }]
const items = [{ id: 1, title: 'Item 1', state: 'Active', type: 'task', priority: 2, project: 'p1', assignee: 'amy', tags: [] }]
const m = new Map()
const value = { storage: { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) }, getProfileKey: k => k, pushPref: () => {},
  data: { ORG: 'o', TEAM, PROJECTS: [{ id: 'p1', name: 'P1' }], STATES: ['Active'], PRS: [] } }
const page = (props) => <NexusDataProvider value={value}><WorkItemsView items={items} setItems={vi.fn()} onOpen={vi.fn()} onCreate={vi.fn()} {...props}/></NexusDataProvider>

describe('Work Items behind another screen', () => {
  it('closes its assignee menu, which is drawn over the whole window', () => {
    const { container, rerender } = render(page())
    const button = [...container.querySelectorAll('tbody button')].find(b => b.textContent === 'AAAmy' || /Amy$/.test(b.textContent))
    fireEvent.click(button)
    expect(screen.getByText('Unassigned')).toBeTruthy()
    rerender(page({ active: false }))
    expect(screen.queryByText('Unassigned')).toBeNull()
  })
  it('says how much is new on each visit', () => {
    const { rerender } = render(page({ newItemIds: new Set(['1']) }))
    expect(screen.getByText('1 work item updated since your last visit')).toBeTruthy()
    rerender(page({ newItemIds: new Set(), active: false }))
    rerender(page({ newItemIds: new Set() }))
    expect(screen.queryByText(/since your last visit/)).toBeNull()
  })

  it('keeps saying how much is new while another pane is in use', () => {
    const { rerender } = render(page({ newItemIds: new Set(['1']) }))
    rerender(page({ newItemIds: new Set(), active: false, visible: true }))
    expect(screen.getByText('1 work item updated since your last visit')).toBeTruthy()
    rerender(page({ newItemIds: new Set() }))
    expect(screen.getByText('1 work item updated since your last visit')).toBeTruthy()
  })
})
