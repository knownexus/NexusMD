// The repositories the open group names that aren't registered on this device. Groups sync between
// devices and registrations don't (repository paths differ per machine), so a group made elsewhere
// can name repositories this machine hasn't added yet. Locate finds each one by the remote URL
// recorded for it (useRecordRemotes, on the device that registered it): a repository in the search
// folders with that remote, else one the user picks, which must have it too. A repository with no
// recorded remote (from before remotes were recorded) is matched by folder name instead. It's
// registered under the group's name for it, so the group shows it straight away.
import React from 'react'
import { registerRepo, locateRepo, normaliseRemote, rendererLog, ignore } from '@nexusmd/core'
import { getGitConfig, setGitConfig } from './git-config.js'

const log = rendererLog('git', 'locate')

const IPC_PREFIX = /^Error invoking remote method '[^']*': (Error: )?/
const cleanError = e => String(e?.message ?? e).replace(IPC_PREFIX, '')
const sameRepos = (a, b) => JSON.stringify(a) === JSON.stringify(b)

export function MissingReposNotice({ names, remotes = {}, adapter, picker, roots }) {
  // The repository being located, so one runs at a time; and the last outcome.
  const [busy, setBusy] = React.useState(null)
  const [message, setMessage] = React.useState(null)
  const busyRef = React.useRef(false)
  if (!names.length) return null

  const locate = async name => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(name)
    setMessage(null)
    try {
      const remote = normaliseRemote(remotes[name])
      const found = roots.length ? await adapter.discover(roots, getGitConfig().repos) : []
      let dir = locateRepo(found, name, remote)?.path ?? null
      let picked = false
      if (!dir) {
        const what = remote ? `with the remote ${remote}` : `named ${name}`
        if (!picker?.pickDirectory) { setMessage({ ok: false, text: `No repository ${what} in ${roots.join('; ') || 'the search folders'}.` }); return }
        dir = await picker.pickDirectory()
        if (!dir) return
        picked = true
        // A chosen folder must be the same repository: its remote has to match the recorded one.
        if (remote) {
          const [origin] = await adapter.origins([dir])
          const theirs = normaliseRemote(origin?.remote)
          if (theirs !== remote) {
            setMessage({ ok: false, text: theirs ? `That folder's remote is ${theirs}, not ${remote}.` : `That folder has no remote; ${name} is ${remote}.` })
            return
          }
        }
      }
      // registerRepo awaits git; register against settings that changed meanwhile, not a stale copy.
      let next
      for (let attempt = 0; attempt < 3; attempt++) {
        const base = getGitConfig()
        next = await registerRepo(base, dir, adapter, { name })
        if (sameRepos(getGitConfig().repos, base.repos)) break
      }
      setGitConfig({ repos: next.repos })
      setMessage({ ok: true, text: `Added ${name} from ${picked ? 'the folder you chose' : dir}` })
    } catch (e) {
      ignore(log, 'the failure is shown beside the Locate buttons', e, 'debug')
      setMessage({ ok: false, text: cleanError(e) })
    } finally {
      busyRef.current = false
      setBusy(null)
    }
  }

  return (
    <section className="card nx-gw-missing" aria-label="Repositories not on this device" style={{ padding: 12, display: 'grid', gap: 8 }}>
      <div>
        This group includes {names.length === 1 ? 'a repository' : `${names.length} repositories`} not registered on this device.
        Locate looks in your search folders for a repository with the same remote, or asks you to choose one.
      </div>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 4 }}>
        {names.map(name => (
          <li key={name} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</span>
            <button className="btn sm" aria-label={`Locate ${name}`} disabled={busy != null} onClick={() => locate(name)}>
              {busy === name ? 'Locating…' : 'Locate…'}
            </button>
          </li>
        ))}
      </ul>
      {message && <div role={message.ok ? 'status' : 'alert'} style={{ color: message.ok ? 'var(--text-muted)' : undefined }}>{message.text}</div>}
    </section>
  )
}
