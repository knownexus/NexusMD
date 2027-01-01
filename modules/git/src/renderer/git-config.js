// Git Workspace settings, per NexusMD profile, in two stored keys:
//   git.config  groups, view state and each repository's remote URL by name (`remotes`, which is how
//               Locate finds a group's repository on another device): syncs to every device.
//   git.local   registered repos, search roots and the DotFiles path: filesystem paths that only mean
//               something on this machine, so account sync keeps them per device (key-registry.js).
// getGitConfig() returns both merged; setGitConfig() splits a patch back across the two.
import { ALL_PROJECTS, LEGACY_ALL_PROJECTS, rendererLog, ignore } from '@nexusmd/core'
import { getProfileKey, defaultReposFolder } from '@nexusmd/shell-sdk'

const log = rendererLog('git', 'config')

const KEY = () => getProfileKey('git.config')
const LOCAL_KEY = () => getProfileKey('git.local')
const LOCAL_FIELDS = ['repos', 'roots', 'dotfiles']
export const GIT_CONFIG_EVENT = 'nexusmd:git-config'
// The defaults suit this machine's platform: C:/repos on Windows, ~/repos on macOS and Linux.
export const DEFAULT_ROOTS = Object.freeze(['C:/repos'])
export function defaultRoots() {
  const folder = defaultReposFolder()
  return folder ? [folder] : []
}
// Where the DotFiles repository is, for its PowerShell git shortcuts; an empty string turns them off.
export const DEFAULT_DOTFILES = 'C:/repos/DotFiles'
export function defaultDotfiles() {
  const folder = defaultReposFolder()
  return folder ? `${folder}/DotFiles` : ''
}
// Which right-hand panels are open, per tab kind, and how a long list of changes is grouped.
export const DEFAULT_RAIL_OPEN = Object.freeze({ changes: true, files: true, githubFiles: true })
// Whether the Files tab's list (the tree on the left) is open, on Local and on GitHub.
export const DEFAULT_TREE_OPEN = Object.freeze({ files: true, githubFiles: true })
export const DEFAULT_GIT_CONFIG = Object.freeze({
  version: 1, repos: [], groups: [], roots: null, dotfiles: null, remotes: Object.freeze({}),
  view: Object.freeze({ group: ALL_PROJECTS, collapsed: [], selected: null, split: 0.45, panel: 'changes', list: 'shown', railOpen: DEFAULT_RAIL_OPEN, treeOpen: DEFAULT_TREE_OPEN, laneMode: 'folders' }),
})

// Saved open/closed choices, one per key of `defaults`; anything missing or not a boolean takes its default.
const openFlags = (saved, defaults) => Object.fromEntries(Object.keys(defaults)
  .map(k => [k, saved && typeof saved === 'object' && typeof saved[k] === 'boolean' ? saved[k] : defaults[k]]))

/** `view.treeOpen` for carrying out a shortcut (shortcut-open.js, planOpen): one to a folder picks no file, so the
 *  list it points into has to show. */
export function treeShownFor(view, plan) {
  if (plan.selected) return view.treeOpen
  return { ...view.treeOpen, [plan.kind === 'github' ? 'githubFiles' : 'files']: true }
}

// The branch list's width: 272px unless dragged, never so narrow its rows are unreadable or so wide it
// squeezes out the changes beside it (the page also caps it at half its width, in view-git.jsx).
export const LIST_WIDTH = 272
export const clampListWidth = w => Math.round(Math.min(720, Math.max(220, w)))

const strings = v => Array.isArray(v) ? v.filter(x => typeof x === 'string') : []
const fresh = () => ({ ...DEFAULT_GIT_CONFIG, repos: [], groups: [], remotes: {}, view: { ...DEFAULT_GIT_CONFIG.view, collapsed: [] } })

function normalise(saved) {
  const view = saved.view && typeof saved.view === 'object' ? saved.view : {}
  return {
    version: 1,
    repos: (Array.isArray(saved.repos) ? saved.repos : []).filter(r => r && typeof r.name === 'string' && typeof r.path === 'string').map(r => ({ name: r.name, path: r.path })),
    groups: (Array.isArray(saved.groups) ? saved.groups : []).filter(g => g && typeof g.name === 'string').map(g => ({
      name: g.name, repos: strings(g.repos),
      // Portable { repo, path } entries (path relative to the repository's root), or a legacy absolute path.
      worktrees: (Array.isArray(g.worktrees) ? g.worktrees : [])
        .filter(w => typeof w === 'string' || (w && typeof w.repo === 'string' && typeof w.path === 'string'))
        .map(w => (typeof w === 'string' ? w : { repo: w.repo, path: w.path })),
      branches: (Array.isArray(g.branches) ? g.branches : []).filter(b => b && typeof b.repo === 'string' && typeof b.ref === 'string').map(b => ({ repo: b.repo, ref: b.ref })),
    })),
    roots: saved.roots == null ? null : strings(saved.roots),
    remotes: Object.fromEntries(Object.entries(saved.remotes && typeof saved.remotes === 'object' && !Array.isArray(saved.remotes) ? saved.remotes : {})
      .filter(([k, v]) => typeof v === 'string' && v && !['__proto__', 'constructor', 'prototype'].includes(k))),
    dotfiles: typeof saved.dotfiles === 'string' ? saved.dotfiles : null,
    view: {
      // The tab was called All projects before it was renamed.
      group: typeof view.group === 'string' && view.group !== LEGACY_ALL_PROJECTS ? view.group : DEFAULT_GIT_CONFIG.view.group,
      collapsed: strings(view.collapsed),
      selected: typeof view.selected === 'string' ? view.selected : null,
      split: typeof view.split === 'number' && view.split >= 0.2 && view.split <= 0.8 ? view.split : DEFAULT_GIT_CONFIG.view.split,
      panel: view.panel === 'history' || view.panel === 'files' ? view.panel : 'changes',
      list: view.list === 'hidden' ? 'hidden' : 'shown',
      railOpen: openFlags(view.railOpen, DEFAULT_RAIL_OPEN),
      treeOpen: openFlags(view.treeOpen, DEFAULT_TREE_OPEN),
      laneMode: view.laneMode === 'flat' ? 'flat' : 'folders',
      // Where the History tab's divider was dragged to, and the branch list's width in pixels. Left out
      // when not set, so the screens use their own defaults. Anything not listed here is dropped on
      // read, which used to lose historySplit.
      ...(typeof view.historySplit === 'number' && view.historySplit >= 0.2 && view.historySplit <= 0.8 ? { historySplit: view.historySplit } : {}),
      ...(Number.isFinite(view.listWidth) ? { listWidth: clampListWidth(view.listWidth) } : {}),
      // The Changes tab's file list and the file explorer's tree, in pixels, the same way.
      ...(Number.isFinite(view.filesWidth) ? { filesWidth: clampListWidth(view.filesWidth) } : {}),
      ...(Number.isFinite(view.explorerWidth) ? { explorerWidth: clampListWidth(view.explorerWidth) } : {}),
      // The GitHub tab when it is the one showing (a group can't take its place, whatever it's
      // called), and the GitHub repository chosen in it.
      ...(view.tab === 'github' ? { tab: 'github' } : {}),
      ...(typeof view.githubRepo === 'string' ? { githubRepo: view.githubRepo } : {}),
    },
  }
}

const readJson = key => {
  const raw = localStorage.getItem(key)
  const v = raw ? JSON.parse(raw) : null
  return v && typeof v === 'object' ? v : null
}

export function getGitConfig() {
  try {
    const saved = readJson(KEY()) ?? {}
    if (saved.version != null && saved.version !== 1) return { ...fresh(), unsupported: saved.version }
    // Paths come only from this device's git.local; a git.config from before the split (or synced from
    // another machine) may carry paths that mean nothing here, so they are ignored.
    const local = readJson(LOCAL_KEY()) ?? {}
    return normalise({ ...saved, ...Object.fromEntries(LOCAL_FIELDS.map(k => [k, local[k]])) })
  } catch {
    return fresh()
  }
}

export function setGitConfig(patch) {
  const current = getGitConfig()
  if (current.unsupported != null) return current
  const next = { ...current, ...patch }
  delete next.unsupported
  const shared = { ...next }
  const local = {}
  for (const k of LOCAL_FIELDS) { local[k] = shared[k]; delete shared[k] }
  try {
    // Each key is written only when it changed, so a view tweak doesn't touch the device-only paths.
    for (const [key, value] of [[LOCAL_KEY(), local], [KEY(), shared]]) {
      const text = JSON.stringify(value)
      if (localStorage.getItem(key) !== text) localStorage.setItem(key, text)
    }
  } catch (err) { ignore(log, 'the git config could not be saved (storage full or blocked)', err, 'warn') }
  window.dispatchEvent(new Event(GIT_CONFIG_EVENT))
  return next
}

export function effectiveRoots(config) {
  return config?.roots ?? defaultRoots()
}

const ABSOLUTE = /^([A-Za-z]:[\\/]|\\\\|\/)/
const NETWORK = /^[\\/]{2}/

/**
 * Splits a `;`-separated list of folders. Relative entries come back in `invalid`;
 * UNC and device paths (`\\server\share`, `//server/share`, `\\?\…`) in `network`.
 */
export function parseRoots(text) {
  const roots = []
  const invalid = []
  const network = []
  for (const entry of String(text ?? '').split(';').map(s => s.trim()).filter(Boolean)) {
    if (NETWORK.test(entry)) { if (!network.includes(entry)) network.push(entry) }
    else if (!ABSOLUTE.test(entry)) invalid.push(entry)
    else if (!roots.some(r => r.toLowerCase() === entry.toLowerCase())) roots.push(entry)
  }
  return { roots, invalid, network }
}

export function effectiveDotfiles(config) {
  return config?.dotfiles ?? defaultDotfiles()
}
