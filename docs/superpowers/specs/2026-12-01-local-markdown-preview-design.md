# Markdown preview for local repositories

Approved 2026-12-01.

## Intent

In the Git page, a GitHub repository's Markdown files can be read formatted (Source | Preview). A local
repository's Files tab shows them only as raw text. Give the local Files tab the same preview.

## Goals

- `.md` and `.markdown` files in the local Files tab get a **Source | Preview** switch, plus **Diff** when the
  file has changes.
- Files open as Source. The chosen view is remembered for each worktree until the app closes.
- Preview shows the file as it is on disk, uncommitted edits included, and updates when the file changes.
- Text size and Find work in Preview. Opening a search result switches to Source at that line.

## Non-goals

- Showing pictures linked by a path inside the repository.
- Following links to other files in the repository.
- Editing from the preview, or a preview in the Changes and History tabs.

## Constraints

- The same restricted rendering as the GitHub view: embedded forms, frames and custom styling are removed.
  A repository on disk is often cloned from someone else.
- Files that are not Markdown behave as they do now.

## Approaches

1. **Share the GitHub view's preview (chosen).** One renderer, one set of rules, both views behave alike.
2. A second preview for local files. Duplicates the code, and the two would drift apart.

## Added while planning (needs approval with the plan)

The restricted rendering removes task-list checkboxes, so `- [x]` and `- [ ]` items look the same. Show them
as ☑ and ☐ instead. This also changes the GitHub view, which has the same fault.
