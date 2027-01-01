import { describe, it, expect, beforeEach, vi } from 'vitest'
import { getGitConfig, setGitConfig, DEFAULT_GIT_CONFIG, effectiveRoots, effectiveDotfiles, parseRoots, GIT_CONFIG_EVENT, treeShownFor } from './git-config.js'
import { getProfileKey } from '@nexusmd/shell-sdk'

describe('git config', () => {
  beforeEach(() => localStorage.clear())

  it('keeps the History divider and the branch list width the user dragged to', () => {
    setGitConfig({ view: { ...getGitConfig().view, historySplit: 0.55, listWidth: 412.6 } })
    expect(getGitConfig().view.historySplit).toBe(0.55)
    expect(getGitConfig().view.listWidth).toBe(413)
  })

  it('keeps the branch list width readable, and drops sizes it cannot use', () => {
    setGitConfig({ view: { ...getGitConfig().view, listWidth: 40, historySplit: 0.95 } })
    expect(getGitConfig().view.listWidth).toBe(220)
    expect(getGitConfig().view.historySplit).toBeUndefined()
    setGitConfig({ view: { ...getGitConfig().view, listWidth: 5000 } })
    expect(getGitConfig().view.listWidth).toBe(720)
    setGitConfig({ view: { ...getGitConfig().view, listWidth: 'wide' } })
    expect(getGitConfig().view.listWidth).toBeUndefined()
  })

  it('keeps which file lists are open, and starts them open when unset or damaged', () => {
    expect(getGitConfig().view.treeOpen).toEqual({ files: true, githubFiles: true })
    setGitConfig({ view: { ...getGitConfig().view, treeOpen: { files: false } } })
    expect(getGitConfig().view.treeOpen).toEqual({ files: false, githubFiles: true })
    setGitConfig({ view: { ...getGitConfig().view, treeOpen: 5 } })
    expect(getGitConfig().view.treeOpen).toEqual({ files: true, githubFiles: true })
  })

  it('a shortcut to a folder shows the file list it points into; one to a file leaves it alone', () => {
    const view = { treeOpen: { files: false, githubFiles: false } }
    expect(treeShownFor(view, { kind: 'local', selected: null })).toEqual({ files: true, githubFiles: false })
    expect(treeShownFor(view, { kind: 'github', selected: null })).toEqual({ files: false, githubFiles: true })
    expect(treeShownFor(view, { kind: 'local', selected: 'a.js' })).toEqual(view.treeOpen)
  })

  it('keeps which rails are open and the lane mode, and defaults the rest', () => {
    setGitConfig({ view: { ...getGitConfig().view, railOpen: { changes: false }, laneMode: 'flat' } })
    const v = getGitConfig().view
    expect(v.railOpen).toEqual({ changes: false, files: true, githubFiles: true })
    expect(v.laneMode).toBe('flat')
  })

  it('normalises a garbage rail state and lane mode to the defaults', () => {
    setGitConfig({ view: { ...getGitConfig().view, railOpen: 5, laneMode: 'x' } })
    expect(getGitConfig().view.railOpen).toEqual({ changes: true, files: true, githubFiles: true })
    expect(getGitConfig().view.laneMode).toBe('folders')
  })

  it('starts empty with the default search root', () => {
    expect(getGitConfig()).toEqual(DEFAULT_GIT_CONFIG)
    expect(effectiveRoots(getGitConfig())).toEqual(['C:/repos'])
    expect(effectiveRoots({ roots: [] })).toEqual([])
  })

  it('merges and persists patches and announces the change', () => {
    const seen = vi.fn()
    window.addEventListener(GIT_CONFIG_EVENT, seen)
    setGitConfig({ repos: [{ name: 'A', path: 'C:/repos/A' }] })
    expect(getGitConfig().repos).toEqual([{ name: 'A', path: 'C:/repos/A' }])
    expect(seen).toHaveBeenCalled()
    window.removeEventListener(GIT_CONFIG_EVENT, seen)
  })

  it('opens on Registered repos, and reads a view saved under the old All projects name as it', () => {
    expect(getGitConfig().view.group).toBe('Registered repos')
    localStorage.setItem(getProfileKey('git.config'), JSON.stringify({ view: { group: 'All projects' } }))
    expect(getGitConfig().view.group).toBe('Registered repos')
  })

  it('uses the default DotFiles folder until one is saved, and an empty one turns it off', () => {
    expect(effectiveDotfiles(getGitConfig())).toBe('C:/repos/DotFiles')
    setGitConfig({ dotfiles: 'D:/dots' })
    expect(effectiveDotfiles(getGitConfig())).toBe('D:/dots')
    setGitConfig({ dotfiles: '' })
    expect(effectiveDotfiles(getGitConfig())).toBe('')
    localStorage.clear()
    localStorage.setItem(getProfileKey('git.config'), JSON.stringify({ dotfiles: 7 }))
    expect(getGitConfig().dotfiles).toBeNull()
  })

  it('fills in missing fields of older or partial settings', () => {
    localStorage.setItem(getProfileKey('git.local'), JSON.stringify({ repos: [{ name: 'A', path: 'C:/repos/A' }, { name: 'bad' }] }))
    localStorage.setItem(getProfileKey('git.config'), JSON.stringify({ groups: [{ name: 'G', repos: ['A'] }, { nope: 1 }], extra: true }))
    const cfg = getGitConfig()
    expect(cfg.repos).toEqual([{ name: 'A', path: 'C:/repos/A' }])
    expect(cfg.groups).toEqual([{ name: 'G', repos: ['A'], worktrees: [], branches: [] }])
    expect(cfg.roots).toBeNull()
    expect(cfg.view).toEqual(DEFAULT_GIT_CONFIG.view)
    expect(cfg.extra).toBeUndefined()
  })

  it('marks settings from a newer version as unsupported and survives corrupt storage', () => {
    localStorage.setItem(getProfileKey('git.config'), JSON.stringify({ version: 2 }))
    expect(getGitConfig().unsupported).toBe(2)
    localStorage.setItem(getProfileKey('git.config'), '{nope')
    expect(getGitConfig()).toEqual(DEFAULT_GIT_CONFIG)
    expect(getGitConfig().repos).not.toBe(DEFAULT_GIT_CONFIG.repos)
  })

  it('does not overwrite settings from a newer version on save', () => {
    const raw = JSON.stringify({ version: 2, repos: [{ name: 'X', path: 'C:/x' }] })
    localStorage.setItem(getProfileKey('git.config'), raw)
    const seen = vi.fn()
    window.addEventListener(GIT_CONFIG_EVENT, seen)
    expect(setGitConfig({ repos: [] }).unsupported).toBe(2)
    expect(localStorage.getItem(getProfileKey('git.config'))).toBe(raw)
    expect(seen).not.toHaveBeenCalled()
    window.removeEventListener(GIT_CONFIG_EVENT, seen)
  })

  it('returns fresh arrays so callers cannot corrupt the defaults', () => {
    const cfg = getGitConfig()
    expect(cfg.repos).not.toBe(DEFAULT_GIT_CONFIG.repos)
    expect(cfg.groups).not.toBe(DEFAULT_GIT_CONFIG.groups)
    cfg.repos.push({ name: 'Z', path: 'C:/z' })
    expect(DEFAULT_GIT_CONFIG.repos).toEqual([])
  })

  it('parses semicolon-separated absolute search roots', () => {
    expect(parseRoots(' C:/repos ; ;D:\\src; repos ')).toEqual({ roots: ['C:/repos', 'D:\\src'], invalid: ['repos'], network: [] })
    expect(parseRoots('C:/repos;c:/REPOS').roots).toEqual(['C:/repos'])
    expect(parseRoots('')).toEqual({ roots: [], invalid: [], network: [] })
  })

  it('reports UNC and device roots as network paths, not as roots', () => {
    expect(parseRoots('\\\\server\\share;//server/share;\\\\?\\C:\\repo;C:/repos')).toEqual({
      roots: ['C:/repos'], invalid: [], network: ['\\\\server\\share', '//server/share', '\\\\?\\C:\\repo'],
    })
  })
  it('remembers the History panel and treats anything else as Changes', () => {
    expect(getGitConfig().view.panel).toBe('changes')
    setGitConfig({ view: { ...getGitConfig().view, panel: 'history' } })
    expect(getGitConfig().view.panel).toBe('history')
    setGitConfig({ view: { ...getGitConfig().view, panel: 'x' } })
    expect(getGitConfig().view.panel).toBe('changes')
  })

  it('keeps a valid diff split and replaces an invalid one with the default', () => {
    setGitConfig({ view: { ...getGitConfig().view, split: 0.6 } })
    expect(getGitConfig().view.split).toBe(0.6)
    setGitConfig({ view: { ...getGitConfig().view, split: 5 } })
    expect(getGitConfig().view.split).toBe(0.45)
  })

  it('keeps repo paths in git.local and groups in git.config, and ignores paths in git.config', () => {
    setGitConfig({ repos: [{ name: 'A', path: 'C:/A' }], roots: ['D:/r'], dotfiles: 'D:/d', groups: [{ name: 'G', repos: ['A'], worktrees: [], branches: [] }] })
    const shared = JSON.parse(localStorage.getItem(getProfileKey('git.config')))
    const local = JSON.parse(localStorage.getItem(getProfileKey('git.local')))
    expect(shared.groups).toHaveLength(1)
    expect(shared.repos).toBeUndefined()
    expect(local).toEqual({ repos: [{ name: 'A', path: 'C:/A' }], roots: ['D:/r'], dotfiles: 'D:/d' })
    expect(getGitConfig().repos).toEqual([{ name: 'A', path: 'C:/A' }])
    localStorage.clear()
    localStorage.setItem(getProfileKey('git.config'), JSON.stringify({ version: 1, repos: [{ name: 'Old', path: 'C:/Old' }] }))
    expect(getGitConfig().repos).toEqual([])
  })

  it('defaults the roots and DotFiles to ~/repos on macOS and Linux', () => {
    window.electronAPI = { platform: 'linux', homeDir: '/home/me' }
    try {
      expect(effectiveRoots(getGitConfig())).toEqual(['/home/me/repos'])
      expect(effectiveDotfiles(getGitConfig())).toBe('/home/me/repos/DotFiles')
    } finally { delete window.electronAPI }
  })

  it('keeps the remotes map in the synced git.config, dropping anything that is not a URL string', () => {
    localStorage.setItem(getProfileKey('git.config'), JSON.stringify({ version: 1, remotes: { A: 'github.com/o/a', B: 3, C: '', __proto__x: 'x' } }))
    expect(getGitConfig().remotes).toEqual({ A: 'github.com/o/a', __proto__x: 'x' })
    setGitConfig({ remotes: { A: 'github.com/o/a' } })
    expect(JSON.parse(localStorage.getItem(getProfileKey('git.config'))).remotes).toEqual({ A: 'github.com/o/a' })
    expect(JSON.parse(localStorage.getItem(getProfileKey('git.local'))).remotes).toBeUndefined()
  })

  it('keeps portable { repo, path } worktree entries and legacy paths in groups, dropping malformed ones', () => {
    localStorage.setItem(getProfileKey('git.config'), JSON.stringify({ version: 1, groups: [{ name: 'G', repos: [], worktrees: [{ repo: 'A', path: 'x', extra: 1 }, 'C:/legacy', { repo: 'A' }, 5], branches: [] }] }))
    expect(getGitConfig().groups[0].worktrees).toEqual([{ repo: 'A', path: 'x' }, 'C:/legacy'])
  })
})
