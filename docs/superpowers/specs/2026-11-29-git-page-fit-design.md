# Git page: hide the repository list, fit narrow windows, preview text size

## Intent

On the desktop Git page in a window about 1000px wide, the repository list, wide margins and stacked header text leave the
file preview too narrow to read. Let the list be hidden, make what remains fit, and let the preview's text size be changed.

## Goals

- Hide and show the repository list on the GitHub view, as the Local view already can.
- With the list hidden, change repository from the repository name.
- Nothing overlaps, and the Files tab uses the whole window.
- Change the file preview's text size.

## Non-goals

- A strip or icon rail in place of the hidden list.
- Text size for diffs, the file tree or the rest of the page.
- Changes to the Android app or the web app's own screens.

## Approaches

- **A. Hide the list, switch from the repository name (chosen).** Full width for the files; changing repository is one menu away.
- **B. Shrink the list to a labelled strip,** like File details. Matches that panel, but costs width and switching means reopening it.

## Design

### Hiding the list

- The top-bar list button the Local view uses ("Hide repositories" / "Show repositories") also appears on the GitHub view.
- One saved setting covers both views.
- On GitHub with the list hidden, the repository name is a menu ("owner/name ▾") listing every repository with its open pull
  request count, the current one ticked. With the list shown, the name is plain text.
- The Local view keeps its existing "Switch ▾" beside the branch name.

### Fitting the window

- The "Local" button sits on the line with the pull request and issue counts, clear of the repository name.
- The header's counts read along one line, moving below the name when there is no room beside it.
- On the GitHub Files tab the files box fills the height and width of the window, with margins about half today's.
- The file tree takes at most 35% of the files box; its dragged width still applies below that.
- The preview's path bar wraps to a second line when narrow, so the file name stays readable.

### Preview text size

- A−, the percentage (click for 100%) and A+ in the preview's path bar; Ctrl+scroll over the preview does the same.
- Applies to both Source and rendered Preview, in the Local and GitHub Files tabs.
- Steps and storage are the app's existing text size (70% to 200%, remembered per profile). It is shared with the Markdown
  previews in Documents and the Editor, so changing it in one changes all.

## Constraints

- Reuse the existing text size controls (`TextSizeControls`, `useMarkdownTextSize` in `@nexusmd/ui`).
- Git Workspace must keep working inside an older shell that has no top-bar controls of its own.

## Left to the builder

Exact spacing, breakpoints and menu styling, following the page's existing look.
