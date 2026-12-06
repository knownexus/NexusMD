import { describe, it, expect } from 'vitest'
import { emptyTabs, openTab, keepTab, switchTab, stepTab, closeTab, patchTab, markGone, tabLabels } from './file-tabs.js'

const paths = s => s.tabs.map(t => t.path)
const tab = (s, p) => s.tabs.find(t => t.path === p)

describe('file tabs', () => {
  it('a temporary tab is replaced by the next temporary open; a kept one is not', () => {
    let s = openTab(emptyTabs(), 'a')
    s = openTab(s, 'b')
    expect(paths(s)).toEqual(['b'])
    expect(tab(s, 'b').temporary).toBe(true)
    s = keepTab(s, 'b')
    s = openTab(s, 'c')
    expect(paths(s)).toEqual(['b', 'c'])
    expect(tab(s, 'c').temporary).toBe(true)
    expect(s.current).toBe('c')
  })

  it('reopening an open path neither adds nor reorders it, and only keepTab keeps', () => {
    let s = openTab(emptyTabs(), 'a', { temporary: false })
    s = openTab(s, 'b')
    s = openTab(s, 'a')
    expect(paths(s)).toEqual(['a', 'b'])
    expect(s.current).toBe('a')
    s = openTab(s, 'b', { temporary: false })
    expect(tab(s, 'b').temporary).toBe(true)
  })

  it('a new tab goes to the right of the current one', () => {
    let s = emptyTabs()
    for (const p of ['a', 'b', 'c']) s = openTab(s, p, { temporary: false })
    s = switchTab(s, 'a')
    s = openTab(s, 'd', { temporary: false })
    expect(paths(s)).toEqual(['a', 'd', 'b', 'c'])
  })

  it('closing the current tab shows its right neighbour, else the left, else nothing', () => {
    let s = emptyTabs()
    for (const p of ['a', 'b', 'c']) s = openTab(s, p, { temporary: false })
    s = switchTab(s, 'b')
    s = closeTab(s, 'b')
    expect(s.current).toBe('c')
    s = closeTab(s, 'c')
    expect(s.current).toBe('a')
    s = closeTab(s, 'a')
    expect(s.current).toBeNull()
    expect(paths(s)).toEqual([])
  })

  it('closing another tab leaves the current one', () => {
    let s = emptyTabs()
    for (const p of ['a', 'b']) s = openTab(s, p, { temporary: false })
    expect(closeTab(s, 'a').current).toBe('b')
  })

  it('over the limit the least recently used kept tab that is not current goes', () => {
    let s = emptyTabs()
    for (const p of ['a', 'b', 'c']) s = openTab(s, p, { temporary: false, limit: 3 })
    s = switchTab(s, 'a')
    s = switchTab(s, 'c')
    s = openTab(s, 'd', { temporary: false, limit: 3 })
    expect(paths(s).sort()).toEqual(['a', 'c', 'd'])
  })

  it('stepTab wraps both ways', () => {
    let s = emptyTabs()
    for (const p of ['a', 'b', 'c']) s = openTab(s, p, { temporary: false })
    expect(stepTab(s, 1).current).toBe('a')
    expect(stepTab(switchTab(s, 'a'), -1).current).toBe('c')
  })

  it('patchTab changes one tab; a replaced temporary tab starts afresh', () => {
    let s = openTab(emptyTabs(), 'a', { view: 'diff' })
    s = patchTab(s, 'a', { scrollTop: 300, find: { open: true, query: 'x', matchCase: false } })
    expect(tab(s, 'a')).toMatchObject({ view: 'diff', scrollTop: 300, find: { query: 'x' } })
    s = openTab(s, 'b')
    expect(tab(s, 'b')).toMatchObject({ scrollTop: 0, find: null, jump: null, view: null })
  })

  it('markGone flags only the paths that left the list', () => {
    let s = emptyTabs()
    for (const p of ['a', 'b']) s = openTab(s, p, { temporary: false })
    s = markGone(s, new Set(['a']))
    expect([tab(s, 'a').gone, tab(s, 'b').gone]).toEqual([false, true])
    expect(tab(markGone(s, new Set(['a', 'b'])), 'b').gone).toBe(false)
  })

  it('labels name the folder when two tabs share a name', () => {
    let s = emptyTabs()
    for (const p of ['src/a.js', 'test/a.js', 'b.js']) s = openTab(s, p, { temporary: false })
    expect(Object.fromEntries(tabLabels(s.tabs))).toEqual({ 'src/a.js': 'a.js — src/', 'test/a.js': 'a.js — test/', 'b.js': 'b.js' })
  })
})
