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
  // What the other open screens know: the value first read or last received, or the last one sent from here.
  const known = React.useRef(raw)
  React.useEffect(() => {
    try {
      // Already stored (by a screen that saves for itself): still news to the others when the value changed here.
      const stored = window.localStorage.getItem(sk) === raw
      if (stored && known.current === raw) return
      if (!stored) window.localStorage.setItem(sk, raw)
    } catch (err) { ignore(log, 'a view state could not be remembered (storage full or private mode)', err, 'debug') }
    known.current = raw
    window.dispatchEvent(new CustomEvent('nexusmd:persisted', { detail: { key: sk, raw } }))
  }, [sk, raw])
  // Another open screen changed the same choice (here or through @nexusmd/ui's usePersisted, which sends the same event).
  React.useEffect(() => {
    const onStored = (e) => {
      if (e.detail?.key !== sk || typeof e.detail.raw !== 'string' || e.detail.raw === rawRef.current) return
      known.current = e.detail.raw
      setValue(JSON.parse(e.detail.raw))
    }
    // A sync writes straight to storage.
    const onSynced = () => {
      try {
        const stored = window.localStorage.getItem(sk)
        if (stored === null || stored === rawRef.current) return
        const next = JSON.parse(stored)
        known.current = stored
        setValue(next)
      } catch (err) { ignore(log, 'a synced view state could not be read', err, 'debug') }
    }
    window.addEventListener('nexusmd:persisted', onStored)
    document.addEventListener('nexusmd:sync-applied', onSynced)
    return () => {
      window.removeEventListener('nexusmd:persisted', onStored)
      document.removeEventListener('nexusmd:sync-applied', onSynced)
    }
  }, [sk])
  return [value, setValue]
}
