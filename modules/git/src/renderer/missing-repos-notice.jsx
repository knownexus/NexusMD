// The repositories the open group names that aren't registered on this device. Groups sync between
// devices and registrations don't (repository paths differ per machine), so a group made elsewhere
// can name repositories this machine hasn't added yet. Locate finds each one: a folder of the same
// name in the search folders, else one the user picks. It's registered under the group's name for
// it, so the group shows it straight away.
import React from 'react'
import { registerRepo, locateRepo, rendererLog, ignore } from '@nexusmd/core'
import { getGitConfig, setGitConfig } from './git-config.js'

const log = rendererLog('git', 'locate')

const IPC_PREFIX = /^Error invoking remote method '[^']*': (Error: )?/
const cleanError = e => String(e?.message ?? e).replace(IPC_PREFIX, '')
const sameRepos = (a, b) => JSON.stringify(a) === JSON.stringify(b)

export function MissingReposNotice({ names, adapter, picker, roots }) {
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
      const found = roots.length ? await adapter.discover(roots, getGitConfig().repos) : []
      let dir = locateRepo(found, name)?.path ?? null
      let picked = false
      if (!dir) {
        if (!picker?.pickDirectory) { setMessage({ ok: false, text: `No folder named ${name} in ${roots.join('; ') || 'the search folders'}.` }); return }
        dir = await picker.pickDirectory()
        if (!dir) return
        picked = true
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
        Locate looks for a folder of the same name in your search folders, or asks you to choose one.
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
