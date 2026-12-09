# Uninstall NexusMD (Windows and Fedora) — design

## Why

There is no way to find how to uninstall NexusMD, especially on Fedora. The RPM ships no AppStream
metainfo, so GNOME Software never lists it under Installed and there is no Uninstall button; the
only way out is `sudo dnf remove NexusMD`. On Windows a standalone install (one app ticked) is
called e.g. "Git" everywhere except Settings → Apps, where it is still "NexusMD"; the portable
build has no uninstaller at all.

## Goals

- NexusMD can always be found and uninstalled, on Fedora and Windows, however it was installed
  (RPM, AppImage, NSIS installer, portable).
- Uninstalling removes what the app registered (shortcuts, nexusmd:// link, sign-in start, menu
  entries).
- Settings and data are deleted only when the user asks.

Non-goals: macOS, web and mobile builds.

Anti-goal: an uninstall that half-runs — the app quits but stays installed, or data is deleted
without being asked.

## Approaches

1. Show up where people look (AppStream metainfo in the RPM; Windows Apps entry named after what
   is installed). Most reliable, but nothing for AppImage or portable.
2. An "Uninstall NexusMD…" button in Desktop settings. Works for every kind of install; on Fedora
   it depends on pkexec.
3. Both — **chosen**: 1 so it is where people expect, 2 as the fallback that always works.

## Design

### 1. Where people look

- **RPM:** install `/usr/share/metainfo/com.knownexus.nexusmd.metainfo.xml` (type
  `desktop-application`, `<launchable type="desktop-id">nexusmd.desktop</launchable>`). A test
  validates it with `appstreamcli validate` when that tool is present.
- **Windows installer:** for a standalone install, `installer.nsh` writes the app's name as the
  uninstall entry's `DisplayName`; a combined install writes "NexusMD". The uninstaller also
  removes the app's sign-in start (HKCU Run) entry.

### 2. "Uninstall NexusMD…" in Desktop settings

Shown only in an installed copy (not dev). Confirm dialog with "Also delete my settings and data",
off by default.

Install kind is detected in the main process:

| Kind | Detected by | Uninstall |
|---|---|---|
| AppImage | `process.env.APPIMAGE` | unregister nexusmd://, delete AppImage menu entries and the AppImage, data if ticked, quit |
| RPM | linux and `rpm -qf <execPath>` succeeds | `pkexec dnf remove -y <pkg>`; on success delete data if ticked and quit; on cancel/failure stay running and say so |
| Windows installer | win32 and `Uninstall <productName>.exe` beside the exe | start it (with `--delete-app-data` if ticked) detached, quit |
| Windows portable | `process.env.PORTABLE_EXECUTABLE_FILE` | turn off sign-in start and nexusmd://, data if ticked, detached helper waits for exit and deletes the exe, quit |
| none (dev / mac) | otherwise | button hidden |

Data = the userData folder (on Linux both `~/.config/NexusMD` and `~/.config/nexusmd`).

## Testing

RPM and AppImage built and tried on Fedora. The Windows parts get unit tests only and must be
tried on Windows by hand.

## Left to the builder

Exact wording of the dialog; where the row sits in Desktop settings; how the portable helper waits
(e.g. a detached `cmd` loop).
