import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useRecordRemotes } from './use-record-remotes.js'
import { getGitConfig, setGitConfig } from './git-config.js'

beforeEach(() => localStorage.clear())

describe('useRecordRemotes', () => {
  it('records each registered repository\'s remote by name, normalised, in the synced settings', async () => {
    setGitConfig({ repos: [{ name: 'A', path: '/a' }, { name: 'B', path: '/b' }], remotes: { Other: 'github.com/o/other' } })
    const adapter = { origins: vi.fn(async paths => paths.map(path => ({ path, remote: path === '/a' ? 'git@github.com:o/a.git' : '' }))) }
    renderHook(() => useRecordRemotes(adapter, getGitConfig().repos))
    await waitFor(() => expect(getGitConfig().remotes).toEqual({ Other: 'github.com/o/other', A: 'github.com/o/a' }))
    expect(adapter.origins).toHaveBeenCalledWith(['/a', '/b'])
  })

  it('writes nothing when the remotes are already recorded', async () => {
    setGitConfig({ repos: [{ name: 'A', path: '/a' }], remotes: { A: 'github.com/o/a' } })
    const adapter = { origins: vi.fn(async () => [{ path: '/a', remote: 'https://github.com/o/a' }]) }
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    renderHook(() => useRecordRemotes(adapter, getGitConfig().repos))
    await waitFor(() => expect(adapter.origins).toHaveBeenCalled())
    await new Promise(r => setTimeout(r, 0))
    expect(setItem).not.toHaveBeenCalled()
    setItem.mockRestore()
  })
})
