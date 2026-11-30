// IUpdateAdapter — backed by electron-updater via the preload `update` IPC bridge.
// Falls back to a safe no-op when the bridge is absent (e.g. running the renderer
// outside Electron, like the Playwright web harness). The bridge is looked up on each
// call, as appPrefs.js does, so a late or replaced bridge is still found.
const api = () => (typeof window !== 'undefined' && window.electronAPI && window.electronAPI.update) || null

export const updateAdapter = {
  async checkForUpdate() {
    return api() ? api().check() : { available: false }
  },
  async installUpdate() {
    if (api()) await api().install()
  },
  // The answering check (the tray's "Check for Updates"): it reports up to date, couldn't check, or offers the download.
  checkNow() {
    api()?.checkNow?.()
  },
  onUpdateAvailable(cb) {
    return api() ? api().onAvailable(cb) : () => {}
  },
}
