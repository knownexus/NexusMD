// Deep-link adapter — uses @capacitor/app appUrlOpen (its web build is a safe
// no-op listener off-device), falling back to a one-shot read of the current URL.
import { App as CapApp } from '@capacitor/app'
import { rendererLog, ignore } from '@nexusmd/core'

const log = rendererLog('app', 'deep-link')
// appUrlOpen fires only for a link that arrives while the app is open; the one it was launched with (a widget tapped while
// the app was closed) is read with getLaunchUrl, and handed over once per run so it is never acted on twice.
let launchTaken = false

export const deepLinkAdapter = {
  onLink(cb) {
    if (CapApp?.addListener) {
      const sub = CapApp.addListener('appUrlOpen', (e) => { if (e?.url) cb(e.url) })
      return () => { try { sub.then(s => s.remove()) } catch {} }
    }
    const url = window.location.href
    if (url.includes('nexusmd://') || url.includes('?link=')) setTimeout(() => cb(url), 0)
    return () => {}
  },
  /** The link the app was launched with, once per run (null afterwards, when there was none, or when it cannot be read). */
  async takeLaunchUrl() {
    if (launchTaken) return null
    launchTaken = true
    try {
      const r = await CapApp?.getLaunchUrl?.()
      return r?.url || null
    } catch (err) {
      ignore(log, 'the link the app was launched with could not be read', err, 'debug')
      return null
    }
  },
  isAvailable() {
    return Boolean(CapApp?.addListener)
  },
}
