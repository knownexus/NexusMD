import React from 'react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { TabStrip } from './tab-strip.jsx'

afterEach(cleanup)
const TABS = [{ id: 'a', label: 'Dashboard', icon: 'dashboard' }, { id: 'b', label: 'Documents', icon: 'doc' }, { id: 'c', label: 'Git', icon: 'branch' }]
function setup(props = {}) {
  const on = { onSelect: vi.fn(), onClose: vi.fn(), onMove: vi.fn() }
  const ui = (over = {}) => <TabStrip tabs={TABS} current="b" canClose {...on} {...props} {...over}/>
  const r = render(ui())
  return { ...on, show: over => r.rerender(ui(over)) }
}
const tab = name => screen.getByRole('tab', { name })

describe('TabStrip', () => {
  it('lists the open screens and marks the current one', () => {
    setup({ end: <button>Window</button> })
    expect(screen.getByRole('tablist', { name: 'Open screens' })).toBeTruthy()
    expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual(['Dashboard', 'Documents', 'Git'])
    expect(screen.getAllByRole('tab').map(t => t.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false'])
    expect(screen.getByRole('button', { name: 'Window' })).toBeTruthy()
  })
  it('a click selects, × and a middle-click close', () => {
    const { onSelect, onClose } = setup()
    fireEvent.click(tab('Git'))
    expect(onSelect).toHaveBeenCalledWith('c')
    fireEvent.click(screen.getByRole('button', { name: 'Close Git' }))
    expect(onClose).toHaveBeenLastCalledWith('c')
    fireEvent(tab('Dashboard'), new MouseEvent('auxclick', { bubbles: true, button: 1 }))
    expect(onClose).toHaveBeenLastCalledWith('a')
    fireEvent(tab('Dashboard'), new MouseEvent('auxclick', { bubbles: true, button: 2 }))
    expect(onClose).toHaveBeenCalledTimes(2)
    expect(onSelect).toHaveBeenCalledTimes(1)
  })
  it('the last tab that cannot close has no ×, and ignores Delete and a middle-click', () => {
    const { onClose } = setup({ tabs: [TABS[0]], current: 'a', canClose: false })
    expect(screen.queryByRole('button', { name: /^Close/ })).toBeNull()
    fireEvent.keyDown(tab('Dashboard'), { key: 'Delete' })
    fireEvent(tab('Dashboard'), new MouseEvent('auxclick', { bubbles: true, button: 1 }))
    expect(onClose).not.toHaveBeenCalled()
  })
  it('dragging a tab onto another moves it there', () => {
    const { onMove } = setup()
    const dataTransfer = { effectAllowed: '', setData: () => {} }
    fireEvent.dragStart(tab('Dashboard'), { dataTransfer })
    fireEvent.dragOver(tab('Git'), { dataTransfer })
    fireEvent.drop(tab('Git'), { dataTransfer })
    expect(onMove).toHaveBeenCalledWith('a', 2)
  })
  it('something else dragged over the strip is left alone', () => {
    const { onMove } = setup()
    expect(fireEvent.dragOver(tab('Git'), { dataTransfer: {} })).toBe(true)
    fireEvent.drop(tab('Git'), { dataTransfer: {} })
    expect(onMove).not.toHaveBeenCalled()
  })
  it('arrow keys, Home and End move focus, and only the current tab is in the Tab order', () => {
    const { onSelect } = setup()
    expect(screen.getAllByRole('tab').map(t => t.tabIndex)).toEqual([-1, 0, -1])
    tab('Documents').focus()
    const press = key => fireEvent.keyDown(document.activeElement, { key })
    press('ArrowRight'); expect(document.activeElement).toBe(tab('Git'))
    press('ArrowRight'); expect(document.activeElement).toBe(tab('Dashboard'))
    press('ArrowLeft'); expect(document.activeElement).toBe(tab('Git'))
    press('Home'); expect(document.activeElement).toBe(tab('Dashboard'))
    press('End'); expect(document.activeElement).toBe(tab('Git'))
    expect(onSelect).not.toHaveBeenCalled()
  })
  it('Delete closes the focused tab, and focus goes to the current one', () => {
    const { onClose, show } = setup()
    tab('Git').focus()
    fireEvent.keyDown(tab('Git'), { key: 'Delete' })
    expect(onClose).toHaveBeenCalledWith('c')
    show({ tabs: TABS.slice(0, 2) })
    expect(document.activeElement).toBe(tab('Documents'))
  })
  it('the wheel moves a full strip sideways', () => {
    setup()
    const list = screen.getByRole('tablist')
    fireEvent.wheel(list, { deltaY: 40 })
    expect(list.scrollLeft).toBe(40)
  })

  it('marks the screen on show beside the current one', () => {
    setup({ shown: ['a', 'b'] })
    expect(screen.getAllByRole('tab').map(t => t.parentElement.dataset.shown)).toEqual(['true', undefined, undefined])
    expect(screen.getAllByRole('tab').map(t => t.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false'])
  })

  it('a right-click asks for the menu of that tab, at the pointer or below the tab for the menu key', () => {
    const onMenu = vi.fn()
    setup({ onMenu })
    expect(fireEvent.contextMenu(tab('Git'), { clientX: 30, clientY: 12 })).toBe(false)
    expect(onMenu).toHaveBeenLastCalledWith('c', { x: 30, y: 12, from: tab('Git') })
    tab('Git').getBoundingClientRect = () => ({ left: 200, bottom: 38 })
    fireEvent.contextMenu(tab('Git'), { clientX: 0, clientY: 0 })
    expect(onMenu).toHaveBeenLastCalledWith('c', { x: 200, y: 38, from: tab('Git') })
  })
  it('says which tab is being dragged, and when that ends', () => {
    const onDragTab = vi.fn()
    setup({ onDragTab })
    const dataTransfer = { setData() {}, types: [] }
    fireEvent.dragStart(tab('Git'), { dataTransfer })
    fireEvent.dragEnd(tab('Git'), { dataTransfer })
    expect(onDragTab.mock.calls).toEqual([['c'], [null]])
  })
})
