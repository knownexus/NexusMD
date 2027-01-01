import React from 'react'
import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { useNewSinceVisit } from './use-new-since-visit.js'

function Banner({ ids, active }) {
  const { count, dismiss } = useNewSinceVisit(new Set(ids), active)
  return <button onClick={dismiss}>{`new ${count}`}</button>
}
afterEach(cleanup)
const shows = (n) => expect(screen.getByRole('button').textContent).toBe(`new ${n}`)

describe('useNewSinceVisit', () => {
  it('keeps the count after the items are marked seen', () => {
    const { rerender } = render(<Banner ids={[1, 2, 3]} active/>)
    rerender(<Banner ids={[]} active/>)
    shows(3)
  })
  it('counts again on each visit', () => {
    const { rerender } = render(<Banner ids={[1, 2, 3]} active/>)
    rerender(<Banner ids={[]} active={false}/>)
    rerender(<Banner ids={[4, 5]} active={false}/>)
    rerender(<Banner ids={[4, 5]} active/>)
    shows(2)
    rerender(<Banner ids={[]} active/>)
    shows(2)
  })
  it('a dismissed banner returns only on a visit with new items', () => {
    const { rerender } = render(<Banner ids={[1]} active/>)
    fireEvent.click(screen.getByRole('button'))
    shows(0)
    rerender(<Banner ids={[]} active={false}/>)
    rerender(<Banner ids={[]} active/>)
    shows(0)
    rerender(<Banner ids={[]} active={false}/>)
    rerender(<Banner ids={[7]} active/>)
    shows(1)
  })
})
