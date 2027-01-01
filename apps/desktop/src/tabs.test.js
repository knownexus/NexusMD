import { describe, it, expect } from 'vitest'
import {
  openTab, closeTab, moveTab, stepTab, dropTabs, restoreTabs, savedTabs, openBeside, toggleSplit, closePane, setRatio, visiblePanes, leftWidth,
} from './tabs.js'

const known = id => ['a', 'b', 'c', 'settings'].includes(id)
const s = (open, current, shown = [current]) => ({ open, current, shown, panes: null, ratio: 0.5 })

describe('screen tabs', () => {
  it('opens at the end, and only switches when already open', () => {
    expect(openTab(s(['a'], 'a'), 'b')).toMatchObject(s(['a', 'b'], 'b', ['a', 'b']))
    expect(openTab(s(['a', 'b'], 'b', ['a', 'b']), 'a')).toMatchObject(s(['a', 'b'], 'a', ['a', 'b']))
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
    expect(closeTab(s(['a', 'b', 'c'], 'b', ['b']), 'b', 'a')).toMatchObject(s(['a', 'c'], 'c', ['c']))
    expect(closeTab(s(['a', 'b'], 'b', ['a', 'b']), 'b', 'a')).toMatchObject(s(['a'], 'a', ['a']))
  })
  it('closing another tab stays put and unmounts it', () =>
    expect(closeTab(s(['a', 'b'], 'a', ['a', 'b']), 'b', 'a')).toMatchObject(s(['a'], 'a', ['a'])))
  it('closing the last tab opens the fallback', () =>
    expect(closeTab(s(['b'], 'b'), 'b', 'a')).toMatchObject(s(['a'], 'a')))
  it('reordering leaves the mount order alone', () =>
    expect(moveTab(s(['a', 'b', 'c'], 'a', ['a', 'b', 'c']), 'c', 0)).toMatchObject(s(['c', 'a', 'b'], 'a', ['a', 'b', 'c'])))
  it('steps through the strip and wraps', () => {
    expect(stepTab(s(['a', 'b'], 'b', ['b']), 1).current).toBe('a')
    expect(stepTab(s(['a', 'b'], 'a', ['a']), -1).current).toBe('b')
  })
  it('drops switched-off screens, moving off the current one', () => {
    expect(dropTabs(s(['a', 'b', 'c'], 'b', ['b', 'c']), ['b'], 'a')).toMatchObject(s(['a', 'c'], 'c', ['c']))
    expect(dropTabs(s(['a', 'b', 'c'], 'b', ['b', 'c']), ['b', 'c'], 'a')).toMatchObject(s(['a'], 'a', ['a']))
    expect(dropTabs(s(['b'], 'b'), ['b'], 'settings')).toMatchObject(s(['settings'], 'settings'))
  })
  it('restores saved tabs, mounting only the current one', () =>
    expect(restoreTabs({ open: ['a', 'b'], current: 'b' }, { first: 'a', known })).toMatchObject(s(['a', 'b'], 'b')))
  it('a launch link wins and keeps the saved tabs', () =>
    expect(restoreTabs({ open: ['a'], current: 'a' }, { launch: 'c', first: 'a', known })).toMatchObject(s(['a', 'c'], 'c')))
  it('a launch link with nothing saved opens alone', () =>
    expect(restoreTabs(null, { launch: 'c', first: 'a', known })).toMatchObject(s(['c'], 'c')))
  it('drops unknown and repeated screens', () =>
    expect(restoreTabs({ open: ['x', 'b', 'b'], current: 'x' }, { first: 'a', known })).toMatchObject(s(['b'], 'b')))
  it.each([null, 7, 'x', [], {}, { open: 'a' }, { open: [null] }])('starts on the first screen from %j', saved =>
    expect(restoreTabs(saved, { first: 'a', known })).toMatchObject(s(['a'], 'a')))
  it('saves the strip, the current tab and the split only', () =>
    expect(savedTabs(s(['a', 'b'], 'b', ['a', 'b']))).toEqual({ open: ['a', 'b'], current: 'b', panes: null, ratio: 0.5 }))
})

describe('side by side', () => {
  const split = (open, panes, current, extra) => ({ open, panes, current, shown: panes, ratio: 0.5, recent: [current], ...extra })
  const look = st => [st.panes, st.current]

  it('opens a tab beside the one in use', () =>
    expect(look(openBeside(openTab(s(['a'], 'a'), 'b'), 'a'))).toEqual([['b', 'a'], 'a']))
  it('beside an open split replaces the right pane, or swaps', () => {
    const st = split(['a', 'b', 'c'], ['a', 'b'], 'a')
    expect(look(openBeside(st, 'c'))).toEqual([['a', 'c'], 'c'])
    expect(look(openBeside(st, 'a'))).toEqual([['b', 'a'], 'a'])
  })
  it('a picked screen changes the pane in use; one on show only takes over', () => {
    const st = split(['a', 'b', 'c'], ['a', 'b'], 'b')
    expect(look(openTab(st, 'c'))).toEqual([['a', 'c'], 'c'])
    expect(look(openTab(st, 'a'))).toEqual([['a', 'b'], 'a'])
  })
  it('toggling uses the most recent other tab and stays put', () => {
    const st = openTab(openTab(openTab(s(['a', 'b', 'c'], 'a'), 'c'), 'b'), 'a')
    expect(look(toggleSplit(st))).toEqual([['a', 'b'], 'a'])
    expect(look(toggleSplit(toggleSplit(st)))).toEqual([null, 'a'])
  })
  it('one tab cannot split', () => { const st = s(['a'], 'a'); expect(toggleSplit(st)).toBe(st); expect(openBeside(st, 'a')).toBe(st) })
  it('closing a pane keeps its tab; closing its tab ends the split', () => {
    const st = split(['a', 'b', 'c'], ['a', 'b'], 'b')
    expect(closePane(st, 'b')).toMatchObject({ open: ['a', 'b', 'c'], panes: null, current: 'a', shown: ['a', 'b'] })
    expect(closeTab(st, 'b', 'a')).toMatchObject({ open: ['a', 'c'], panes: null, current: 'a', shown: ['a'] })
    expect(closeTab(st, 'c', 'a').panes).toEqual(['a', 'b'])
  })
  it('shows both only when there is room', () => {
    const st = split(['a', 'b'], ['a', 'b'], 'b')
    expect([visiblePanes(st, 806), visiblePanes(st, 805), visiblePanes(st, 0)]).toEqual([['a', 'b'], ['b'], ['a', 'b']])
  })
  it('keeps both panes at their minimum', () =>
    expect([leftWidth(0.5, 1006), leftWidth(0.1, 1006), leftWidth(0.9, 1006)]).toEqual([500, 400, 600]))
  it('restores the split, mounting both', () =>
    expect(restoreTabs({ open: ['a', 'b'], current: 'b', panes: ['a', 'b'], ratio: 0.3 }, { first: 'a', known }))
      .toMatchObject({ panes: ['a', 'b'], current: 'b', shown: ['a', 'b'], ratio: 0.3 }))
  it('a launch link takes the pane that was in use', () =>
    expect(look(restoreTabs({ open: ['a', 'b'], current: 'b', panes: ['a', 'b'] }, { launch: 'c', first: 'a', known }))).toEqual([['a', 'c'], 'c']))
  it.each([[['a', 'a']], [['a', 'x']], [['a']], ['ab'], [['b', 'c']]])('drops unusable panes %j', panes =>
    expect(look(restoreTabs({ open: ['a', 'b', 'c'], current: 'a', panes }, { first: 'a', known }))).toEqual([null, 'a']))
  it.each([5, -1, 'x', null])('a ratio of %j does not break the start', ratio =>
    expect(restoreTabs({ open: ['a'], current: 'a', ratio }, { first: 'a', known }).ratio).toSatisfy(r => r >= 0.1 && r <= 0.9))
  it('the ratio stays in range and ignores nonsense', () => {
    const st = s(['a'], 'a')
    expect([setRatio(st, 0.3).ratio, setRatio(st, 7).ratio, setRatio(st, -1).ratio]).toEqual([0.3, 0.9, 0.1])
    expect(setRatio(st, NaN)).toBe(st)
    expect(setRatio(st, 0.5)).toBe(st)
  })
  it('a switched-off app in a pane ends the split', () => {
    expect(look(dropTabs(split(['a', 'b', 'c'], ['a', 'b'], 'b'), ['b'], 'c'))).toEqual([null, 'a'])
    expect(look(dropTabs(split(['a', 'b', 'c'], ['a', 'b'], 'b'), ['a', 'b'], 'c'))).toEqual([null, 'c'])
  })
})
