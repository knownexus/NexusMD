import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { EarlierWeeksGroup } from './earlier-weeks-group.jsx'

const today = new Date(2026, 11, 2)
const T = (o) => ({ status: 'To Do', due: '', priority: '', steps: [], notes: [], ...o })

describe('EarlierWeeksGroup', () => {
  it('renders nothing when no earlier week has open tasks', () => {
    const { container } = render(<EarlierWeeksGroup tasks={[T({ id: 'a', week: '2026-W49' }), T({ id: 'b', week: '2026-W48', status: 'Done' })]} week="2026-W49" today={today} onMove={() => {}} onOpen={() => {}}/>)
    expect(container.textContent).toBe('')
  })
  it('starts collapsed with a count, expands, and moves a task', () => {
    const onMove = vi.fn(), onOpen = vi.fn()
    render(<EarlierWeeksGroup tasks={[T({ id: 'x', title: 'Chase sign-off', week: '2026-W48' }), T({ id: 'y', title: 'Tidy wiki', week: '2026-W45' })]} week="2026-W49" today={today} onMove={onMove} onOpen={onOpen}/>)
    expect(screen.getByText('Still open from earlier weeks (2)')).toBeTruthy()
    expect(screen.queryByText('Chase sign-off')).toBeNull()
    fireEvent.click(screen.getByText('Still open from earlier weeks (2)'))
    expect(screen.getByText('W48')).toBeTruthy()
    fireEvent.click(screen.getAllByText('Move to this week')[0])
    expect(onMove).toHaveBeenCalledWith('x')
    fireEvent.click(screen.getByText('Tidy wiki'))
    expect(onOpen).toHaveBeenCalledWith('y')
  })
  it('hides confidential titles while locked', () => {
    render(<EarlierWeeksGroup tasks={[T({ id: 'x', title: 'Secret', week: '2026-W48', confidential: true })]} week="2026-W49" today={today} onMove={() => {}} onOpen={() => {}} isLocked={t => t.confidential}/>)
    fireEvent.click(screen.getByText('Still open from earlier weeks (1)'))
    expect(screen.queryByText('Secret')).toBeNull()
    expect(screen.getByText('Locked task')).toBeTruthy()
  })
})
