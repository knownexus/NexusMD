import { linkedHtmlFile } from '@nexusmd/ui'

// The JSON file open in the Documents screen with changes not yet written to it, by name; null when there is none. Saved documents
// and Markdown file tabs keep their own edits, so they are never lost by closing the screen.
let unsaved = null
export const setUnsaved = name => { unsaved = name }
// The HTML file open from disk keeps its edits across tools, so it is asked each time.
export const closeWarning = () => {
  const name = unsaved ?? linkedHtmlFile.unsavedName()
  return name ? `Unsaved changes to ${name} will be lost.` : null
}
