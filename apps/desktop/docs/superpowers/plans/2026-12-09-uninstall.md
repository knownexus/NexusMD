# Uninstall NexusMD Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** NexusMD can always be found and uninstalled on Fedora and Windows: GNOME Software lists the RPM, Windows' Apps list names what was installed, and Desktop settings has an "Uninstall NexusMD…" button for every kind of install.

**Architecture:** An AppStream metainfo file ships in the RPM. `installer.nsh` sets the uninstall entry's name and cleans the sign-in start entry on uninstall. A new main-process module, `electron/ipc/uninstall.cjs`, works out how this copy was installed and runs the matching uninstall. It is exposed through preload and the appPrefs adapter to a new row in `DesktopAppCard`.

**Tech Stack:** Electron 43 main process (CommonJS), React renderer, electron-builder 26 (rpm via fpm, NSIS), vitest.

**Spec:** `apps/desktop/docs/superpowers/specs/2026-12-09-uninstall-design.md`

## Global Constraints

- Settings and data are deleted only when the user ticks "Also delete my settings and data"; it is off by default.
- If the uninstall fails or is cancelled, the app keeps running and says so. It never quits while still installed (except where the uninstaller it started takes over: Windows installer).
- The button is hidden when no install kind is detected (dev, macOS).
- Data folders: `app.getPath('userData')`; on Linux also `path.join(app.getPath('appData'), 'nexusmd')`, but only when userData is the default `appData/NexusMD` (so a run with `--user-data-dir` deletes only that folder). Deduplicated.
- Metainfo id `com.knownexus.nexusmd`, launchable `nexusmd.desktop`, installed at `/usr/share/metainfo/com.knownexus.nexusmd.metainfo.xml`.
- Run all tests from `apps/desktop`: `npx vitest run <path>`.

## Review Focus

- pkexec cancelled (exit 126) or wrong password (exit 127): the app stays open and shows "Uninstall cancelled", and no data is deleted. *Task 2 test.*
- `rpm -qf` fails, e.g. the binary isn't owned by any package (a copy unpacked by hand): no "rpm" kind, so the button is hidden rather than running `dnf remove` on nothing. *Task 2 test.*
- `~/.config/mimeapps.list` missing, or holding other handlers: missing is fine; only `x-scheme-handler/nexusmd` lines are removed and every other line is kept byte for byte. *Task 2 test.*
- A Windows install folder with spaces (`C:\Program Files\NexusMD`): the uninstaller is started with the path as a single argv entry, never through a shell string. *Task 2 test.*
- Deleting data when one of the two Linux folders doesn't exist: no error, and the other folder is still deleted. *Task 2 test (`rm` called with `force: true`).*

---

### Task 1: Show up in GNOME Software and in Windows' Apps list

**Files:**
- Create: `apps/desktop/assets/linux/com.knownexus.nexusmd.metainfo.xml`
- Modify: `apps/desktop/package.json` (`build.rpm.fpm`)
- Modify: `apps/desktop/installer/installer.nsh` (`customInstall`, new `customUnInstall`)
- Test: `apps/desktop/build/metainfo.test.js`, `apps/desktop/installer/installer.test.js`

**Interfaces:** none consumed or produced.

- [ ] **Step 1: Write failing tests**

`build/metainfo.test.js`:
- `it('describes the app for GNOME Software')`: parse the XML text, and assert that it contains `<component type="desktop-application">`, `<id>com.knownexus.nexusmd</id>`, `<launchable type="desktop-id">nexusmd.desktop</launchable>`, `<metadata_license>`, `<project_license>MIT</project_license>`, `<name>NexusMD</name>`, a `<summary>` and a `<description>`.
- `it('is installed into /usr/share/metainfo by the rpm')`: `pkg.build.rpm.fpm` contains an entry ending `=/usr/share/metainfo/com.knownexus.nexusmd.metainfo.xml` whose left side resolves to the asset file.
- `it.skipIf(!hasAppstreamcli)('passes appstreamcli validate')`: run `appstreamcli validate --no-net <file>` and expect exit 0.

`installer/installer.test.js`, a new `describe('the Apps list entry')`:
- `nsh` matches `/WriteRegStr SHELL_CONTEXT "\$\{UNINSTALL_REGISTRY_KEY\}" DisplayName "\$NxOneName"/` inside the `$NxCount == 1` block, and a `DisplayName "${PRODUCT_NAME}"` write for the combined case.
- `nsh` contains `!macro customUnInstall`, which deletes the HKCU `Software\Microsoft\Windows\CurrentVersion\Run` values `electron.app.${PRODUCT_NAME}` and `${APP_ID}` (and the same names under `...\Explorer\StartupApproved\Run`), skipped when `${isUpdated}`.

- [ ] **Step 2: Run them and see them fail.** `npx vitest run build/metainfo.test.js installer/installer.test.js`: FAIL on the new cases.

- [ ] **Step 3: Implement**
- Metainfo XML: summary "Markdown editor, Git workspace and work tools in one app"; description from package.json's description; `<url type="homepage">` from package.json's homepage; `<content_rating type="oars-1.1"/>`; `<developer id="com.knownexus"><name>Knownexus</name></developer>`.
- `package.json` `build.rpm`: `{ "fpm": ["assets/linux/com.knownexus.nexusmd.metainfo.xml=/usr/share/metainfo/com.knownexus.nexusmd.metainfo.xml"] }`. fpm resolves the left side against its working directory. If Step 5 shows the file missing from the package, give the path relative to where electron-builder runs fpm, and say which you used in the commit.
- `installer.nsh`: in `customInstall`, write `DisplayName` (standalone → `$NxOneName`; otherwise `${PRODUCT_NAME}`) under `SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}"`. Add `!macro customUnInstall` with `${IfNot} ${isUpdated}` → `DeleteRegValue HKCU ...` for the four values above.

- [ ] **Step 4: Run the tests and see them pass.**

- [ ] **Step 5: Build the RPM and check it.** `npm -w apps/desktop run build:linux`, then `rpm -qlp ../../dist/desktop/release/*.rpm | grep metainfo` should show `/usr/share/metainfo/com.knownexus.nexusmd.metainfo.xml`.

- [ ] **Step 6: Commit** `feat(desktop): list NexusMD in GNOME Software and name the Windows Apps entry after the app`

---

### Task 2: Main process — detect the install kind and uninstall

**Files:**
- Create: `apps/desktop/electron/ipc/uninstall.cjs`
- Test: `apps/desktop/electron/ipc/uninstall.test.js`
- Modify: `apps/desktop/electron/main.cjs` (require plus `uninstallIpc.register(ipcMain, { app })` next to `loginItemIpc.register`)

**Interfaces:**
- Produces:
  - `detectInstall({ platform, env, execPath, exists, rpmPackage }) -> Promise<{ kind: 'appimage'|'rpm'|'nsis'|'portable', target: string } | null>`
    - `exists(path) -> boolean`; `rpmPackage(execPath) -> Promise<string|null>` (package name from `rpm -qf --qf %{NAME}`, null on a non-zero exit)
    - target: AppImage path / rpm package name / uninstaller exe path / portable exe path
    - Order: `env.APPIMAGE` → appimage; win32 with `env.PORTABLE_EXECUTABLE_FILE` → portable; win32 with `Uninstall <productName>.exe` beside execPath → nsis; linux with an rpm package → rpm; otherwise null
  - `stripSchemeHandler(text: string, scheme: string) -> string`: drops every line whose key is `x-scheme-handler/<scheme>`
  - `uninstall(install, { deleteData: boolean }, deps) -> Promise<{ ok: true } | { ok: false, reason: 'cancelled'|'failed', message?: string }>`
    - deps: `{ execFile(cmd, args) -> Promise<{code}>, spawnDetached(cmd, args), rm(path, {recursive, force}), readFile, writeFile, dataDirs: string[], home, app, quit() }`
  - `register(ipcMain, { app })` handles `uninstall:kind` → `kind|null` and `uninstall:run` with `{ deleteData }` → the `uninstall` result. On `ok` it calls `quit()` on the next tick, after the reply goes back.

- [ ] **Step 1: Write failing tests** (fakes for every dep, style as in `login-item.test.js`)
- `detectInstall`: one case per kind; `rpmPackage` returning null on linux gives `null`; APPIMAGE wins over rpm; dev (`execPath` in `node_modules/electron`, nothing exists) gives `null`.
- `stripSchemeHandler`: removes `x-scheme-handler/nexusmd=nexusmd.desktop` from `[Default Applications]` and `[Added Associations]` and leaves all other lines identical; `''` gives `''`.
- rpm: `execFile` called with `('pkexec', ['dnf', 'remove', '-y', 'NexusMD'])`. For codes 126 and 127 the result is `{ok:false, reason:'cancelled'}`, and neither `rm` nor `quit` is called. Any other non-zero code gives `failed`. On 0 with `deleteData` it rms each of `dataDirs` with `{recursive:true, force:true}` and strips the mimeapps file, and the result is `{ok:true}`.
- appimage: rm the AppImage path, rm `~/.local/share/applications/*nexusmd*.desktop` (from a `readdir` dep), strip mimeapps, and rm data only when `deleteData`.
- nsis: `spawnDetached(uninstallerPath, ['--delete-app-data'])` when deleteData, and `[]` otherwise; the path is passed as one argument even with spaces.
- portable: `app.setLoginItemSettings({ openAtLogin: false, path: target })`, `app.removeAsDefaultProtocolClient('nexusmd')`, rm data when asked, then `spawnDetached('cmd.exe', ['/d', '/c', <script>])`, where the script waits for this pid to exit and then deletes `target`.

- [ ] **Step 2: Run and see them fail.** `npx vitest run electron/ipc/uninstall.test.js`

- [ ] **Step 3: Implement `uninstall.cjs`.** Real deps: `child_process.execFile` (resolve with the exit code and never throw), `spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref()`, `fs.promises.rm/readFile/writeFile/readdir`. A missing mimeapps file counts as empty. Portable wait loop: `for /l %i in (0,0,1) do (tasklist /fi "PID eq <pid>" | find "<pid>" >nul || (del /f /q "<exe>" & exit))` with a 1s `timeout /t 1 /nobreak >nul` between checks. `quit` is `app.quit`, which goes through `before-quit` like the tray's Quit, so close-to-tray does not stop it.

- [ ] **Step 4: Run and see them pass.** Then run `npx vitest run electron` and check nothing else broke.

- [ ] **Step 5: Commit** `feat(desktop): uninstall NexusMD from the app (rpm, AppImage, Windows installer, portable)`

---

### Task 3: "Uninstall NexusMD…" in Desktop settings

**Files:**
- Modify: `apps/desktop/electron/preload.cjs` (`getUninstallKind: () => invoke('uninstall:kind')`, `uninstall: (deleteData) => invoke('uninstall:run', { deleteData })`)
- Modify: `apps/desktop/src/adapters/appPrefs.js` (`getUninstallKind()`, `uninstall(deleteData)`, same `api()?.x?.()` style)
- Modify: `apps/desktop/src/desktop-settings.jsx` (`DesktopAppCard`, last row)
- Test: `apps/desktop/src/desktop-settings.test.jsx` (create it if missing; follow any existing `*.test.jsx` in `src`)

**Interfaces:** Consumes Task 2's `uninstall:kind` / `uninstall:run`.

- [ ] **Step 1: Write failing tests** (mock `appPrefsAdapter`)
- No row when `getUninstallKind` resolves `null`.
- With `'rpm'`: the row "Uninstall NexusMD" has an "Uninstall…" button. Clicking it shows the checkbox "Also delete my settings and data" (unchecked) plus "Uninstall" and "Cancel" buttons. "Uninstall" calls `uninstall(false)`; ticking the box first calls `uninstall(true)`.
- `{ok:false, reason:'cancelled'}` shows "Uninstall cancelled. NexusMD is still installed."; `failed` shows "Uninstall failed: <message>". In both cases the buttons work again.
- While it is running, the button reads "Uninstalling…" and is disabled.

- [ ] **Step 2: Run and see them fail.** `npx vitest run src/desktop-settings.test.jsx`

- [ ] **Step 3: Implement.** Row title "Uninstall NexusMD". The description depends on the kind: rpm "Removes the NexusMD package. You'll be asked for your password."; appimage "Deletes this AppImage and its menu entry."; nsis "Opens the Windows uninstaller."; portable "Deletes this portable copy when NexusMD closes." The confirm UI appears inline below the row, with the destructive button in `btn sm danger`.

- [ ] **Step 4: Run and see them pass.**

- [ ] **Step 5: Commit** `feat(desktop): Uninstall NexusMD in Desktop settings`

---

### Task 4: Try it for real on Fedora

- [ ] **Step 1:** Build the RPM (Task 1 Step 5) and install it with `sudo dnf install ./dist/desktop/release/NexusMD-*.rpm`. Run `appstreamcli get com.knownexus.nexusmd` and check that it finds the app. Then open GNOME Software → Installed and check NexusMD is listed (ask the user to confirm if no display is available).
- [ ] **Step 2:** Open Settings → Desktop app → Uninstall… and cancel the password prompt. The app should stay open and show the cancelled message. Then uninstall for real: `rpm -q NexusMD` should report "not installed", the app should have quit, and `~/.config/NexusMD` should still be there.
- [ ] **Step 3:** Copy the AppImage to a scratch folder and run it with `--user-data-dir=$CLAUDE_JOB_DIR/tmp/appimage-data`, so the user's real data is never touched. Uninstall with the delete-data box ticked: the AppImage copy and that scratch data folder should be gone, and `~/.config/NexusMD` should be unchanged. Reinstall the RPM afterwards so the user keeps their app. (`sudo` steps need the user: ask them to run them with `! <command>`.)
- [ ] **Step 4:** Add a short "Uninstalling" section to `installer/README.md` covering Windows' Apps list, the portable build, `sudo dnf remove NexusMD`, and the Settings button. Commit with `docs(desktop): how to uninstall`.
