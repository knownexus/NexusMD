// platform-paths.js — default folders that suit the machine the app runs on.
//
// Settings that hold paths (Git Workspace roots, devenv's folder) are kept per device, and each
// device starts from defaults for its own platform: C:/repos on Windows, ~/repos on macOS and
// Linux. The desktop preload provides `platform` and `homeDir`; anything else (tests, the web
// build) gets the Windows defaults the app always had.

/** { platform, homeDir } of this machine, from the desktop preload when there is one. */
export function platformInfo(api = (typeof window !== 'undefined' ? window.electronAPI : null)) {
  const platform = typeof api?.platform === 'string' ? api.platform : 'win32'
  const homeDir = typeof api?.homeDir === 'string' ? api.homeDir.replace(/[\\/]+$/, '') : ''
  return { platform, homeDir }
}

export const isWindows = (info = platformInfo()) => info.platform === 'win32'

/**
 * The folder repositories usually live in: C:/repos on Windows, <home>/repos elsewhere (forward
 * slashes throughout; the main process turns them native). Null when the home folder is unknown
 * off Windows, so callers can fall back to "no default" rather than a path that doesn't exist.
 */
export function defaultReposFolder(info = platformInfo()) {
  if (isWindows(info)) return 'C:/repos'
  return info.homeDir ? `${info.homeDir.replace(/\\/g, '/')}/repos` : null
}
