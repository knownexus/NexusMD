import { describe, it, expect } from 'vitest'
import { openTab, closeTab, moveTab, stepTab, dropTabs, restoreTabs, savedTabs } from './tabs.js'

const known = id => ['a', 'b', 'c', 'settings'].includes(id)
const s = (open, current, shown = [current]) => ({ open, current, shown })

describe('screen tabs', () => {
  it('opens at the end, and only switches when already open', () => {
    expect(openTab(s(['a'], 'a'), 'b')).toEqual(s(['a', 'b'], 'b', ['a', 'b']))
    expect(openTab(s(['a', 'b'], 'b', ['a', 'b']), 'a')).toEqual(s(['a', 'b'], 'a', ['a', 'b']))
  })
  it('returns the same state when nothing changes', () => {
    const st = s(['a', 'b'], 'a')
    expect(openTab(st, 'a')).toBe(st)
    expect(moveTab(st, 'a', 0)).toBe(st)
    expect(moveTab(st, 'x', 0)).toBe(st)
    expect(closeTab(st, 'x', 'a')).toBe(st)
    expect(dropTabs(st, ['c'], 'a')).toBe(st)
    const one = s(['a'], 'a')
    expect(stepTab(one, 1)).toBe(one)
  })
  it('closing the current tab shows its right neighbour, else its left', () => {
    expect(closeTab(s(['a', 'b', 'c'], 'b', ['b']), 'b', 'a')).toEqual(s(['a', 'c'], 'c', ['c']))
    expect(closeTab(s(['a', 'b'], 'b', ['a', 'b']), 'b', 'a')).toEqual(s(['a'], 'a', ['a']))
  })
  it('closing another tab stays put and unmounts it', () =>
    expect(closeTab(s(['a', 'b'], 'a', ['a', 'b']), 'b', 'a')).toEqual(s(['a'], 'a', ['a'])))
  it('closing the last tab opens the fallback', () =>
    expect(closeTab(s(['b'], 'b'), 'b', 'a')).toEqual(s(['a'], 'a')))
  it('reordering leaves the mount order alone', () =>
    expect(moveTab(s(['a', 'b', 'c'], 'a', ['a', 'b', 'c']), 'c', 0)).toEqual(s(['c', 'a', 'b'], 'a', ['a', 'b', 'c'])))
  it('steps through the strip and wraps', () => {
    expect(stepTab(s(['a', 'b'], 'b', ['b']), 1).current).toBe('a')
    expect(stepTab(s(['a', 'b'], 'a', ['a']), -1).current).toBe('b')
  })
  it('drops switched-off screens, moving off the current one', () => {
    expect(dropTabs(s(['a', 'b', 'c'], 'b', ['b', 'c']), ['b'], 'a')).toEqual(s(['a', 'c'], 'c', ['c']))
    expect(dropTabs(s(['a', 'b', 'c'], 'b', ['b', 'c']), ['b', 'c'], 'a')).toEqual(s(['a'], 'a', ['a']))
    expect(dropTabs(s(['b'], 'b'), ['b'], 'settings')).toEqual(s(['settings'], 'settings'))
  })
  it('restores saved tabs, mounting only the current one', () =>
    expect(restoreTabs({ open: ['a', 'b'], current: 'b' }, { first: 'a', known })).toEqual(s(['a', 'b'], 'b')))
  it('a launch link wins and keeps the saved tabs', () =>
    expect(restoreTabs({ open: ['a'], current: 'a' }, { launch: 'c', first: 'a', known })).toEqual(s(['a', 'c'], 'c')))
  it('a launch link with nothing saved opens alone', () =>
    expect(restoreTabs(null, { launch: 'c', first: 'a', known })).toEqual(s(['c'], 'c')))
  it('drops unknown and repeated screens', () =>
    expect(restoreTabs({ open: ['x', 'b', 'b'], current: 'x' }, { first: 'a', known })).toEqual(s(['b'], 'b')))
  it.each([null, 7, 'x', [], {}, { open: 'a' }, { open: [null] }])('starts on the first screen from %j', saved =>
    expect(restoreTabs(saved, { first: 'a', known })).toEqual(s(['a'], 'a')))
  it('saves the strip and the current tab only', () =>
    expect(savedTabs(s(['a', 'b'], 'b', ['a', 'b']))).toEqual({ open: ['a', 'b'], current: 'b' }))
})
