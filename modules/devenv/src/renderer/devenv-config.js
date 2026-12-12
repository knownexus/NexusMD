// Where devenv lives and how to run it, per NexusMD profile.
import { getProfileKey, defaultReposFolder, isWindows } from '@nexusmd/shell-sdk'
import { rendererLog, ignore } from '@nexusmd/core'

const log = rendererLog('devenv', 'config')

const KEY = () => getProfileKey('devenv.config')

export const DEFAULT_DEVENV_CONFIG = Object.freeze({ root: 'C:\\repos\\dev-environment', pwsh: 'pwsh', profile: '' })

// The defaults for this machine: devenv in the platform's repos folder (C:\repos on Windows, ~/repos
// on macOS and Linux). pwsh is PowerShell's name on every platform. The config is kept per device
// (key-registry.js), so one machine's folder never replaces another's.
export function defaultDevenvConfig() {
  if (isWindows()) return { ...DEFAULT_DEVENV_CONFIG }
  const folder = defaultReposFolder()
  return { ...DEFAULT_DEVENV_CONFIG, root: folder ? `${folder}/dev-environment` : '' }
}

export function getDevenvConfig() {
  try {
    const raw = localStorage.getItem(KEY())
    const saved = raw ? JSON.parse(raw) : {}
    return { ...defaultDevenvConfig(), ...(saved && typeof saved === 'object' ? saved : {}) }
  } catch {
    return defaultDevenvConfig()
  }
}

export function setDevenvConfig(patch) {
  const next = { ...getDevenvConfig(), ...patch }
  try { localStorage.setItem(KEY(), JSON.stringify(next)) } catch (err) { ignore(log, 'the devenv config could not be saved (storage full or blocked)', err, 'warn') }
  window.dispatchEvent(new Event('nexusmd:devenv-config'))
  return next
}
