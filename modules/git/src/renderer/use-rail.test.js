import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { renderHook, act, cleanup } from '@testing-library/react'
import { fireEvent } from '@testing-library/react'
import { useRail, useTreeOpen } from './use-rail.js'
import { getGitConfig } from './git-config.js'

describe('useRail', () => {
  beforeEach(() => localStorage.clear())
  afterEach(cleanup)

  it('is open by default and toggle() persists the choice across a remount', () => {
    const a = renderHook(() => useRail('changes'))
    expect(a.result.current.open).toBe(true)
    act(() => a.result.current.toggle())
    expect(a.result.current.open).toBe(false)
    expect(getGitConfig().view.railOpen.changes).toBe(false)
    a.unmount()
    expect(renderHook(() => useRail('changes')).result.current.open).toBe(false)
  })

  it('keeps each kind separate (github-files maps to githubFiles)', () => {
    const a = renderHook(() => useRail('github-files'))
    act(() => a.result.current.toggle())
    expect(getGitConfig().view.railOpen).toEqual({ changes: true, files: true, githubFiles: false })
    expect(renderHook(() => useRail('files')).result.current.open).toBe(true)
  })

  it('Ctrl+] toggles while mounted', () => {
    const a = renderHook(() => useRail('files'))
    act(() => { fireEvent.keyDown(window, { key: ']', ctrlKey: true }) })
    expect(a.result.current.open).toBe(false)
  })

  it('ignores Ctrl+] while a modal dialog is open', () => {
    const modal = document.createElement('div')
    modal.setAttribute('aria-modal', 'true')
    document.body.appendChild(modal)
    const a = renderHook(() => useRail('files'))
    act(() => { fireEvent.keyDown(window, { key: ']', ctrlKey: true }) })
    expect(a.result.current.open).toBe(true)
    modal.remove()
  })
})

describe('useRail only answers for the tab that is shown', () => {
  it('does nothing while it is not active', () => {
    const a = renderHook(() => useRail('files', { active: false }))
    act(() => { fireEvent.keyDown(window, { key: ']', ctrlKey: true }) })
    expect(a.result.current.open).toBe(true)
  })

  it('does nothing while its page is hidden (display: none above it), and works once it shows', () => {
    const box = document.createElement('div')
    box.style.display = 'none'
    document.body.appendChild(box)
    const a = renderHook(() => useRail('files', { rootRef: { current: box } }))
    act(() => { fireEvent.keyDown(window, { key: ']', ctrlKey: true }) })
    expect(a.result.current.open).toBe(true)
    box.style.display = 'block'
    act(() => { fireEvent.keyDown(window, { key: ']', ctrlKey: true }) })
    expect(a.result.current.open).toBe(false)
    box.remove()
  })

  it('one press moves one panel when two tabs are mounted, only one of them shown', () => {
    const shown = document.createElement('div')
    const hidden = document.createElement('div')
    hidden.style.display = 'none'
    document.body.append(shown, hidden)
    const a = renderHook(() => useRail('changes', { rootRef: { current: shown } }))
    const b = renderHook(() => useRail('files', { rootRef: { current: hidden } }))
    act(() => { fireEvent.keyDown(window, { key: ']', ctrlKey: true }) })
    expect(a.result.current.open).toBe(false)
    expect(b.result.current.open).toBe(true)
    shown.remove(); hidden.remove()
  })
})

describe('useTreeOpen', () => {
  beforeEach(() => localStorage.clear())
  afterEach(cleanup)
  const press = key => act(() => { fireEvent.keyDown(window, { key, ctrlKey: true }) })

  it('starts open, and Ctrl+[ toggles it without touching the right-hand panel', () => {
    const tree = renderHook(() => useTreeOpen('files'))
    const rail = renderHook(() => useRail('files'))
    press('[')
    expect(tree.result.current.open).toBe(false)
    expect(rail.result.current.open).toBe(true)
    press(']')
    expect(tree.result.current.open).toBe(false)
    expect(rail.result.current.open).toBe(false)
  })

  it('remembers Local and GitHub separately', () => {
    const a = renderHook(() => useTreeOpen('github-files'))
    act(() => a.result.current.toggle())
    expect(getGitConfig().view.treeOpen).toEqual({ files: true, githubFiles: false })
  })

  it('ignores Ctrl+[ while its tab is hidden', () => {
    const box = document.createElement('div')
    box.style.display = 'none'
    document.body.appendChild(box)
    const a = renderHook(() => useTreeOpen('files', { rootRef: { current: box } }))
    press('[')
    expect(a.result.current.open).toBe(true)
    box.remove()
  })


  it('beside the screen in use, its keys are not taken', () => {
    const pane = document.createElement('div')
    pane.dataset.pane = 'other'
    const root = pane.appendChild(document.createElement('div'))
    document.body.appendChild(pane)
    const rootRef = { current: root }
    const { result } = renderHook(() => [useRail('files', { rootRef }), useTreeOpen('files', { rootRef })])
    const press = () => act(() => { for (const key of ['[', ']']) window.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, cancelable: true })) })
    const before = result.current.map(r => r.open)
    press()
    expect(result.current.map(r => r.open)).toEqual(before)
    pane.dataset.pane = 'current'
    press()
    expect(result.current.map(r => r.open)).toEqual(before.map(o => !o))
    press()
    pane.remove()
  })
})
