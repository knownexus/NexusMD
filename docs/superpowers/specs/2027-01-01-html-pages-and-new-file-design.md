# HTML pages in Editor and Documents, and New in Editor

Status: awaiting approval.

## Intent

Open an HTML file in NexusMD and use it as a working page, scripts and saved state included, and edit its
source in the same place. The reference file is `mandoa_guide2.html`: one 9.6 MB page with its own scripts and
fonts, which keeps saved words, edits and theme in `localStorage` and copies text to the clipboard.
Separately, start a new file from inside Editor instead of only opening existing ones.

## Goals

- `.html` and `.htm` files get a **Preview | Edit** switch in Editor, and an **HTML** tool in Documents.
- On desktop a page works as it does in a browser: scripts, storage that survives a restart, clipboard copy,
  in-page links, and images, styles and scripts beside the file.
- Preview shows unsaved edits.
- A page cannot reach NexusMD's data, its desktop bridge, or another page's storage.
- Desktop Editor has a **New** button.

## Non-goals

- Carrying over what a page saved in another browser.
- Persistent storage or neighbouring files for pages on Android.
- Find, text size and app shortcuts inside a rendered page (the page has the keyboard while it has focus).
- A visual HTML editor, or side-by-side editing and preview.
- Changing how HTML inside Markdown is rendered.

## Approaches

1. **Simple isolated frame everywhere.** Least work, but no storage and no neighbouring files.
2. **A private address per page on desktop, the simple frame on Android (chosen).** Pages work fully on desktop,
   for more work and two ways of rendering.
3. A separate embedded browser view. Ruled out: it floats above the app, hiding menus and dialogs.

## Design

### Shared preview

One `HtmlPreview` component in `@nexusmd/ui`, used by Editor and Documents. It uses the private address when the
desktop bridge is there and the simple frame otherwise.

### Desktop: private addresses

- A `nexus-page://<id>/<file name>` scheme. The id is a hash of the file's path, so each file has its own origin
  and finds its storage again next time. A saved document uses its document id; an untitled file a temporary one.
- The preview registers the page's current text with the main process, which serves that text for the page
  itself. Only registered pages are served, and they are dropped when the preview closes.
- Other requests are read from the file's folder and below. Paths that leave it, including through links, are
  refused, and so are names starting with a dot (`.env`, `.ssh`).
- The frame has no desktop bridge and cannot navigate the app window. Web links open in the link window;
  navigation to any other scheme or page is blocked.
- Pages may write to the clipboard and go full screen. Camera, microphone, location, notifications and every
  other permission are refused.
- Pages can use the internet.

### Android: simple frame

- The page's text runs in a sandboxed frame with no origin of its own. A temporary in-memory stand-in for
  `localStorage` and `sessionStorage` is added so pages that use them run, and forget on closing.
- In-page links must work here too.

### Editor

- HTML files on disk open in Preview, as Markdown does. Opening at a line number shows the source.
- Read-only text from elsewhere, such as a file on GitHub, opens as source, so its scripts run only if Preview
  is chosen.
- The size limit for `.html` and `.htm` rises from 5 MB to 25 MB, for reading and saving, on desktop and in
  Android device folders. Other files keep 5 MB. Syntax colouring is off above 5 MB.
- Double-clicked HTML files still open in Editor.

### Documents

- A fourth tool, **HTML**, in the desktop, tablet and phone layouts, with Preview and Edit.
- Saved documents work as in the other tools: autosave, rename, delete, export. They are named by their
  `<title>`, kept per profile like the others, and limited to 2 MB each.
- They sync with the account and can be pinned to Home, as Markdown and JSON documents can. What a page itself stores
  is not synced.
- On desktop, **Open** links to the file on disk: it is never copied into the app, Save writes back to it, a
  change made elsewhere is reported as a conflict, and closing with unsaved changes warns. Changing tool keeps
  the open file and its edits.
- On Android, Open imports a copy. Pages over 2 MB are opened from a device folder in Editor.

### New in Editor (desktop)

- **New** sits before Open file. It opens an empty "Untitled" tab ("Untitled 2" and so on), ready to type in.
- The first Save asks where, starting in the open folder. The tab then becomes that file, and its extension
  decides highlighting, Preview and Prettify. Cancelling leaves the tab as it was.
- Saving over a file open in another tab replaces that tab if it has no unsaved edits, and is refused if it has.
- Closing an untitled tab with text in it asks first.
- Android keeps its existing New controls.

## Testing

- Unit tests for the address handler (containment, links, dot names, unregistered pages), permissions, size
  limits, the untitled-file rules, and both tools.
- A desktop end-to-end test with a small page: scripts run, storage survives a restart, a neighbouring image
  loads, the app's storage and bridge are out of reach, and New then Save creates a file.
- A manual check with the reference file.

## Left to the builder

File layout, message names, and how the linked file is held while another tool is showing.
