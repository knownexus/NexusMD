import { describe, it, expect, vi } from 'vitest'
import {
  ALL_PROJECTS, findGroup, groupIncludesWorktree, groupIncludesBranch, scopeSnapshot, changeCount,
  uniqueName, groupNameError, renameGroup, duplicateGroup, deleteGroup, registerRepo, unregisterRepo,
  unregisteredGroupRepos, locateRepo, normaliseRemote, recordRemotes,
  worktreeEntry, entryMatchesWorktree, portableGroups,
} from './groups.js'

const tree = (repo, path, branch, changes = []) => ({ repo, repoRoot: `C:/repos/${repo}`, path, branch, rebasingBranch: null, changes })
const snapshot = {
  worktrees: [
    tree('A', 'C:/repos/A', 'main', [{ path: 'x', area: 'unstaged' }, { path: 'x', area: 'staged' }, { path: 'u', area: 'untracked' }]),
    tree('A', 'C:/repos/A/feature', 'feature/qr', [{ path: 'y', area: 'unstaged' }]),
    tree('B', 'C:/repos/B', 'main', [{ path: 'z', area: 'unstaged' }]),
  ],
  branches: [
    { repo: 'A', ref: 'refs/heads/main', id: 'b:A:refs/heads/main' },
    { repo: 'A', ref: 'refs/heads/feature/qr', id: 'b:A:refs/heads/feature/qr' },
    { repo: 'B', ref: 'refs/heads/parked', id: 'b:B:refs/heads/parked' },
  ],
}
const group = { name: 'QR', repos: [], worktrees: ['C:/repos/B'], branches: [{ repo: 'A', ref: 'refs/heads/feature/qr' }, { repo: 'B', ref: 'refs/heads/parked' }] }
const config = { version: 1, repos: [{ name: 'A', path: 'C:/repos/A' }, { name: 'B', path: 'C:/repos/B' }], groups: [group], roots: null, view: {} }

describe('group membership', () => {
  it('matches whole repos, fixed worktree paths and branches that follow their checkout', () => {
    expect(groupIncludesWorktree(null, snapshot.worktrees[0])).toBe(true)
    expect(snapshot.worktrees.map(t => groupIncludesWorktree(group, t))).toEqual([false, true, true])
    expect(groupIncludesWorktree({ ...group, repos: ['A'] }, snapshot.worktrees[0])).toBe(true)
    expect(groupIncludesBranch(group, snapshot.branches[2])).toBe(true)
    expect(groupIncludesBranch(null, snapshot.branches[2])).toBe(false)
  })

  it('scopes a snapshot and lists only branch members that are not checked out', () => {
    const s = scopeSnapshot(snapshot, group)
    expect(s.worktrees.map(t => t.path)).toEqual(['C:/repos/A/feature', 'C:/repos/B'])
    expect(s.inactiveBranches.map(b => b.id)).toEqual(['b:B:refs/heads/parked'])
    expect(scopeSnapshot(snapshot, null).inactiveBranches).toEqual([])
    expect(scopeSnapshot(null, group)).toEqual({ worktrees: [], inactiveBranches: [] })
  })

  it('counts distinct changed paths, optionally without untracked files', () => {
    expect(changeCount(snapshot, null)).toBe(4)
    expect(changeCount(snapshot, null, { showUntracked: false })).toBe(3)
    expect(changeCount(snapshot, group)).toBe(2)
  })

  it('finds groups by name and treats Registered repos (and the old All projects) as no group', () => {
    expect(ALL_PROJECTS).toBe('Registered repos')
    expect(findGroup(config, 'QR')).toBe(group)
    expect(findGroup(config, ALL_PROJECTS)).toBeNull()
    expect(findGroup(config, 'All projects')).toBeNull()
    expect(findGroup(config, 'missing')).toBeNull()
  })
})

describe('group names', () => {
  it('rejects blank, reserved and duplicate names case-insensitively', () => {
    expect(groupNameError(config, ' ')).toMatch(/name/)
    expect(groupNameError(config, 'registered REPOS')).toMatch(/Registered repos is reserved/)
    expect(groupNameError(config, 'all PROJECTS')).toMatch(/All projects is reserved/)
    expect(groupNameError(config, 'qr')).toMatch(/already exists/)
    expect(groupNameError(config, 'qr', 'QR')).toBeNull()
    expect(uniqueName('joiners', ['Joiners', 'joiners 2'])).toBe('joiners 3')
    expect(uniqueName('New', [])).toBe('New')
  })

  it('renames, duplicates and deletes without mutating the input', () => {
    const renamed = renameGroup(config, 'QR', 'Secure QR')
    expect(renamed.groups.map(g => g.name)).toEqual(['Secure QR'])
    expect(config.groups[0].name).toBe('QR')
    const copy = duplicateGroup(config, 'QR', 'QR copy')
    expect(copy.groups.map(g => g.name)).toEqual(['QR', 'QR copy'])
    copy.groups[1].branches.push({ repo: 'X', ref: 'y' })
    expect(group.branches).toHaveLength(2)
    expect(deleteGroup(config, 'QR').groups).toEqual([])
    expect(() => renameGroup(config, 'QR', 'All projects')).toThrow(/reserved/)
  })
})

describe('repo registration', () => {
  it('registers a repository under its folder name, refusing the same repository twice', async () => {
    const adapter = { resolve: vi.fn(async dir => ({ commonDir: dir.toLowerCase().includes('a-clone') ? 'C:/repos/A/.git' : `${dir}/.git` })) }
    const next = await registerRepo(config, 'D:\\src\\a\\', adapter)
    expect(next.repos.at(-1)).toEqual({ name: 'a 2', path: 'D:\\src\\a\\' })
    await expect(registerRepo(config, 'D:/src/a-clone', { resolve: async dir => ({ commonDir: dir.includes('clone') ? 'c:/repos/a/.git/' : 'C:/repos/A/.git' }) }))
      .rejects.toThrow('That repository is already registered as A')
  })

  it('registers under a given name when Locate passes the one a group uses', async () => {
    const adapter = { resolve: vi.fn(async dir => ({ commonDir: `${dir}/.git` })) }
    const next = await registerRepo(config, '/home/me/repos/api-server', adapter, { name: 'Api' })
    expect(next.repos.at(-1)).toEqual({ name: 'Api', path: '/home/me/repos/api-server' })
  })

  it('lists the repositories a group names that are not registered on this device', () => {
    const group = { name: 'G', repos: ['A', 'Gone', 'gone'], worktrees: [], branches: [{ repo: 'B', ref: 'refs/heads/x' }, { repo: 'Other', ref: 'refs/heads/y' }] }
    expect(unregisteredGroupRepos(config, group)).toEqual(['Gone', 'Other'])
    expect(unregisteredGroupRepos(config, { ...group, worktrees: [{ repo: 'Wt', path: '.' }, 'C:/legacy'] })).toEqual(['Gone', 'Wt', 'Other'])
    expect(unregisteredGroupRepos(config, null)).toEqual([])
  })

  it('names worktrees by repository and path relative to its root, matching on any machine', () => {
    const here = { repo: 'A', repoRoot: 'C:/repos/A', path: 'C:\\repos\\A\\feature' }
    const there = { repo: 'A', repoRoot: '/home/me/src/A', path: '/home/me/src/A/feature' }
    expect(worktreeEntry(here)).toEqual({ repo: 'A', path: 'feature' })
    expect(entryMatchesWorktree({ repo: 'A', path: 'feature' }, there)).toBe(true)
    expect(entryMatchesWorktree({ repo: 'B', path: 'feature' }, there)).toBe(false)
    expect(worktreeEntry({ repo: 'A', repoRoot: '/s/A/', path: '/s/A' }).path).toBe('.')
    expect(worktreeEntry({ repo: 'A', repoRoot: '/s/layout', path: '/s/external topic' }).path).toBe('../external topic')
    expect(worktreeEntry({ repo: 'A', repoRoot: 'C:/repos/A', path: 'c:/Repos/A/x' }).path).toBe('x')
    expect(worktreeEntry({ repo: 'A', repoRoot: 'C:/repos/A', path: 'D:/wt/x' }).path).toBe('D:/wt/x')
    // A legacy absolute entry still matches on the machine it was picked on, and only there.
    expect(entryMatchesWorktree('C:/repos/A/feature', here)).toBe(true)
    expect(entryMatchesWorktree('C:/repos/A/feature', there)).toBe(false)
    expect(groupIncludesWorktree({ name: 'G', repos: [], worktrees: [{ repo: 'A', path: 'feature' }], branches: [] }, there)).toBe(true)
  })

  it('rewrites legacy worktree paths it can match as portable entries, keeping the rest', () => {
    const groups = [
      { name: 'G', repos: [], worktrees: ['C:/repos/A/feature', 'C:/elsewhere/x', { repo: 'A', path: 'feature' }], branches: [] },
      { name: 'H', repos: ['B'], worktrees: [{ repo: 'A', path: '.' }], branches: [] },
    ]
    const next = portableGroups(groups, snapshot)
    expect(next[0].worktrees).toEqual([{ repo: 'A', path: 'feature' }, 'C:/elsewhere/x'])
    expect(next[1]).toBe(groups[1])
    expect(portableGroups(next, snapshot)).toBe(next)
  })

  it('normalises remote URLs so https, ssh and scp-style forms of one repository compare equal', () => {
    const forms = [
      'https://github.com/Owner/Repo.git', 'https://user@GitHub.com/Owner/Repo/', 'ssh://git@github.com:22/Owner/Repo.git',
      'git@github.com:Owner/Repo.git', 'github.com:Owner/Repo',
    ]
    for (const url of forms) expect(normaliseRemote(url)).toBe('github.com/Owner/Repo')
    expect(normaliseRemote('C:\\repos\\Normal')).toBe('C:/repos/Normal')
    expect(normaliseRemote('/srv/git/normal.git')).toBe('/srv/git/normal')
    expect(normaliseRemote('')).toBe('')
    expect(normaliseRemote(null)).toBe('')
  })

  it('locates a repository by its remote, whatever its folder is called', () => {
    const found = [
      { name: 'Api', path: '/r/Api', registeredAs: null, remote: 'https://github.com/o/other.git' },
      { name: 'service', path: '/r/service', registeredAs: null, remote: 'git@github.com:o/api.git' },
    ]
    expect(locateRepo(found, 'Api', 'https://github.com/o/api')).toEqual(found[1])
    expect(locateRepo(found, 'Api', 'github.com/o/missing')).toBeNull()
    // With no recorded remote, the folder name decides.
    expect(locateRepo(found, 'api', '')).toEqual(found[0])
  })

  it('records the remotes of registered repositories by name, keeping other devices\' entries', () => {
    const repos = [{ name: 'A', path: '/a' }, { name: 'B', path: '/b' }, { name: 'C', path: '/c' }]
    const remotes = { A: 'github.com/o/a', Other: 'github.com/o/other' }
    const origins = [{ path: '/a', remote: 'git@github.com:o/a.git' }, { path: '/b', remote: 'https://github.com/o/b' }, { path: '/c', remote: null }]
    expect(recordRemotes(remotes, repos, origins)).toEqual({ A: 'github.com/o/a', B: 'github.com/o/b', Other: 'github.com/o/other' })
    expect(recordRemotes(remotes, repos.slice(0, 1), origins)).toBe(remotes)
    expect(recordRemotes(undefined, repos, [])).toEqual({})
  })

  it('locates a repository by folder name among the unregistered ones found', () => {
    const found = [{ name: 'api', path: '/r/api', registeredAs: 'api' }, { name: 'API', path: '/s/API', registeredAs: null }]
    expect(locateRepo(found, 'Api')).toEqual(found[1])
    expect(locateRepo(found, 'web')).toBeNull()
    expect(locateRepo(null, 'Api')).toBeNull()
  })

  it('unregisters by name and leaves groups untouched', () => {
    const next = unregisterRepo(config, 'B')
    expect(next.repos.map(r => r.name)).toEqual(['A'])
    expect(next.groups).toBe(config.groups)
  })
})
