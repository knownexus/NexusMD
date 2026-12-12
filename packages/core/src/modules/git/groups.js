import { worktreeId, worktreeRelPath, activeBranchRef } from './parse.js'
import { rendererLog, ignore } from '../../log.js'

const log = rendererLog('git', 'groups')

export const ALL_PROJECTS = 'Registered repos'
// The tab's name before it was renamed; saved views may still name it, and no group may take it.
export const LEGACY_ALL_PROJECTS = 'All projects'

const lower = s => String(s ?? '').toLowerCase()
const samePath = (a, b) => lower(a).replace(/\\/g, '/').replace(/\/+$/, '') === lower(b).replace(/\\/g, '/').replace(/\/+$/, '')

export function findGroup(config, name) {
  if (name === ALL_PROJECTS || name === LEGACY_ALL_PROJECTS) return null
  return (config?.groups || []).find(g => g.name === name) || null
}

/**
 * A group's entry for a worktree: `{ repo, path }`, the path relative to the repository's root
 * (worktreeRelPath), so the entry names the same worktree on every device. Groups saved before
 * this hold the worktree's absolute path (a string), which only matches on the machine it was
 * picked on until portableGroups rewrites it there.
 */
export function worktreeEntry(tree) {
  return { repo: tree.repo, path: worktreeRelPath(tree) }
}

/** Whether a group's worktree entry (portable `{ repo, path }` or a legacy absolute path) is `tree`. */
export function entryMatchesWorktree(entry, tree) {
  if (typeof entry === 'string') return samePath(entry, worktreeId(tree))
  return !!entry && entry.repo === tree.repo && samePath(entry.path, worktreeRelPath(tree))
}

/** A stable string for a worktree entry, for comparing and de-duplicating them. */
export function worktreeEntryKey(entry) {
  return typeof entry === 'string' ? `\0${lower(entry).replace(/\\/g, '/').replace(/\/+$/, '')}` : `${entry.repo}\0${lower(entry.path)}`
}

export function groupIncludesWorktree(group, tree) {
  if (!group) return true
  const ref = activeBranchRef(tree)
  return group.repos.includes(tree.repo) || group.worktrees.some(e => entryMatchesWorktree(e, tree)) ||
    group.branches.some(b => b.repo === tree.repo && b.ref === ref)
}

/**
 * Rewrites legacy worktree entries (absolute paths) that match a worktree in `snapshot` as portable
 * `{ repo, path }` entries, so the group works on other devices too. Run on the device the paths
 * came from; entries it can't match (another machine's, or a worktree that's gone) are kept as they
 * are. Returns `groups` itself when nothing changed.
 */
export function portableGroups(groups, snapshot) {
  const trees = snapshot?.worktrees || []
  let changed = false
  const next = (groups || []).map(g => {
    let touched = false
    const seen = new Set()
    const worktrees = []
    for (const e of g.worktrees) {
      const tree = typeof e === 'string' ? trees.find(t => entryMatchesWorktree(e, t)) : null
      const entry = tree ? worktreeEntry(tree) : e
      if (tree) touched = true
      const key = worktreeEntryKey(entry)
      if (seen.has(key)) { touched = true; continue }
      seen.add(key)
      worktrees.push(entry)
    }
    if (!touched) return g
    changed = true
    return { ...g, worktrees }
  })
  return changed ? next : groups
}

export function groupIncludesBranch(group, branch) {
  return !!group && (group.repos.includes(branch.repo) || group.branches.some(b => b.repo === branch.repo && b.ref === branch.ref))
}

/** Worktrees in the group, plus branch members that are not checked out in any worktree. */
export function scopeSnapshot(snapshot, group) {
  const all = snapshot?.worktrees || []
  const worktrees = all.filter(t => groupIncludesWorktree(group, t))
  const checkedOut = new Set(all.map(t => `${t.repo}\0${activeBranchRef(t)}`))
  const inactiveBranches = group
    ? (snapshot?.branches || []).filter(b => group.branches.some(s => s.repo === b.repo && s.ref === b.ref) && !checkedOut.has(`${b.repo}\0${b.ref}`))
    : []
  return { worktrees, inactiveBranches }
}

export function changeCount(snapshot, group, { showUntracked = true } = {}) {
  return scopeSnapshot(snapshot, group).worktrees.reduce((n, t) =>
    n + new Set(t.changes.filter(c => showUntracked || c.area !== 'untracked').map(c => c.path)).size, 0)
}

export function uniqueName(name, taken) {
  const used = new Set(taken.map(lower))
  if (!used.has(lower(name))) return name
  for (let n = 2; ; n++) if (!used.has(lower(`${name} ${n}`))) return `${name} ${n}`
}

/** Returns why `name` can't be used for a group (ignoring the group being renamed), or null. */
export function groupNameError(config, name, existingName = null) {
  const trimmed = String(name ?? '').trim()
  if (!trimmed) return 'Choose a group name.'
  for (const reserved of [ALL_PROJECTS, LEGACY_ALL_PROJECTS]) {
    if (lower(trimmed) === lower(reserved)) return `${reserved} is reserved — choose another name.`
  }
  if ((config.groups || []).some(g => g.name !== existingName && lower(g.name) === lower(trimmed))) return 'A group with that name already exists.'
  return null
}

function checkName(config, name, existingName) {
  const error = groupNameError(config, name, existingName)
  if (error) throw new Error(error)
  return String(name).trim()
}

const copyGroup = g => ({ ...g, repos: [...g.repos], worktrees: g.worktrees.map(e => (typeof e === 'string' ? e : { ...e })), branches: g.branches.map(b => ({ ...b })) })

export function renameGroup(config, oldName, newName) {
  const name = checkName(config, newName, oldName)
  return { ...config, groups: config.groups.map(g => g.name === oldName ? { ...copyGroup(g), name } : g) }
}

export function duplicateGroup(config, sourceName, newName) {
  const name = checkName(config, newName)
  const source = config.groups.find(g => g.name === sourceName)
  if (!source) throw new Error(`No group named ${sourceName}`)
  return { ...config, groups: [...config.groups, { ...copyGroup(source), name }] }
}

export function deleteGroup(config, name) {
  return { ...config, groups: config.groups.filter(g => g.name !== name) }
}

/**
 * Registers the repository at `path` under its folder name (suffixed if taken), or under `name` when
 * given (also suffixed if taken): Locate passes the name a synced group knows the repository by.
 * Refuses a second registration of the same repository, compared by git common dir.
 */
export async function registerRepo(config, path, adapter, { name = null } = {}) {
  const { commonDir } = await adapter.resolve(path)
  for (const repo of config.repos) {
    let other = null
    try { other = (await adapter.resolve(repo.path)).commonDir } catch (err) { ignore(log, 'an unavailable repository registration cannot clash, so it is skipped', err, 'debug') }
    if (other && samePath(other, commonDir)) throw new Error(`That repository is already registered as ${repo.name}`)
  }
  const folder = String(path).replace(/[\\/]+$/, '').split(/[\\/]/).pop()
  return { ...config, repos: [...config.repos, { name: uniqueName(name || folder, config.repos.map(r => r.name)), path }] }
}

/**
 * The repositories `group` names (whole, or for a worktree or branch it picked) that aren't registered on this
 * device, in the group's order. Groups sync between devices; registrations don't, so a group made
 * on another machine can name repositories this one hasn't added yet.
 */
export function unregisteredGroupRepos(config, group) {
  if (!group) return []
  const here = new Set(config.repos.map(r => lower(r.name)))
  const out = []
  const fromTrees = group.worktrees.filter(e => e && typeof e === 'object').map(e => e.repo)
  for (const name of [...group.repos, ...fromTrees, ...group.branches.map(b => b.repo)]) {
    if (!here.has(lower(name)) && !out.some(n => lower(n) === lower(name))) out.push(name)
  }
  return out
}

/**
 * A remote URL in one comparable form, `host/path`: scheme, user, port, a trailing `.git` and
 * slashes dropped, the host lowercased, and scp-style `git@host:owner/repo` read as `host/owner/repo`.
 * The same repository cloned over https on one machine and ssh on another compares equal.
 * Local paths (a remote that is a folder) are kept as given, with forward slashes. '' when empty.
 */
export function normaliseRemote(url) {
  let s = String(url ?? '').trim()
  if (!s) return ''
  s = s.replace(/\\/g, '/').replace(/\/+$/, '').replace(/\.git$/i, '').replace(/\/+$/, '')
  const scheme = /^([a-z][a-z0-9+.-]*):\/\/(?:[^@/]*@)?([^/:]+)(?::\d+)?(\/.*)?$/i.exec(s)
  if (scheme) {
    if (scheme[1].toLowerCase() === 'file') return s
    return `${scheme[2].toLowerCase()}${(scheme[3] || '').replace(/\/{2,}/g, '/')}`
  }
  // scp-like: [user@]host:path, but not a Windows drive (C:/...).
  const scp = /^(?:[^@/]+@)?([^/:]+):(?!\/)(.+)$/.exec(s)
  if (scp && scp[1].length > 1) return `${scp[1].toLowerCase()}/${scp[2].replace(/^\/+/, '')}`
  return s
}

/**
 * Where to register a repository a group names: the folder found in the search folders, not yet
 * registered, whose remote matches `remote` (the URL recorded for the group's repository). With no
 * recorded remote (a group saved before remotes were recorded), a folder of the same name, ignoring
 * case. Null when none. `found` is the git adapter's discover() result.
 */
export function locateRepo(found, name, remote = '') {
  const want = normaliseRemote(remote)
  const free = (found || []).filter(r => !r.registeredAs)
  if (want) return free.find(r => normaliseRemote(r.remote) === want) ?? null
  return free.find(r => lower(r.name) === lower(name)) ?? null
}

/**
 * The remote URL of each registered repository, by name, merged into `remotes` (the map that syncs
 * with the groups). `origins` is the git adapter's origins() result for the registered paths. A repo
 * whose remote couldn't be read keeps what was recorded; names not registered here are left alone,
 * since another device may have recorded them. Returns `remotes` itself when nothing changed.
 */
export function recordRemotes(remotes, repos, origins) {
  const byPath = new Map((origins || []).map(o => [o.path, o.remote]))
  let next = remotes
  for (const r of repos) {
    const url = normaliseRemote(byPath.get(r.path))
    if (!url || remotes?.[r.name] === url) continue
    if (next === remotes) next = { ...remotes }
    next[r.name] = url
  }
  return next ?? {}
}

/** Removes a registration only; repository files and saved group entries are untouched. */
export function unregisterRepo(config, name) {
  return { ...config, repos: config.repos.filter(r => r.name !== name) }
}
