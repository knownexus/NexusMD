import React from 'react'
import { getProfileKey } from './profile-keys.js'
import { rendererLog, ignore } from '@nexusmd/core'

const log = rendererLog('core', 'persisted-state')

// useState that survives restarts: the value lives in localStorage under the active profile's
// copy of `key`, so each profile keeps its own.
export function usePersistedState(key, initial) {
  const sk = getProfileKey(key)
  const [value, setValue] = React.useState(() => {
    try {
      const raw = window.localStorage.getItem(sk)
      return raw === null ? initial : JSON.parse(raw)
    } catch { return initial }
  })
  const raw = JSON.stringify(value)
  const rawRef = React.useRef(raw)
  rawRef.current = raw
  React.useEffect(() => {
    try {
      if (window.localStorage.getItem(sk) === raw) return
      window.localStorage.setItem(sk, raw)
    } catch (err) { ignore(log, 'a view state could not be remembered (storage full or private mode)', err, 'debug') }
    window.dispatchEvent(new CustomEvent('nexusmd:persisted', { detail: { key: sk, raw } }))
  }, [sk, raw])
  // Another open screen changed the same choice (here or through @nexusmd/ui's usePersisted, which sends the same event).
  React.useEffect(() => {
    const onStored = (e) => {
      if (e.detail?.key === sk && typeof e.detail.raw === 'string' && e.detail.raw !== rawRef.current) setValue(JSON.parse(e.detail.raw))
    }
    window.addEventListener('nexusmd:persisted', onStored)
    return () => window.removeEventListener('nexusmd:persisted', onStored)
  }, [sk])
  return [value, setValue]
}
