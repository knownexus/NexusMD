// linked-html-file.js — the HTML file open from disk in Documents' HTML tool: its text, what the disk holds as far as we know,
// and saving it back. It lives outside the screen, so changing tool keeps the file and its edits; nothing is copied into the app.
// The text is held with \n line endings; the file's own, and its BOM, go back on a save. A save carries the stamp of the read it
// is based on, so a file changed by something else is reported as a conflict instead of overwritten.
import { toLf, fromLf, majorityEol, ipcMessage, rendererLog } from '@nexusmd/core'

const log = rendererLog('documents', 'html-file')
const baseName = path => String(path).split(/[\\/]/).pop()

export function createLinkedHtmlFile({ api = () => window.electronAPI?.editor } = {}) {
  let file = null
  let session = 0 // rises with each file shown, so a save that finishes late is not put onto another file
  const listeners = new Set()
  const set = next => { file = next; listeners.forEach(fn => fn()) }
  const patch = change => set({ ...file, ...change })

  async function open(path) {
    const name = baseName(path)
    let r
    try { r = await api().read(path) } catch (err) { throw new Error(ipcMessage(err) || `${name} could not be read.`, { cause: err }) }
    if (r.missing) throw new Error(`${name} no longer exists.`)
    const text = toLf(r.text)
    session++
    set({ path, name, text, saved: text, eol: majorityEol(r.text), bom: !!r.bom, stamp: r.stamp, saving: false, conflict: false, error: null })
  }

  return {
    getSnapshot: () => file,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    open,
    /** Throws away the edits and reads the file again. */
    async reload() {
      const mine = session
      try { await open(file.path) } catch (err) {
        log.warn('the HTML file could not be read again', err)
        if (file && mine === session) patch({ error: err.message })
      }
    },
    setText(text) { if (file && file.text !== text) patch({ text }) },
    async save({ overwrite = false } = {}) {
      if (!file || file.saving) return false
      const mine = session
      const { path, name, text, eol, stamp, bom } = file
      patch({ saving: true, error: null })
      let change
      try {
        const r = await api().write(path, fromLf(text, eol), { expectedStamp: stamp, overwrite, bom })
        if (r?.ok) change = { saved: text, stamp: r.stamp, conflict: false }
        else if (r?.conflict) change = { conflict: true }
        else if (r?.missing) change = { error: `${name} no longer exists. Save again to create it.`, stamp: null }
        else change = { error: 'Save failed.' }
      } catch (err) {
        log.warn('the HTML file could not be saved', err)
        change = { error: ipcMessage(err) || 'Save failed.' }
      }
      if (!file || mine !== session) return false
      patch({ ...change, saving: false })
      return 'saved' in change
    },
    close() { session++; set(null) },
    /** The file's name while it has edits that are not on disk, otherwise null. */
    unsavedName: () => (file && file.text !== file.saved ? file.name : null),
  }
}

// The one the running app uses.
export const linkedHtmlFile = createLinkedHtmlFile()
