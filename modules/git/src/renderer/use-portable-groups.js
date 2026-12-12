import React from 'react'
import { portableGroups } from '@nexusmd/core'
import { getGitConfig, setGitConfig } from './git-config.js'

// Groups saved before worktree entries were portable name worktrees by absolute path, which only
// means something on the machine they were picked on. Once a fresh snapshot of this machine is in,
// any such path that matches one of its worktrees is rewritten as { repo, path } relative to the
// repository's root, so the group works on every device. Paths it can't match (another machine's)
// are left for that machine to rewrite. Nothing is written when there is nothing to rewrite.
export function usePortableGroups(snapshot, stale) {
  React.useEffect(() => {
    if (!snapshot || stale) return
    const current = getGitConfig()
    if (current.unsupported != null) return
    const next = portableGroups(current.groups, snapshot)
    if (next !== current.groups) setGitConfig({ groups: next })
  }, [snapshot, stale])
}
