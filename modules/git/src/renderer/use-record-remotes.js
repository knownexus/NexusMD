import React from 'react'
import { recordRemotes, rendererLog, ignored } from '@nexusmd/core'
import { getGitConfig, setGitConfig } from './git-config.js'

const log = rendererLog('git', 'remotes')

// Records the remote URL of each repository registered on this device in the synced settings, by
// name, so another device can Locate a group's repository by its remote instead of its folder name.
// Read again whenever the registrations change; nothing is written when the URLs are unchanged.
export function useRecordRemotes(adapter, repos) {
  const key = JSON.stringify(repos.map(r => [r.name, r.path]))
  React.useEffect(() => {
    const list = JSON.parse(key).map(([name, path]) => ({ name, path }))
    if (!list.length || !adapter?.origins) return undefined
    let live = true
    Promise.resolve()
      .then(() => adapter.origins(list.map(r => r.path)))
      .then(origins => {
        if (!live) return
        const current = getGitConfig()
        if (current.unsupported != null) return
        const next = recordRemotes(current.remotes, current.repos, origins)
        if (next !== current.remotes) setGitConfig({ remotes: next })
      })
      .catch(ignored(log, 'remote URLs are recorded again on the next change; Locate falls back to folder names', 'debug'))
    return () => { live = false }
  }, [adapter, key])
}
