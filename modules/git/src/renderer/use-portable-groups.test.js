import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook } from '@testing-library/react'
import { usePortableGroups } from './use-portable-groups.js'
import { getGitConfig, setGitConfig } from './git-config.js'

beforeEach(() => localStorage.clear())

const snapshot = { worktrees: [{ repo: 'A', repoRoot: 'C:/repos/A', path: 'C:/repos/A/feature' }], branches: [] }

describe('usePortableGroups', () => {
  it('rewrites a legacy worktree path from this machine once a fresh snapshot is in', () => {
    setGitConfig({ groups: [{ name: 'G', repos: [], worktrees: ['C:/repos/A/feature', '/other/machine/wt'], branches: [] }] })
    const { rerender } = renderHook(({ s, stale }) => usePortableGroups(s, stale), { initialProps: { s: snapshot, stale: true } })
    // A snapshot kept from an earlier run may name worktrees that are gone: wait for a fresh one.
    expect(getGitConfig().groups[0].worktrees[0]).toBe('C:/repos/A/feature')
    rerender({ s: snapshot, stale: false })
    expect(getGitConfig().groups[0].worktrees).toEqual([{ repo: 'A', path: 'feature' }, '/other/machine/wt'])
  })

  it('writes nothing when every entry is already portable', () => {
    setGitConfig({ groups: [{ name: 'G', repos: [], worktrees: [{ repo: 'A', path: 'feature' }], branches: [] }] })
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    renderHook(() => usePortableGroups(snapshot, false))
    expect(setItem).not.toHaveBeenCalled()
    setItem.mockRestore()
  })
})
