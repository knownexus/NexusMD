// Two screens open at once can hold the same saved choice; a change in one must show in the other.
import React from 'react'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { usePersisted } from './app-components.jsx'
import { NexusDataProvider } from './data-context.jsx'
import { usePersistedState, getProfileKey } from '../../shell-sdk/src/index.js'

const pushPref = vi.fn()
const wrap = ui => <NexusDataProvider value={{ storage: window.localStorage, getProfileKey, pushPref }}>{ui}</NexusDataProvider>
function Ui({ sync = false }) {
  const [n, setN] = usePersisted('nexusmd.test.n', 0, { sync })
  return <button onClick={() => setN(n + 1)}>{`ui ${n}`}</button>
}
function Sdk() {
  const [n, setN] = usePersistedState('nexusmd.test.n', 0)
  return <button onClick={() => setN(n + 1)}>{`sdk ${n}`}</button>
}
function Tags() {
  const [tags, setTags] = usePersisted('nexusmd.test.tags', () => new Set())
  return <button onClick={() => setTags(new Set([...tags, 'x']))}>{`tags ${tags instanceof Set ? tags.size : 'not a set'}`}</button>
}

beforeEach(() => { cleanup(); localStorage.clear(); pushPref.mockClear() })

describe('usePersisted between open screens', () => {
  it('a change in one shows in the other, written once', () => {
    render(wrap(<><Ui /><Ui /></>))
    const set = vi.spyOn(Storage.prototype, 'setItem')
    fireEvent.click(screen.getAllByText('ui 0')[0])
    expect(screen.getAllByText('ui 1')).toHaveLength(2)
    expect(set).toHaveBeenCalledTimes(1)
    set.mockRestore()
  })
  it('a shell-sdk hook and a ui hook on the same key agree', () => {
    render(wrap(<><Ui /><Sdk /></>))
    fireEvent.click(screen.getByText('ui 0'))
    fireEvent.click(screen.getByText('sdk 1'))
    expect(screen.getByText('ui 2')).toBeTruthy()
  })
  it('keeps a Set a Set', () => {
    render(wrap(<><Tags /><Tags /></>))
    fireEvent.click(screen.getAllByText('tags 0')[0])
    expect(screen.getAllByText('tags 1')).toHaveLength(2)
  })
  it('sends a synced choice once, from the screen that changed it', () => {
    render(wrap(<><Ui sync /><Ui sync /></>))
    pushPref.mockClear()
    fireEvent.click(screen.getAllByText('ui 0')[0])
    expect(pushPref).toHaveBeenCalledTimes(1)
  })
})
