// Deep-link adapter — uses @capacitor/app appUrlOpen (its web build is a safe
// no-op listener off-device), falling back to a one-shot read of the current URL.
import { App as CapApp } from '@capacitor/app'
import { rendererLog, ignore } from '@nexusmd/core'
import { homeWidgetsPlugin } from '../home-screen-widgets.js'

const log = rendererLog('app', 'deep-link')
// appUrlOpen fires only for a link that arrives while the app is open. The one it was launched with (a widget tapped while
// the app was closed) is taken from the native side, which clears it once given and never gives it for a relaunch from
// Recents, so neither a page reload (profile switch, sign-in) nor coming back to the app acts on it again.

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
  /** The link the app was launched with, once (null afterwards, when there was none, or when it cannot be read). */
  async takeLaunchUrl() {
    if (!homeWidgetsPlugin?.takeLaunchLink) return null
    try {
      const r = await homeWidgetsPlugin.takeLaunchLink()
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
