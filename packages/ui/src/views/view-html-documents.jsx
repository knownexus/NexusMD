// view-html-documents.jsx — the HTML tool on the Documents page: a page, running (Preview), or its source (Edit).
// What is open is either a saved document, kept in the app and autosaved like the other tools' documents, or a file on disk
// (linked-html-file.js), which is saved back to the disk and never copied into the app. On a device with no files to link to,
// Open imports a copy instead.
import React from 'react'
import { htmlAutoName, documentNameOf, rendererLog, MAX_OPEN_BYTES } from '@nexusmd/core'
import { useNexusData } from '../data-context.jsx'
import { pinToHome } from '../pin-shortcut.js'
import { useFind } from '../find/use-find.js'
import { FindBar } from '../find/find-bar.jsx'
import { useFindShortcut } from '../find/use-find-shortcut.js'
import { useTextareaFind } from '../find/use-textarea-find.js'
import { useDocumentAutosave, displayName, relativeTime } from './document-store.js'
import { DocumentsModal } from './documents-modal.jsx'
import { ToolBarRow, useDocumentsBarSave } from './documents-bar.jsx'
import { HtmlPreview } from './html-preview.jsx'
import { linkedHtmlFile } from './linked-html-file.js'

const log = rendererLog('documents', 'html')
const STORAGE_KEY = 'html_documents'
const isTooLarge = text => text.length > MAX_OPEN_BYTES
// Given to the find hooks while the page shows: closed, and Ctrl+F does nothing.
const NO_FIND = { open: false, query: '', matchCase: false, index: 0, count: 0, report() {}, setOpen() {} }
const VIEWS = [{ id: 'preview', label: 'Preview' }, { id: 'edit', label: 'Edit' }]
const PREVIEW_TEXT = { margin: 0, padding: '10px 12px', fontFamily: 'var(--mono)', fontSize: 10.5, lineHeight: 1.5, color: 'var(--text-muted)', whiteSpace: 'pre-wrap', wordBreak: 'break-word', overflow: 'hidden', height: '100%' }
const BANNER = { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '8px 14px', borderBottom: '1px solid var(--border)', background: 'var(--surface-2)', fontSize: 12.5 }

function download(name, text) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/html' }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

// `openNewest` / `openDocId`: the app was asked to show a saved document (the newest, or a Home shortcut's). `active` is false
// while another screen is in front.
export function HtmlDocumentsView({ active = true, openNewest = false, openDocId = null, file = linkedHtmlFile }) {
  const { getProfileKey } = useNexusData()
  const d = useDocumentAutosave({
    storageKey: STORAGE_KEY, initialContent: '', emptyContent: '', extractAutoName: htmlAutoName, openNewest, openDocId,
    // Text over the limit is not autosaved: it would fill the app's storage.
    isEmpty: t => !t.trim() || isTooLarge(t),
  })
  const opened = React.useSyncExternalStore(file.subscribe, file.getSnapshot)
  // A document asked for by name is shown even with a file open; the file waits, with its edits, behind a button.
  const [aside, setAside] = React.useState(openNewest || !!openDocId)
  const linked = aside ? null : opened
  const unsaved = !!linked && linked.text !== linked.saved
  const [mode, setMode] = React.useState(() => (linked ? !unsaved : d.currentDocId) ? 'preview' : 'edit')
  const [showDocs, setShowDocs] = React.useState(false)
  const [notice, setNotice] = React.useState(null)

  const text = linked ? linked.text : d.content
  const current = d.docs.find(x => x.id === d.currentDocId)
  const name = linked ? linked.name : current ? displayName(current) : htmlAutoName(d.content)
  const tooLarge = !linked && isTooLarge(text)
  useDocumentsBarSave(linked || tooLarge ? '' : d.saveStatus)

  const find = useFind()
  const frameRef = React.useRef(null)
  const textRef = React.useRef(null)
  const editFind = mode === 'edit' ? find : NO_FIND
  useTextareaFind(textRef, text, editFind)
  useFindShortcut(frameRef, editFind)

  React.useEffect(() => {
    if (!active) return undefined
    const onKeyDown = e => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 's') return
      e.preventDefault()
      if (linked) file.save()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [active, !!linked, file]) // eslint-disable-line react-hooks/exhaustive-deps

  // Before something else takes the place of what is showing. True when nothing would be lost, or the person agrees.
  const mayLeave = () => {
    if (unsaved) return window.confirm(`Close ${linked.name}? Its unsaved changes will be lost.`)
    return !tooLarge || window.confirm('This page is too large to keep in the app and will be lost. Continue?')
  }
  // Shows saved document(s) again: a file that was showing is closed, one waiting aside stays.
  const showSaved = (change, view) => {
    change()
    if (linked) file.close()
    setNotice(null)
    setMode(view)
  }
  const newDoc = () => { if (mayLeave()) showSaved(d.newDoc, 'edit') }

  const openFromDisk = async () => {
    // A file waiting aside would be replaced too.
    const waiting = aside ? file.unsavedName() : null
    if (!mayLeave() || (waiting && !window.confirm(`Close ${waiting}? Its unsaved changes will be lost.`))) return
    try {
      const picked = await window.electronAPI.picker.pickFile({ ext: 'html,htm', pathOnly: true })
      if (!picked) return
      await file.open(picked.path)
      if (tooLarge) d.newDoc()
      setAside(false)
      setNotice(null)
      setMode('preview')
    } catch (err) {
      log.warn('an HTML file could not be opened', err)
      setNotice(err.message)
    }
  }
  const importCopy = async e => {
    const picked = e.target.files[0]
    e.target.value = ''
    if (!picked || !mayLeave()) return
    try {
      const content = await picked.text()
      if (isTooLarge(content)) { setNotice(`${picked.name} is too large to keep in the app (2 MB).`); return }
      // Named by its title; by the file when it has none.
      showSaved(() => d.addDoc(content, htmlAutoName(content) === 'Untitled' ? documentNameOf(picked.name) : null), 'preview')
    } catch (err) {
      log.warn('an HTML file could not be imported', err)
      setNotice(`${picked.name} could not be read.`)
    }
  }
  const canLink = !!(window.electronAPI?.picker && window.electronAPI?.editor)
  const message = notice ?? linked?.error ?? (tooLarge ? 'Too large to keep in the app (2 MB). Export it to save it as a file.' : null)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--bg)', color: 'var(--text)', fontSize: 13 }}>
      <ToolBarRow style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 14px', background: 'var(--surface)', borderBottom: '1px solid var(--border)', flexWrap: 'wrap' }}>
        <div role="group" aria-label="Show as" style={{ display: 'flex', gap: 4 }}>
          {VIEWS.map(v => <button key={v.id} type="button" className={`btn sm${mode === v.id ? '' : ' ghost'}`} aria-pressed={mode === v.id} onClick={() => setMode(v.id)}>{v.label}</button>)}
        </div>
        <span title={linked?.path} style={{ minWidth: 0, maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--text-muted)' }}>{name}</span>
        {linked && <span style={{ fontSize: 11.5, color: 'var(--text-subtle)' }}>{linked.saving ? 'Saving…' : unsaved ? 'Unsaved changes' : 'Saved'}</span>}
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {aside && opened && <button type="button" className="btn sm" onClick={() => { setAside(false); setMode(file.unsavedName() ? 'edit' : 'preview') }}>Return to {opened.name}</button>}
          <button type="button" className="btn sm" onClick={newDoc}>New</button>
          <button type="button" className="btn sm" onClick={() => setShowDocs(true)}>Documents{d.docs.length > 0 ? ` (${d.docs.length})` : ''}</button>
          {!linked && current && <button type="button" className="btn sm" title="Put a shortcut to this document on Home" onClick={() => pinToHome({ target: 'doc', tool: 'html', docId: current.id, name })}>Pin</button>}
          {canLink ? <button type="button" className="btn sm" onClick={openFromDisk}>Open</button> : (
            <label className="btn sm" style={{ cursor: 'pointer' }}>Open<input type="file" accept=".html,.htm,text/html" onChange={importCopy} style={{ display: 'none' }}/></label>
          )}
          <button type="button" className="btn sm" disabled={!text.trim()} onClick={() => download(linked ? linked.name : `${name.replace(/[\\/:*?"<>|]/g, '_')}.html`, text)}>Export</button>
          {linked && <button type="button" className="btn sm primary" disabled={!unsaved || linked.saving} title="Ctrl+S" onClick={() => file.save()}>Save</button>}
        </div>
      </ToolBarRow>

      {linked?.conflict && (
        <div role="alert" style={BANNER}>
          <span>{linked.name} changed on disk since you opened it.</span>
          <button type="button" className="btn sm" onClick={() => file.reload()}>Load the disk version</button>
          <button type="button" className="btn sm" onClick={() => file.save({ overwrite: true })}>Overwrite it with mine</button>
        </div>
      )}
      {message && <div role="alert" style={{ ...BANNER, color: 'var(--danger)' }}>{message}</div>}

      <div ref={frameRef} style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        {mode === 'edit' ? (
          <>
            <FindBar find={{ ...find, close: () => { find.close(); textRef.current?.focus() } }}/>
            <textarea ref={textRef} aria-label="HTML" value={text} spellCheck={false} placeholder="Type or paste HTML here."
              onChange={e => (linked ? file.setText(e.target.value) : d.setContent(e.target.value))}
              style={{ flex: 1, resize: 'none', border: 'none', outline: 'none', padding: '14px 18px', fontFamily: 'var(--mono)', fontSize: 12.5, lineHeight: 1.65, background: 'var(--surface)', color: 'var(--text)' }}/>
          </>
        ) : text.trim()
          ? <HtmlPreview html={text} name={name} {...(linked ? { path: linked.path } : { pageKey: current ? `${getProfileKey(STORAGE_KEY)}#${current.id}` : 'draft' })}/>
          : <div style={{ padding: 24, color: 'var(--text-muted)' }}>Nothing to preview yet.</div>}
      </div>

      {showDocs && (
        <DocumentsModal
          docs={d.docs} currentDocId={linked ? null : d.currentDocId} hasUnsavedContent={!linked && d.hasUnsavedContent}
          onOpen={id => { setShowDocs(false); if (mayLeave()) showSaved(() => d.openDoc(id), 'preview') }}
          onNew={() => { setShowDocs(false); newDoc() }}
          onDelete={d.deleteDoc} onRename={d.renameDoc} onClose={() => setShowDocs(false)}
          renderPreview={doc => <pre style={PREVIEW_TEXT}>{doc.content.slice(0, 2000)}</pre>}
          metaText={doc => `${doc.content.length.toLocaleString()} chars · ${relativeTime(doc.updatedAt)}`}/>
      )}
    </div>
  )
}
