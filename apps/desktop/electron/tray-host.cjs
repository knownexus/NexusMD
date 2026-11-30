'use strict';

// Whether this desktop shows tray icons. Windows and macOS always do. On Linux a tray icon needs a StatusNotifier host
// (KDE, or GNOME with the AppIndicator extension); plain GNOME has none, and a window hidden "to the tray" there could
// not be brought back. When the session bus cannot be asked, a tray is assumed, which is how the app behaved before.
const { spawnSync: realSpawnSync } = require('node:child_process');

// The shell's logger under this scope; plain console when run outside the app (tests).
const log = { debug: (...a) => (globalThis.log?.scope ? globalThis.log.scope('tray') : console).debug(...a) };

const ASK_HOST = [
  'call', '--session', '--dest', 'org.freedesktop.DBus', '--object-path', '/org/freedesktop/DBus',
  '--method', 'org.freedesktop.DBus.NameHasOwner', 'org.kde.StatusNotifierWatcher',
];

function hasTrayHost({ platform = process.platform, spawnSync = realSpawnSync } = {}) {
  if (platform !== 'linux') return true;
  try {
    const r = spawnSync('gdbus', ASK_HOST, { encoding: 'utf8', timeout: 2000 });
    if (!r || r.error || r.status !== 0) return true;
    return !/\(false,?\)/.test(String(r.stdout));
  } catch (err) {
    log.debug('could not ask the session bus for a tray host, so a tray is assumed', err);
    return true;
  }
}

/** Closing the window hides it only with close-to-tray on, a tray to come back from, and no quit under way. */
const hidesOnClose = ({ forceQuit, closeToTray, trayAvailable }) => !forceQuit && !!closeToTray && !!trayAvailable;

module.exports = { hasTrayHost, hidesOnClose };
