import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'

const reported = vi.fn()
vi.mock('@nexusmd/core', async importOriginal => ({ ...(await importOriginal()), reportRenderError: (...a) => reported(...a) }))
import { InHeader } from '@nexusmd/ui'
import { ScreenFrame } from './screen-frame.jsx'

let headerHost
beforeEach(() => { headerHost = document.createElement('div'); document.body.appendChild(headerHost); reported.mockClear() })
afterEach(() => { cleanup(); headerHost.remove(); vi.restoreAllMocks() })

const Two = ({ current, a = null, b = null }) => (
  <>
    <ScreenFrame id="a" mod="app-a" current={current === 'a'} headerHost={headerHost}>{a}</ScreenFrame>
    <ScreenFrame id="b" mod="app-b" current={current === 'b'} headerHost={headerHost} fullBleed>{b}</ScreenFrame>
  </>
)
const frame = id => document.querySelector(`[data-screen="${id}"]`)

describe('ScreenFrame', () => {
  it('a hidden screen is not displayed but stays mounted', () => {
    const { rerender } = render(<Two current="a" a={<input aria-label="typed"/>}/>)
    const input = screen.getByLabelText('typed')
    fireEvent.change(input, { target: { value: 'kept' } })
    rerender(<Two current="b" a={<input aria-label="typed"/>}/>)
    expect(frame('a').style.display).toBe('none')
    expect(frame('b').style.display).toBe('flex')
    rerender(<Two current="a" a={<input aria-label="typed"/>}/>)
    expect(frame('a').style.display).toBe('flex')
    expect(screen.getByLabelText('typed')).toBe(input)
    expect(input.value).toBe('kept')
  })
  it('a page that lays itself out fills the frame; others scroll in their own', () => {
    render(<Two current="a"/>)
    expect([frame('a').style.overflow, frame('a').style.padding]).toEqual(['auto', '18px'])
    expect([frame('b').style.overflow, frame('b').style.padding]).toEqual(['hidden', '0px'])
  })
  it('text typed into a header control survives hiding', () => {
    const a = <InHeader><input aria-label="search"/></InHeader>
    const { rerender } = render(<Two current="a" a={a} b={<InHeader><b>B actions</b></InHeader>}/>)
    const input = screen.getByLabelText('search')
    expect(headerHost.contains(input)).toBe(true)
    fireEvent.change(input, { target: { value: 'kept' } })
    rerender(<Two current="b" a={a} b={<InHeader><b>B actions</b></InHeader>}/>)
    expect(input.closest('.topbar-slot').style.display).toBe('none')
    expect(screen.getByText('B actions').closest('.topbar-slot').style.display).toBe('')
    rerender(<Two current="a" a={a}/>)
    expect(screen.getByLabelText('search')).toBe(input)
    expect(input.value).toBe('kept')
  })
  it('a crash shows Try again in its own frame, and its neighbour still works', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let broken = true
    const Bad = () => { if (broken) throw new Error('boom'); return <p>fine now</p> }
    render(<Two current="a" a={<Bad/>} b={<input aria-label="neighbour"/>}/>)
    expect(frame('a').textContent).toContain('boom')
    expect(frame('b').contains(screen.getByLabelText('neighbour'))).toBe(true)
    broken = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(frame('a').textContent).toBe('fine now')
  })
  it('a crash is filed under the app that threw, not the one in use', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const Bad = () => { throw new Error('boom') }
    render(<Two current="a" b={<Bad/>}/>)
    expect(reported).toHaveBeenCalledWith(expect.objectContaining({ message: 'boom' }), expect.any(String), 'app-b')
  })
})
