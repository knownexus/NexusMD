import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'

const reported = vi.fn()
vi.mock('@nexusmd/core', async importOriginal => ({ ...(await importOriginal()), reportRenderError: (...a) => reported(...a) }))
import { createPortal } from 'react-dom'
import { InHeader } from '@nexusmd/ui'
import { ScreenFrame } from './screen-frame.jsx'

let headerHost
beforeEach(() => { headerHost = document.createElement('div'); document.body.appendChild(headerHost); reported.mockClear() })
afterEach(() => { cleanup(); headerHost.remove(); vi.restoreAllMocks() })

const Two = ({ current, a = null, b = null }) => (
  <>
    <ScreenFrame id="a" mod="app-a" place={current === 'a' ? 'only' : null} headerHost={headerHost}>{a}</ScreenFrame>
    <ScreenFrame id="b" mod="app-b" place={current === 'b' ? 'only' : null} headerHost={headerHost} fullBleed>{b}</ScreenFrame>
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
    expect(input.closest('.pane-head').style.display).toBe('none')
    expect(screen.getByText('B actions').closest('.pane-head').style.display).toBe('')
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

describe('ScreenFrame beside another', () => {
  const Split = ({ inUse, onUse = () => {}, onClosePane = () => {}, a = null, b = null }) => (
    <>
      <ScreenFrame id="a" place="right" inUse={inUse === 'a'} headerHost={headerHost} header={<h1>Right one</h1>} onUse={onUse} onClosePane={onClosePane}>{a}</ScreenFrame>
      <ScreenFrame id="b" place="left" width={420} inUse={inUse === 'b'} headerHost={headerHost} header={<h1>Left one</h1>} onUse={onUse} onClosePane={onClosePane}>{b}</ScreenFrame>
      <ScreenFrame id="c" place={null} inUse={false} headerHost={headerHost} header={<h1>Hidden one</h1>}>c</ScreenFrame>
    </>
  )
  const cell = text => screen.getByText(text).closest('.pane-head')
  it('places each body and its header the same way, whatever their order in the page', () => {
    render(<Split inUse="a"/>)
    expect([frame('b').style.order, frame('b').style.flex, cell('Left one').style.order, cell('Left one').style.flex]).toEqual(['1', '0 0 420px', '1', '0 0 420px'])
    expect([frame('a').style.order, cell('Right one').style.order]).toEqual(['3', '3'])
    expect(screen.queryByText('Hidden one')).toBeNull()
    expect([frame('a').dataset.pane, frame('b').dataset.pane, frame('c').dataset.pane]).toEqual(['current', 'other', undefined])
  })
  it('using anything in a pane, its header or a dialog it opened puts it in use', () => {
    const onUse = vi.fn()
    const Dialog = () => createPortal(<button>In a dialog</button>, document.body)
    render(<Split inUse="a" onUse={onUse} b={<><input aria-label="typed"/><InHeader><button>Action</button></InHeader><Dialog/></>}/>)
    for (const act of [
      () => fireEvent.pointerDown(frame('b')),
      () => fireEvent.pointerDown(cell('Left one')),
      () => screen.getByLabelText('typed').focus(),
      () => fireEvent.pointerDown(screen.getByText('Action')),
      () => fireEvent.pointerDown(screen.getByText('In a dialog')),
    ]) {
      onUse.mockClear()
      act()
      expect(new Set(onUse.mock.calls.flat())).toEqual(new Set(['b']))
    }
    onUse.mockClear()
    fireEvent.pointerDown(frame('a'))
    expect(onUse).not.toHaveBeenCalled()
  })
  it('a click into a page shown in a pane puts it in use, though only the window losing focus tells of it', () => {
    const onUse = vi.fn()
    render(<Split inUse="a" onUse={onUse} b={<iframe title="page"/>}/>)
    const active = vi.spyOn(document, 'activeElement', 'get')
    active.mockReturnValue(document.body)
    fireEvent.blur(window) // another program
    expect(onUse).not.toHaveBeenCalled()
    active.mockReturnValue(screen.getByTitle('page'))
    fireEvent.blur(window)
    expect(onUse.mock.calls).toEqual([['b']])
  })
  it('its header closes the pane', () => {
    const onClosePane = vi.fn(), onUse = vi.fn()
    render(<Split inUse="a" onClosePane={onClosePane} onUse={onUse}/>)
    fireEvent.click(screen.getByRole('button', { name: 'Close the left pane' }))
    expect(onClosePane).toHaveBeenCalledWith('b')
  })
})
