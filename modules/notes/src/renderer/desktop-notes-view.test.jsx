import React from 'react'
import { render, screen, cleanup, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// Stub the heavy shared view: assert DesktopNotesView passes a computed weekLabel
// and load/save-backed notes through to GlobalNotesView.
const gvProps = { current: null }
const store = vi.hoisted(() => ({ notes: null }))
const FIRST = [{ id: 'gn1', title: 'A', body: '', status: 'open', completedWeek: null, createdAt: '', updatedAt: '' }]
vi.mock('@nexusmd/ui', () => ({
  GlobalNotesView: (props) => { gvProps.current = props; return <div data-testid="gnv">notes:{props.notes.length}</div> },
  loadGlobalNotes: () => store.notes,
  saveGlobalNotes: (n) => { store.notes = n },
}))

import DesktopNotesView from './desktop-notes-view.jsx'

beforeEach(() => { store.notes = FIRST })
afterEach(() => { cleanup(); gvProps.current = null })

describe('DesktopNotesView', () => {
  it('renders GlobalNotesView with loaded notes and a week label', () => {
    render(<DesktopNotesView />)
    expect(screen.getByTestId('gnv').textContent).toBe('notes:1')
    expect(gvProps.current.weekLabel).toMatch(/^W\d{1,2}$/)
    expect(typeof gvProps.current.setNotes).toBe('function')
  })

  it('a note added elsewhere while hidden survives the next edit here', () => {
    const { rerender } = render(<DesktopNotesView />)
    rerender(<DesktopNotesView active={false} />)
    store.notes = [{ id: 'gn2', title: 'From the Dashboard' }, ...store.notes]
    rerender(<DesktopNotesView />)
    expect(screen.getByTestId('gnv').textContent).toBe('notes:2')
    act(() => gvProps.current.setNotes(n => [...n, { id: 'gn3', title: 'Here' }]))
    expect(store.notes.map(n => n.id)).toEqual(['gn2', 'gn1', 'gn3'])
  })

  it('names the week it is now, also when left open into a new one', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date(2027, 0, 6, 10))
      const { rerender } = render(<DesktopNotesView />)
      expect(gvProps.current.weekLabel).toBe('W1')
      rerender(<DesktopNotesView active={false} />)
      vi.setSystemTime(new Date(2027, 0, 13, 10))
      rerender(<DesktopNotesView />)
      expect(gvProps.current.weekLabel).toBe('W2')
    } finally { vi.useRealTimers() }
  })

  it('a note added elsewhere shows at once beside another screen', () => {
    render(<DesktopNotesView active={false} visible />)
    store.notes = [{ id: 'gn2', title: 'From the Planner' }, ...store.notes]
    act(() => { window.dispatchEvent(new CustomEvent('nexusmd:persisted', { detail: { key: 'nexusmd.p.1.planner.globalNotes', raw: '[]' } })) })
    expect(screen.getByTestId('gnv').textContent).toBe('notes:2')
  })
})
