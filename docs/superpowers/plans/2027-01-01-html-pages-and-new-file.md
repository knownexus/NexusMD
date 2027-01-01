# HTML pages in Editor and Documents, and New in Editor: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** HTML files run as working pages in Editor and Documents, with their source editable, and desktop Editor can start a new file.

**Architecture:** The desktop shell serves each previewed page from its own origin on a `nexus-page://` scheme, holding the page's current text in memory and reading neighbouring files from its folder. A shared `HtmlPreview` component shows that address in an iframe, or a sandboxed `srcdoc` frame where the desktop bridge is missing (Android). Editor and a new HTML tool in Documents both use it.

**Tech Stack:** Electron 43, React 18, CodeMirror 6, Capacitor, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2027-01-01-html-pages-and-new-file-design.md`

## Global Constraints

- HTML means `.html` and `.htm`, any case.
- HTML files may be up to 25 MB (`25 * 1024 * 1024` bytes); every other file keeps 5 MB. Syntax colouring and Prettify are off above 5 MB.
- Saved HTML documents are limited to 2 MB each (`MAX_OPEN_BYTES`).
- A page never gets the desktop bridge, NexusMD's storage or another page's storage.
- Names starting with a dot are never served.
- Page permissions: clipboard write and full screen only.
- Double-clicked HTML files open in Editor. HTML inside Markdown is unchanged.
- No new dependencies.
- Work on a branch, `feat/html-pages`, created before Task 1. The spec and this plan are its first commit.
- Tests run from the repo root with `npx vitest run <path>`. End commit messages with the session's attribution line.

## Review Focus

1. A page calls `window.open('about:blank', 'nexusmd-popout')`. The shell allows that window and it inherits the preload, so the page would reach the desktop bridge. Expected: no bridge in that window. (Tasks 2 and 9)
2. Preview is switched off, or the app window reloads, while a page is still being registered. Expected: nothing stays served. (Tasks 1 and 3)
3. An in-page link (`#section`) in the Android frame, which has no address of its own. Expected: it scrolls there and the app stays put. (Task 3)
4. Typing continues while an untitled file's first save is being written. Expected: the later text is kept and shown as unsaved. (Task 5)
5. A file name with spaces, `#`, `%` or accents. Expected: the page and its neighbours load. (Task 1)

## File Structure

| File | Responsibility |
|---|---|
| `apps/desktop/electron/pages/page-host.cjs` (new) | Registered pages and the response to each `nexus-page:` request. No Electron import. |
| `apps/desktop/electron/pages/page-guard.cjs` (new) | Frame navigation and permission rules. No Electron import. |
| `packages/core/src/modules/html/index.js` (new) | `isHtmlFile`, `htmlAutoName`, `withPageShim`, size constants |
| `packages/ui/src/views/html-preview.jsx` (new) | `HtmlPreview` |
| `packages/ui/src/views/linked-html-file.js` (new) | The one on-disk HTML file open in Documents |
| `packages/ui/src/views/view-html-documents.jsx` (new) | The HTML tool, desktop and tablet |
| `apps/app/src/views/html-phone.jsx` (new) | The HTML tool, phone |

---

### Task 1: Page host

**Files:**
- Create: `apps/desktop/electron/pages/page-host.cjs`
- Test: `apps/desktop/electron/pages/page-host.test.js`

**Interfaces:**
- Produces:
  - `SCHEME = 'nexus-page'`
  - `createPageHost({ fetchFile, realpath = fsp.realpath })` returning `{ open, close, closeOwner, handle }`
  - `open(owner: number, { path?: string, key?: string, name: string, text: string }) -> { url, token }`
  - `close(owner, token)`, `closeOwner(owner)`
  - `handle(request: Request) -> Promise<Response>`
  - `fetchFile(fullPath, request) -> Promise<Response>` is supplied by the shell.

Rules the tests leave implicit:
- Host id: the first 32 hex characters of SHA-256 of `file:<path>` (path lower-cased on Windows and macOS) or `key:<key>`. Exactly one of `path` and `key` is given, otherwise throw. `path` must be absolute and `text` a string.
- URL: `nexus-page://<id>/<encodeURIComponent(name)>?v=<token>`; the token is a random UUID.
- A request for the page's own name is answered from memory: the entry whose token is `v`, otherwise the newest open entry for that host. Headers: `content-type: text/html; charset=utf-8`, `cache-control: no-store`.
- Anything else needs an entry with a `path`. Decode the URL path, refuse it if any segment starts with `.` or contains `\` or NUL, join it to the folder, then compare real paths of folder and file. Check the real path's segments below the folder for leading dots too.
- Every refusal is a plain 404. Only `GET` and `HEAD` are answered; others get 405.

- [ ] **Step 1: Write the failing tests**

```js
const fetchFile = vi.fn(async p => new Response(fs.readFileSync(p)))
const get = url => host.handle(new Request(url))
const at = (url, rel) => new URL(rel, url).href   // what the page's own relative link resolves to

it('serves the text it was given, not the file on disk', async () => {
  const { url } = host.open(1, { path: join(dir, 'a.html'), name: 'a.html', text: '<p>unsaved</p>' })
  const r = await get(url)
  expect(await r.text()).toBe('<p>unsaved</p>')
  expect(r.headers.get('content-type')).toBe('text/html; charset=utf-8')
})
it('gives a file the same origin every time, and another file another', () => {
  expect(new URL(open('a.html').url).host).toBe(new URL(open('a.html').url).host)
  expect(new URL(open('a.html').url).host).not.toBe(new URL(open('b.html').url).host)
})
it('serves neighbours and files in folders below', async () => {
  expect((await get(at(open('a.html').url, 'img/p.png'))).status).toBe(200)
})
it.each(['.env', '.git/config', '%2e%2e/secret.txt', '..%2fsecret.txt', '..%5csecret.txt', 'missing.png', 'a%00.png'])('refuses %s', async rel => {
  expect((await get(at(open('a.html').url, rel))).status).toBe(404)
})
it('refuses a link that leads out of the folder or to a dot file', async () => {
  // out.txt -> ../secret.txt and alias.txt -> .env are created with fs.symlinkSync (skipped where links need admin rights)
  expect((await get(at(open('a.html').url, 'out.txt'))).status).toBe(404)
  expect((await get(at(open('a.html').url, 'alias.txt'))).status).toBe(404)
})
it('serves nothing beside a page that has no path', async () => {
  const { url } = host.open(1, { key: 'doc:x', name: 'x.html', text: 'hi' })
  expect((await get(url)).status).toBe(200)
  expect((await get(at(url, 'p.png'))).status).toBe(404)
})
it('stops serving a page once closed, and all of a window\'s pages with closeOwner', async () => {
  const a = open('a.html'), b = open('b.html')
  host.close(1, a.token)
  expect((await get(a.url)).status).toBe(404)
  expect((await get(b.url)).status).toBe(200)
  host.closeOwner(1)
  expect((await get(b.url)).status).toBe(404)
})
it('keeps the other view of the same file when one closes', async () => {
  const one = open('a.html', 'one'), two = open('a.html', 'two')
  host.close(1, two.token)
  expect(await (await get(one.url)).text()).toBe('one')
})
it.each(['my page #1.html', '100%.html', 'guía.html'])('serves %s and its neighbours', async name => {
  const { url } = open(name, 'x')
  expect(await (await get(url)).text()).toBe('x')
  expect((await get(at(url, 'img/p.png'))).status).toBe(200)
})
it('refuses a relative path and a page with neither path nor key', () => {
  expect(() => host.open(1, { path: 'a.html', name: 'a.html', text: '' })).toThrow()
  expect(() => host.open(1, { name: 'a.html', text: '' })).toThrow()
})
it('answers only GET and HEAD', async () => {
  expect((await host.handle(new Request(open('a.html').url, { method: 'POST', body: 'x' }))).status).toBe(405)
})
```

- [ ] **Step 2: Run them.** `npx vitest run apps/desktop/electron/pages/page-host.test.js`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `page-host.cjs`** to the interface and rules above.
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(desktop): serve HTML pages from their own addresses`

---

### Task 2: Page rules, and wiring the shell

**Files:**
- Create: `apps/desktop/electron/pages/page-guard.cjs`, `apps/desktop/electron/pages/index.cjs`
- Modify: `apps/desktop/electron/main.cjs` (before `whenReady`; window creation near line 342; IPC registration near line 515), `apps/desktop/electron/preload.cjs` (after `picker`), `apps/desktop/electron/ipc/picker.cjs`, `apps/desktop/src/adapters/picker.js`
- Test: `apps/desktop/electron/pages/page-guard.test.js`, `apps/desktop/electron/ipc/picker.test.js`, `apps/desktop/electron/preload.test.js`

**Interfaces:**
- Consumes: Task 1's `SCHEME` and `createPageHost`.
- Produces:
  - `createFrameGuard({ openLink, isAllowedUrl }) -> (details) => void`, for `will-frame-navigate`
  - `pagePermission(permission, isMainFrame) -> boolean`
  - `registerPageScheme(protocol)`, called before the app is ready
  - `registerPages({ ipcMain, protocol, session, net, isAppContents, log })`, called once ready
  - Renderer: `window.electronAPI.pages.open({ path?, key?, name, text }) -> Promise<{ url, token }>` and `pages.close(token) -> Promise<void>`
  - Renderer: `picker.pickSavePath({ name, folder? }) -> Promise<string | null>` on both `window.electronAPI.picker` and `pickerAdapter`

- [ ] **Step 1: Write the failing tests**

```js
// page-guard.test.js. `frame` is a page's own frame (its parent is the app's main frame).
const go = (url, over = {}) => { const d = { url, isMainFrame: false, frame, preventDefault: vi.fn(), ...over }; guard(d); return d.preventDefault.mock.calls.length > 0 }
const frame = { url: 'nexus-page://aaa/a.html?v=1', parent: { parent: null } }

it('lets a page move within its own address', () => expect(go('nexus-page://aaa/b.html')).toBe(false))
it('blocks another page\'s address', () => expect(go('nexus-page://bbb/b.html')).toBe(true))
it('opens web links in the link window instead', () => {
  expect(go('https://example.com/')).toBe(true)
  expect(openLink).toHaveBeenCalledWith('https://example.com/')
})
it.each(['file:///etc/passwd', 'vscode://x', 'mailto:a@b.c', 'data:text/html,x'])('blocks %s', url => {
  expect(go(url)).toBe(true); expect(openLink).not.toHaveBeenCalled()
})
it('leaves the app\'s main frame and frames inside a page alone', () => {
  expect(go('https://example.com/', { isMainFrame: true })).toBe(false)
  expect(go('https://example.com/', { frame: { url: '', parent: frame } })).toBe(false)
})
it('lets a new frame load a page for the first time', () =>
  expect(go('nexus-page://aaa/a.html?v=1', { frame: { url: '', parent: { parent: null } } })).toBe(false))

it('allows pages clipboard write and full screen only, and the app what it had', () => {
  for (const p of ['clipboard-sanitized-write', 'fullscreen']) expect(pagePermission(p, false)).toBe(true)
  for (const p of ['media', 'geolocation', 'notifications', 'clipboard-read', 'openExternal', 'midi']) expect(pagePermission(p, false)).toBe(false)
  expect(pagePermission('notifications', true)).toBe(true)
})

// picker.test.js
it('asks where to save and gives the path without writing anything', async () => {
  dialog.showSaveDialog.mockResolvedValueOnce({ canceled: false, filePath: target })
  expect(await handlers['picker:pickSavePath'](null, { name: 'Untitled', folder: dir })).toBe(target)
  expect(dialog.showSaveDialog.mock.calls.at(-1)[1].defaultPath).toBe(path.join(dir, 'Untitled'))
  expect(fs.existsSync(target)).toBe(false)
})
it('gives null when cancelled', async () => {
  dialog.showSaveDialog.mockResolvedValueOnce({ canceled: true, filePath: '' })
  expect(await handlers['picker:pickSavePath'](null, { name: 'Untitled' })).toBeNull()
})
```

In `preload.test.js`, follow its existing style to assert that `pages.open` invokes `pages:open`, `pages.close` invokes `pages:close`, and `picker.pickSavePath` invokes `picker:pickSavePath`.

- [ ] **Step 2: Run the three files.** Expected: the new tests FAIL.
- [ ] **Step 3: Implement the guard, the permission rule and the picker.**
- [ ] **Step 4: Wire the shell.**
  - `registerPageScheme` uses `protocol.registerSchemesAsPrivileged` with `standard`, `secure`, `supportFetchAPI` and `stream` true. Do not set `bypassCSP`.
  - `fetchFile` is `net.fetch(pathToFileURL(full).href, { headers: request.headers, bypassCustomProtocolHandlers: true })`, so media can be read in ranges.
  - `pages:open` and `pages:close` use `event.sender.id` as the owner and accept only an `isAppContents` sender. Call `closeOwner` when that sender is destroyed or its main frame starts a cross-document navigation (the `onNavigation` check in `modules/editor/src/main/index.cjs` shows how to tell).
  - Set both the permission request handler and the permission check handler on the default session. Apply `pagePermission` only when the contents are the app window's; answer `true`, Electron's default, for all others.
  - Attach the frame guard to the main window's `will-frame-navigate`.
  - Add `webPreferences: { preload: undefined }` to `popoutOptions`, so a pop-out has no bridge. Confirm with Task 9's test; if Electron still inherits the preload, set an empty preload file instead.
- [ ] **Step 5: Run `npx vitest run apps/desktop/electron`.** Expected: PASS.
- [ ] **Step 6: Commit.** `feat(desktop): page addresses, their permissions and a save-location picker`

---

### Task 3: Shared HTML helpers and preview

**Files:**
- Create: `packages/core/src/modules/html/index.js`, `packages/ui/src/views/html-preview.jsx`
- Modify: `packages/core/src/index.js`, `packages/ui/src/index.js`, `packages/ui/src/tweaks-panel.jsx` (its `message` listener)
- Test: `packages/core/src/modules/html/html.test.js`, `packages/ui/src/views/html-preview.test.jsx`

**Interfaces:**
- Consumes: `window.electronAPI.pages` from Task 2.
- Produces:
  - `isHtmlFile({ name, type }) -> boolean` (the type `text/html` counts too)
  - `htmlAutoName(text) -> string`
  - `MAX_HTML_BYTES = 25 * 1024 * 1024`, `MAX_TEXT_BYTES = 5 * 1024 * 1024`
  - `withPageShim(html) -> string`
  - `<HtmlPreview html name path={null} pageKey={null} className />`; the iframe's title is `Preview of <name>`

- [ ] **Step 1: Write the failing tests**

```js
// html.test.js
it('names a page by its title', () => {
  expect(htmlAutoName('<title>\n Mando\'a &amp; Guide </title>')).toBe("Mando'a & Guide")
  expect(htmlAutoName('<p>x</p>')).toBe('Untitled')
  expect(htmlAutoName(`<title>${'x'.repeat(200)}</title>`)).toHaveLength(80)
})
it('knows HTML by name or type', () => {
  expect(isHtmlFile({ name: 'A.HTM' })).toBe(true)
  expect(isHtmlFile({ name: 'x', type: 'text/html; charset=utf-8' })).toBe(true)
  expect(isHtmlFile({ name: 'a.html.txt' })).toBe(false)
})
it('puts the stand-in before the page\'s first script and keeps the doctype first', () => {
  const out = withPageShim('<!-- <head> --><!DOCTYPE html><html lang="en"><head><script>first()</script></head></html>')
  expect(out.indexOf('<!DOCTYPE')).toBeLessThan(out.indexOf('data-nexus-shim'))
  expect(out.indexOf('data-nexus-shim')).toBeLessThan(out.indexOf('first()'))
})
it('handles a fragment with no html or head', () => expect(withPageShim('<p>x</p>')).toMatch(/^<script data-nexus-shim>.*<p>x<\/p>$/s))

// html-preview.test.jsx
describe('on desktop', () => {
  it('registers the page and shows its address', async () => {
    render(<HtmlPreview html="<p>x</p>" name="a.html" path="/d/a.html"/>)
    await waitFor(() => expect(screen.getByTitle('Preview of a.html')).toHaveAttribute('src', 'nexus-page://aaa/a.html?v=t1'))
    expect(pages.open).toHaveBeenCalledWith({ path: '/d/a.html', name: 'a.html', text: '<p>x</p>' })
  })
  it('closes the page when it goes away, even before it finished opening', async () => {
    const { unmount } = render(<HtmlPreview html="x" name="a.html" path="/d/a.html"/>)
    unmount()
    await waitFor(() => expect(pages.close).toHaveBeenCalledWith('t1'))
  })
  it('shows a message when the page cannot be opened', async () => {
    pages.open.mockRejectedValueOnce(new Error('nope'))
    render(<HtmlPreview html="x" name="a.html" path="/d/a.html"/>)
    expect(await screen.findByRole('alert')).toHaveTextContent('This page could not be shown.')
  })
})
describe('without the desktop bridge', () => {
  it('runs scripts in a frame with no origin of its own', () => {
    render(<HtmlPreview html="<p>x</p>" name="a.html" pageKey="doc:1"/>)
    const f = screen.getByTitle('Preview of a.html')
    expect(f.getAttribute('sandbox').split(' ').sort()).toEqual(['allow-forms', 'allow-modals', 'allow-popups', 'allow-scripts'])
    expect(f.getAttribute('srcdoc')).toContain('data-nexus-shim')
  })
  it('opens a link only when its own frame asks, after a tap, and only to the web', () => {
    // dispatch MessageEvents with { type: 'nexusmd:page-link', url }: wrong source, no user activation, javascript: URL, then a good one
    expect(window.open).toHaveBeenCalledTimes(1)
    expect(window.open).toHaveBeenCalledWith('https://example.com/', '_blank', 'noopener')
  })
})
```

- [ ] **Step 2: Run both files.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Desktop iframe: `sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-downloads"`, `allow="clipboard-write; fullscreen"`. Both kinds of frame have a white background, since many pages assume one.
  - Key the iframe by its URL. A reused frame moving to another page's address would be stopped by the frame guard.
  - The shim insertion point is after the leading run of whitespace, comments, doctype, `<html>` and `<head>`, matched with one anchored pattern.
  - The shim defines in-memory `localStorage` and `sessionStorage` (`getItem`, `setItem`, `removeItem`, `clear`, `key`, `length`) on `window`. It also handles clicks nobody has prevented: for `a[href^="#"]`, prevent the default and set `location.hash`; for an `http(s)` link, prevent the default and post `{ type: 'nexusmd:page-link', url }` to the parent.
  - The parent checks `event.source`, the scheme and `navigator.userActivation?.isActive` before opening.
  - The tweaks panel ignores messages whose `source` is neither `window` nor `window.parent`, so a page cannot drive it.
- [ ] **Step 4: Run `npx vitest run packages/core/src/modules/html packages/ui/src/views/html-preview.test.jsx packages/ui`.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(ui): a shared preview that runs HTML pages`

---

### Task 4: HTML in Editor, and the larger limit

**Files:**
- Modify: `modules/editor/src/renderer/editor-app.jsx`, `modules/editor/src/renderer/editor.css`, `modules/editor/src/main/editor-files.cjs`, `apps/app/src/adapters/editor-saf.js`, `apps/app/android/app/src/main/java/com/knownexus/nexus/SafFolderPlugin.java`
- Test: `modules/editor/src/renderer/editor-app.test.jsx`, `modules/editor/src/main/editor-files.test.js`, `apps/app/src/adapters/editor-saf.test.js`

**Interfaces:**
- Consumes: `HtmlPreview`, `isHtmlFile`, `MAX_HTML_BYTES`, `MAX_TEXT_BYTES`.
- Produces: `maxBytesFor(name) -> number`, exported from `editor-files.cjs`.

- [ ] **Step 1: Write the failing tests**

```js
// editor-app.test.jsx, using its existing store and api helpers
it('opens an HTML file on disk as a page, with its source a click away', async () => {
  await openFile('/d/a.html', '<p>hi</p>')
  expect(await screen.findByTitle('Preview of a.html')).toBeInTheDocument()
  expect(screen.queryByRole('group', { name: /text size/i })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  expect(screen.getByRole('textbox', { name: 'Editing a.html' })).toBeInTheDocument()
})
it('shows unsaved edits in the preview', async () => { /* setText, switch to Preview */ expect(frame).toHaveAttribute('srcdoc', expect.stringContaining('edited')) })
it('opens read-only HTML from elsewhere as source', () => {
  act(() => store.openText({ id: 'gh:1', name: 'a.html', text: '<script>x()</script>' }))
  expect(screen.queryByTitle('Preview of a.html')).toBeNull()
  expect(screen.getByRole('button', { name: 'Preview' })).toBeInTheDocument()
})
it('shows the source when opened at a line', async () => { await act(() => store.openPath('/d/a.html', { line: 3 })); expect(screen.queryByTitle('Preview of a.html')).toBeNull() })
it('turns Prettify off above 5 MB', async () => { /* 5 MB + 1 of text in a.html, Edit view */ expect(screen.getByRole('button', { name: 'Prettify' })).toBeDisabled() })

// editor-files.test.js
it('reads and saves HTML up to 25 MB, other files up to 5 MB', async () => {
  const text = 'x'.repeat(MAX_READ_BYTES + 1)
  fs.writeFileSync(at('big.HTML'), text); fs.writeFileSync(at('big.txt'), text)
  const r = await read(at('big.HTML'))
  expect((await write(at('big.HTML'), r.text + 'y', { expectedStamp: r.stamp })).ok).toBe(true)
  await expect(read(at('big.txt'))).rejects.toThrow(/too large/)
  expect(maxBytesFor('a.htm')).toBe(25 * 1024 * 1024)
})
```

Add the same two-sided limit test to `editor-saf.test.js` against its fake plugin.

- [ ] **Step 2: Run the three files.** Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
  - Default view: Markdown is `preview`; HTML is `preview`, or `source` when `doc.readOnly`. `doc.view` still wins.
  - Give `HtmlPreview` `path` for a file on disk, or `pageKey={'text:' + doc.path}` for read-only text.
  - Above `MAX_TEXT_BYTES` pass `language={null}` and disable Prettify with the title "Too large to tidy here".
  - In Java, choose the limit from the file's name in `readText`, both for the length check and for the bytes read.
- [ ] **Step 4: Run `npx vitest run modules/editor apps/app/src/adapters`.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(editor): HTML files open as working pages`

---

### Task 5: New in Editor

**Files:**
- Modify: `modules/editor/src/renderer/editor-store.js`, `modules/editor/src/renderer/editor-app.jsx`
- Test: `modules/editor/src/renderer/editor-store.test.js`, `modules/editor/src/renderer/editor-app.test.jsx`

**Interfaces:**
- Consumes: `host.adapters.picker.pickSavePath({ name, folder })`.
- Produces on the store: `newFile() -> id`, `saveAs(id, path) -> Promise<boolean>`. Every doc gains `uid` (a number that never changes, used for React keys) and `untitled: boolean`. An untitled doc's `path` is `untitled:<uid>`.

- [ ] **Step 1: Write the failing tests**

```js
// editor-store.test.js
it('numbers untitled files with the lowest free number', () => {
  const a = store.newFile(); store.newFile()
  expect(names()).toEqual(['Untitled', 'Untitled 2'])
  store.close(a); store.newFile()
  expect(names()).toEqual(['Untitled 2', 'Untitled'])
})
it('becomes the saved file, keeping its place, its uid and the source view', async () => {
  const id = store.newFile(); store.setText(id, '<p>x</p>')
  const { uid } = doc(id)
  expect(await store.saveAs(id, '/d/a.html')).toBe(true)
  expect(doc('/d/a.html')).toMatchObject({ uid, name: 'a.html', untitled: false, saved: '<p>x</p>', stamp: 's1', view: 'source' })
  expect(store.getState().active).toBe('/d/a.html')
  expect(store.getState().recent.files[0]).toBe('/d/a.html')
  expect(api.write).toHaveBeenCalledWith('/d/a.html', '<p>x</p>', { expectedStamp: null, overwrite: true, bom: false })
})
it('keeps what was typed during the save as unsaved', async () => {
  // hold api.write, setText(id, 'ab') while it runs, release
  expect(doc('/d/a.txt')).toMatchObject({ text: 'ab', saved: 'a' })
})
it('stays untitled when the write fails', async () => {
  api.write.mockRejectedValueOnce(new Error('no room'))
  expect(await store.saveAs(id, '/d/a.txt')).toBe(false)
  expect(doc(id)).toMatchObject({ untitled: true, error: 'no room', saving: false })
})
it('replaces an open tab for that file when it has no unsaved edits, and refuses when it has', async () => {
  // a.txt open and clean: one tab for /d/a.txt remains after saveAs. b.txt open and edited:
  expect(await store.saveAs(id, '/d/b.txt')).toBe(false)
  expect(doc(id).error).toBe('b.txt is open with unsaved changes. Save or close it first.')
  expect(api.write).not.toHaveBeenCalledWith('/d/b.txt', expect.anything(), expect.anything())
})

// editor-app.test.jsx
it('offers New only where a save location can be picked', () => { /* host without pickSavePath */ expect(screen.queryByRole('button', { name: 'New' })).toBeNull() })
it('asks where on the first save, starting in the open folder', async () => {
  // store.openFolder('/d'), click New, type, click Save
  expect(picker.pickSavePath).toHaveBeenCalledWith({ name: 'Untitled', folder: '/d' })
  expect(await screen.findByRole('tab', { name: /a\.txt/ })).toBeInTheDocument()
})
it('changes nothing when the save is cancelled', async () => { /* pickSavePath -> null, via Ctrl+S */ expect(api.write).not.toHaveBeenCalled(); expect(screen.getByRole('tab', { name: /Untitled/ })).toBeInTheDocument() })
it('asks before closing an untitled file with text, and not an empty one', () => { /* close each */ })
```

- [ ] **Step 2: Run both files.** Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
  - Route the Save button and Ctrl+S through one `saveDoc(doc)` in `EditorApp`, which picks a path first for an untitled doc.
  - Key `Tab`, `DocPane` and `EditPane` by `uid`, so undo history and the cursor survive the first save.
  - An untitled doc shows "Not saved yet" in place of its path, has no Pin button, and can be saved while empty.
  - **New** comes before "Open file…". With New available, the empty screen reads "Start a new file, or open a file or a folder."
- [ ] **Step 4: Run `npx vitest run modules/editor apps/app/src/editor-shortcut.test.jsx`.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(editor): start a new file`

---

### Task 6: The HTML file open from disk in Documents

**Files:**
- Create: `packages/ui/src/views/linked-html-file.js`
- Modify: `packages/core/src/modules/devenv/profile.js` (add `majorityEol` beside `toLf`), `modules/editor/src/renderer/editor-store.js` (import it and re-export it), `packages/ui/src/index.js`
- Test: `packages/ui/src/views/linked-html-file.test.js`

**Interfaces:**
- Produces:
  - `createLinkedHtmlFile({ api = () => window.electronAPI?.editor })` and the app-wide `linkedHtmlFile`
  - `getSnapshot() -> null | { path, name, text, saved, eol, bom, stamp, saving, conflict, error }`, `subscribe(fn)`
  - `open(path) -> Promise<void>` (rejects with a message), `setText(text)`, `save({ overwrite = false }) -> Promise<boolean>`, `reload() -> Promise<void>`, `close()`, `unsavedName() -> string | null`

- [ ] **Step 1: Write the failing tests**

```js
it('writes back with the file\'s own line endings and stamp', async () => {
  api.read.mockResolvedValue({ text: 'a\r\nb\r\n', stamp: 's1', bom: true })
  await f.open('/d/a.html'); f.setText('a\nc\n')
  expect(f.unsavedName()).toBe('a.html')
  expect(await f.save()).toBe(true)
  expect(api.write).toHaveBeenCalledWith('/d/a.html', 'a\r\nc\r\n', { expectedStamp: 's1', overwrite: false, bom: true })
  expect(f.unsavedName()).toBeNull()
})
it('keeps the edits and reports a conflict when the file changed', async () => {
  api.write.mockResolvedValue({ ok: false, conflict: true })
  expect(await f.save()).toBe(false)
  expect(f.getSnapshot()).toMatchObject({ conflict: true, text: 'mine' })
})
it('keeps text typed during a save as unsaved', async () => { /* hold write */ expect(f.unsavedName()).toBe('a.html') })
it('keeps the open file when another cannot be read', async () => {
  api.read.mockResolvedValueOnce({ missing: true })
  await expect(f.open('/d/gone.html')).rejects.toThrow('gone.html no longer exists.')
  expect(f.getSnapshot().path).toBe('/d/a.html')
})
```

- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Implement,** moving `majorityEol` without changing it.
- [ ] **Step 4: Run `npx vitest run packages/ui/src/views/linked-html-file.test.js modules/editor packages/core`.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(documents): keep an HTML file linked to disk`

---

### Task 7: The HTML tool in Documents (desktop and tablet)

**Files:**
- Create: `packages/ui/src/views/view-html-documents.jsx`
- Modify: `packages/ui/src/views/view-documents.jsx`, `modules/documents/src/renderer/unsaved.js`, `modules/documents/src/renderer/index.js`
- Test: `packages/ui/src/views/view-html-documents.test.jsx`, `packages/ui/tests/documents-view.test.jsx`, `modules/documents/src/renderer/close-warning.test.jsx`

**Interfaces:**
- Consumes: `useDocumentAutosave`, `DocumentsModal`, `ToolBarRow`, `useDocumentsBarSave`, `HtmlPreview`, `linkedHtmlFile`, `htmlAutoName`, `MAX_OPEN_BYTES`.
- Produces: `<HtmlDocumentsView active openNewest openDocId file={linkedHtmlFile} />`; tool id `html`, label `HTML`, placed after Markdown; storage key `html_documents` (a plain array, as JSON uses).

- [ ] **Step 1: Write the failing tests**

```jsx
it('saves as you type, named by the title', async () => {
  type('<title>My page</title>'); vi.advanceTimersByTime(1500)
  expect(stored('html_documents')).toMatchObject([{ autoName: 'My page', content: '<title>My page</title>' }])
})
it('previews what is being edited', () => { /* type, click Preview */ expect(frame).toHaveAttribute('srcdoc', expect.stringContaining('My page')) })
it('opens a file from disk as a page, without copying it into the app', async () => {
  // electronAPI.picker.pickFile -> { path: '/d/big.html' }; editor.read -> 3 MB of text; click Open
  expect(await screen.findByTitle('Preview of big.html')).toBeInTheDocument()
  expect(localStorage.getItem(key('html_documents')) ?? '').not.toContain('big')
})
it('keeps the open file and its edits when the tool changes', async () => { /* edit, JSON tab, HTML tab */ expect(textarea().value).toBe('edited') })
it('asks before replacing a file that has unsaved edits', async () => { /* confirm -> false, click Open */ expect(file.getSnapshot().text).toBe('edited') })
it('offers the disk version or mine on a conflict', async () => {
  expect(await screen.findByRole('button', { name: 'Load the disk version' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Overwrite it with mine' }))
  expect(api.write).toHaveBeenLastCalledWith('/d/a.html', 'mine', expect.objectContaining({ overwrite: true }))
})
it('does not save a document over 2 MB, and says so', () => {
  expect(screen.getByRole('alert')).toHaveTextContent('Too large to keep in the app (2 MB). Export it to save it as a file.')
})
// close-warning.test.jsx
it('warns about an HTML file with unsaved changes, whichever tool is showing', () => expect(warning()).toBe('Unsaved changes to a.html will be lost.'))
```

- [ ] **Step 2: Run the three files.** Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
  - Toolbar, in order: the Preview/Edit switch, New, Documents, Open, Export, and Save when a file is linked. New documents start in Edit; anything opened starts in Preview.
  - The source is a `textarea` with Find, as the JSON tool has. Ctrl+S saves a linked file and does nothing else for saved documents; the listener is on only while `active`.
  - Open uses `electronAPI.picker.pickFile({ ext: 'html', pathOnly: true })` when both the picker and `electronAPI.editor` are there. Otherwise (tablet, or desktop without Editor installed) it is a file input that imports a copy as a saved document, refusing one over 2 MB with the message above.
  - The `ext` filter must also show `.htm`: let `picker:pickFile` accept a comma-separated `ext`, with a test in `picker.test.js`.
  - A saved document's page key is `getProfileKey('html_documents') + '#' + id`; one not yet saved uses `'draft'`. A linked file passes its `path`.
  - Implement the 2 MB rule by having `isEmpty` also return true above the limit. This stops autosave without changing the shared hook.
  - Export downloads `<name>.html`.
  - `closeWarning` uses the JSON file's name, then `linkedHtmlFile.unsavedName()`. `activate` adds a `beforeunload` guard for the linked file, as Editor does for its own.
- [ ] **Step 4: Run `npx vitest run packages/ui modules/documents apps/desktop/electron/ipc/picker.test.js`.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(documents): an HTML tool`

---

### Task 8: Phone, sync and Home shortcuts

**Files:**
- Create: `apps/app/src/views/html-phone.jsx`
- Modify: `apps/app/src/views/docs-frame.jsx` (`TOOLS`), `apps/app/src/views/documents-phone.jsx`, `apps/app/src/shortcut-host.js`, `apps/app/src/shortcut-sources.js`, `packages/core/src/modules/shortcuts/index.js`, `packages/core/src/modules/account/key-registry.js`, `packages/core/src/modules/account/sync-labels.js`, `modules/documents/src/renderer/opened.js` (`STORE_KEYS`), `modules/work/src/renderer/home-widgets.jsx`, `modules/work/src/renderer/shortcut-sources.js`
- Test: the existing test beside each (`documents-phone.test.jsx`, both `shortcut-sources.test.js`, `shortcut-host.test.js`, `packages/core/tests/shortcuts.test.js`, `packages/core/tests/account-key-registry.test.js`, `packages/ui/tests/sync-labels-ui.test.jsx`, `opened.test.js`, `home-widgets.test.jsx`)

**Interfaces:**
- Consumes: `html_documents`, `HtmlPreview`, `ToolFrame`, `DocsSheet`, `PinDocButton`.
- Produces: `<HtmlPhone tool setTool onFlash openDocId />`; shortcut tool `'html'`.

- [ ] **Step 1: Write the failing tests**

```js
// For each place a JSON document is covered, add the HTML equivalent. The fixed values:
expect(DOC_TOOLS).toEqual(['markdown', 'json', 'html'])
expect(shortcutTitle({ target: 'doc', tool: 'html', docId: 'd' })).toBe('HTML document')
expect(shortcutSub({ target: 'doc', tool: 'html', docId: 'd' })).toBe('HTML')
expect(describeSyncItem('nexusmd:p.P1.html_documents#a1', { id: 'a1', name: 'Guide' })).toBe('HTML document: Guide')
expect(openedFiles.openDoc({ tool: 'html', docId: 'd' })).toEqual({ ok: true })   // with d in html_documents
// The key registry splits html_documents into one item per record, as it does json_editor_documents.
// Shortcut sources: { id: 'doc-html', label: 'HTML document', desc: 'A saved HTML document' }

// documents-phone.test.jsx
it('edits, previews and saves an HTML document', () => { /* HTML tool, type, Preview */ expect(screen.getByTitle(/^Preview of/)).toBeInTheDocument() })
it('opens the document a Home shortcut names', () => { /* openedTool 'html', openDocId */ })
it('refuses an import over 2 MB and says where to open it', async () => {
  expect(onFlash).toHaveBeenCalledWith('That page is over 2 MB. Open its folder in Editor instead.', 'alert')
})
```

- [ ] **Step 2: Run the listed files.** Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** Model `HtmlPhone` on `JsonPhone`, with Edit and Preview and an import button using `pickerAdapter.pickFile`. It starts in Preview when it resumes or opens a document and in Edit for a new one. Put HTML after Markdown in `TOOLS`.
- [ ] **Step 4: Run `npx vitest run`.** Expected: the whole suite PASSES.
- [ ] **Step 5: Commit.** `feat(documents): HTML documents on the phone, in sync and on Home`

---

### Task 9: The real app

**Files:**
- Create: `apps/desktop/e2e/html-pages.spec.js`
- Modify: `apps/desktop/e2e/launch.js` (optional `userData`; `close()` then leaves that folder alone)

**Interfaces:**
- Consumes: everything above, and `withApps` copied from `editor.spec.js`.

- [ ] **Step 1: Write the tests.** `page.html` shows a counter it keeps in `localStorage`, a neighbouring `dot.png`, a `#end` link and a web link.

```js
test('a page runs, loads its neighbours and remembers what it stored', async () => {
  // launch with [page.html] and a userData folder, close, launch again with the same folder
  await expect(frame.locator('#count')).toHaveText('1')
  expect(await frame.locator('img').evaluate(i => i.naturalWidth)).toBeGreaterThan(0)
  // second launch: the stored count is read back and raised
  await expect(frame2.locator('#count')).not.toHaveText('1')
})
test('a page cannot reach the app', async () => {
  const seen = await page.evaluate(() => {
    const tryIt = f => { try { return f() } catch { return 'blocked' } }
    const w = tryIt(() => window.open('about:blank', 'nexusmd-popout'))
    return { bridge: typeof window.electronAPI, parent: tryIt(() => window.parent.localStorage.length), popout: tryIt(() => typeof w?.electronAPI), own: Object.keys(localStorage).filter(k => k.startsWith('nexusmd')) }
  })
  expect(seen).toEqual({ bridge: 'undefined', parent: 'blocked', popout: 'undefined', own: [] })
})
test('a web link leaves the page where it is', async () => { /* replace linkWindow's target with a local http server; click */ expect(page.url()).toMatch(/^nexus-page:/) })
test('New, type, Save creates the file', async () => {
  // stub the 'picker:pickSavePath' handler as bruno-import.spec.js stubs pickDirectory
  await expect.poll(() => readFileSync(target, 'utf8')).toBe('<p>new</p>')
  await win.getByRole('button', { name: 'Preview' }).click()
  await expect(win.frameLocator('iframe[title="Preview of new.html"]').locator('p')).toHaveText('new')
})
```

`launchApp` reloads the window once, so compare the counter before and after the second launch rather than assuming an exact number.

- [ ] **Step 2: Run `npm -w apps/desktop run e2e -- html-pages editor`.** Expected: PASS. Fix what fails in the task that owns it. Also run the existing pop-out test, since Task 2 changed that window.
- [ ] **Step 3: Check the reference file by hand** on a copy of `~/Documents/mandoa_guide2.html`, never the original. In Editor and in Documents: it renders, a saved word and the theme survive a restart, copy works, the section links scroll, and Edit opens and scrolls without freezing. Record anything slow.
- [ ] **Step 4: Check Android** on a device or emulator: open the copy from a device folder in Editor; check the page runs, section links scroll and a web link opens the browser. If no device is available, say so in the hand-off; do not report it as done.
- [ ] **Step 5: Commit.** `test(desktop): HTML pages in the real app`
