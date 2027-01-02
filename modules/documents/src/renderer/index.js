import { DocumentsApp } from './documents-app.jsx'
import { linkedHtmlFile } from '@nexusmd/ui'
import { openedFiles } from './opened.js'
import { watchTabs } from './watch-tabs.js'
import { closeWarning } from './unsaved.js'

// What the shell gets from the Documents app (see apps/desktop/src/shell/modules.js). Its view id
// is still 'markdown'.
//   documents.openFile({ name, text })   save a Markdown or JSON file as a document and show it (other apps, e.g. the Editor,
//                                        pass the files the app was opened with); rejects with a message for any other file
//   documents.openDoc({ tool, docId })   show one saved document ('markdown' or 'json'); false when it no longer exists (Home shortcuts)
export default {
  id: 'documents',
  views: { markdown: DocumentsApp },
  closeWarning,
  activate(host) {
    // Open tabs follow their files on disk (desktop only: the bridge is not there on the web).
    if (typeof window !== 'undefined') watchTabs({ api: window.electronAPI?.editor, store: openedFiles, win: window })
    // Closing the window with an HTML file's edits unsaved asks first.
    if (typeof window !== 'undefined') window.addEventListener('beforeunload', e => { if (linkedHtmlFile.unsavedName()) { e.preventDefault(); e.returnValue = '' } })
    host.capabilities.provide('documents.openFile', async file => {
      const result = openedFiles.add(file)
      host.navigate('markdown')
      return result
    })
    host.capabilities.provide('documents.openDoc', spec => {
      const { ok } = openedFiles.openDoc(spec)
      if (ok) host.navigate('markdown')
      return ok
    })
  },
}
