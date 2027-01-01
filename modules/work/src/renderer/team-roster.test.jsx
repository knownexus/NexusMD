import React from 'react'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react'
import { core } from '@nexusmd/core'
import { getProfileKey } from '@nexusmd/shell-sdk'
import { NexusDataProvider } from '@nexusmd/ui'
import { WorkContext } from './work-context.js'
import { useTeamRoster, TeamApp } from './work-views.jsx'

const DATA = { TEAM_ALL: [{ id: 'a', name: 'Ann' }, { id: 'b', name: 'Bo' }] }
function Team() {
  const { teamViewTeam, handleTeamChange } = useTeamRoster(DATA)
  return <button onClick={() => handleTeamChange(teamViewTeam.filter(m => m.id !== 'b'))}>Remove Bo</button>
}
function Dashboard() {
  const { effectiveTeam } = useTeamRoster(DATA)
  return <p data-testid="dash">{effectiveTeam.map(m => m.name).join(',')}</p>
}
beforeEach(() => { cleanup(); localStorage.clear() })

describe('the team roster in two open screens', () => {
  it('a person removed in Team leaves the Dashboard, and the data is rebuilt once, after the change is stored', () => {
    const stored = []
    const emit = vi.spyOn(core, '_emit').mockImplementation(() => { stored.push(localStorage.getItem(getProfileKey('nexusmd.team.removed'))) })
    render(<><Team /><Dashboard /></>)
    expect(screen.getByTestId('dash').textContent).toBe('Ann,Bo')
    fireEvent.click(screen.getByText('Remove Bo'))
    expect(screen.getByTestId('dash').textContent).toBe('Ann')
    expect(stored).toEqual(['["b"]'])
    emit.mockRestore()
  })
})

describe('the real Team screen beside the Dashboard', () => {
  const host = { capabilities: { has: () => false }, isInstalled: () => false }
  const data = { storage: localStorage, getProfileKey, pushPref: () => {}, data: { ...DATA, TEAM: DATA.TEAM_ALL, WORK_ITEMS: [], PRS: [] } }
  const ui = (active = true) => (
    <NexusDataProvider value={data}><WorkContext.Provider value={{ openItem() {}, openPerson() {} }}>
      <TeamApp host={host} active={active} /><Dashboard />
    </WorkContext.Provider></NexusDataProvider>
  )
  const hide = () => {
    fireEvent.click(screen.getAllByTitle('More')[1])
    fireEvent.click(screen.getByText('Hide from dashboard'))
  }
  it('hiding someone reaches the other open screens', () => {
    render(ui())
    expect(screen.getByTestId('dash').textContent).toBe('Ann,Bo')
    hide()
    expect(screen.getByTestId('dash').textContent).toBe('Ann')
  })
  it('people hidden on another computer, synced while it was behind another screen, are not written over', () => {
    const { rerender } = render(ui())
    rerender(ui(false))
    const key = getProfileKey('nexusmd.team.removed')
    localStorage.setItem(key, '["z"]')
    act(() => { document.dispatchEvent(new CustomEvent('nexusmd:sync-applied', { detail: { collId: 'team' } })) })
    rerender(ui(true))
    hide()
    expect(JSON.parse(localStorage.getItem(key))).toEqual(['z', 'b'])
  })
})
