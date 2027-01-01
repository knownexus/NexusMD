// The JSON file open in the Documents screen with changes not yet written to it, by name; null when there is none. Saved documents
// and Markdown file tabs keep their own edits, so they are never lost by closing the screen.
let unsaved = null
export const setUnsaved = name => { unsaved = name }
export const closeWarning = () => (unsaved ? `Unsaved changes to ${unsaved} will be lost.` : null)
