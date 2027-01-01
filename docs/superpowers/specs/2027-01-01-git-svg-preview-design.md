# SVG preview in the git file views

**Status:** approved 2027-01-01. Small change.

**Intent:** an SVG opened in any git file view can be seen as a drawing and as source, the way Markdown already can.

**Design**
- Desktop, GitHub tab Files: Source / Preview for `.svg`, starting on Source.
- Android file viewer (GitHub and Azure DevOps): Rendered / Raw for `.svg`, starting on Rendered. A search result opens the raw line.
- Desktop, local Files tab: Source / Preview for `.svg`, starting on the picture as today. A search result opens the source.
- The drawing is made from the text already loaded; no extra requests on GitHub or Android.
- An SVG that cannot be drawn says so; its source stays available.

**Constraint:** repository files are untrusted, so the SVG is only ever drawn through `<img>` with a data URL, never put inline in the page. Scripts do not run and external fonts or images do not load.

**Approaches**
- `<img>` with a data URL (picked): safe, and reuses the existing image view.
- Inline SVG with a sanitizer: external resources could work, but it depends on the sanitizer being perfect.
- Fetching the file again as binary: would also cover PNGs, but needs new requests and is a larger change.

**Non-goals:** other image types on GitHub or Android; the desktop edit window; diffs (already show both).
