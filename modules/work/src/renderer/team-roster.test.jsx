import React from 'react'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { core } from '@nexusmd/core'
import { getProfileKey } from '@nexusmd/shell-sdk'
import { useTeamRoster } from './work-views.jsx'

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
