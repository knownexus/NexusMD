// document-store.js — shared multi-document save/load system: autosave a
// working buffer into a named document, mirroring MarkdownViewer's model
// (see MarkdownViewer.jsx's loadDocs/saveDocs/generateId/relativeTime and
// its autosave effect), generalized to work with any content shape (a
// string, or a structured object) rather than assuming markdown text.
import React from 'react'
import { usePersisted } from '../app-components.jsx'

const { useState, useEffect, useRef } = React

export function generateId() {
  return `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
}

export function displayName(doc) {
  return doc.name ?? doc.autoName
}

export function relativeTime(ts) {
  const diff = Date.now() - ts
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  const days = Math.floor(hrs / 24)
  if (days < 7) return `${days}d ago`
  return new Date(ts).toLocaleDateString()
}

// Reproduces MarkdownViewer's autosave state machine: a 300ms debounce to
// update the currently-open document, and a 1500ms debounce to silently
// create a new one once typing starts with nothing open. `isEmpty(content)`
// and `extractAutoName(content)` let each caller define what "nothing to
// save yet" and "a display name" mean for their content shape.
export function useDocumentAutosave({ storageKey, initialContent, emptyContent, isEmpty, extractAutoName, openNewest = false, openDocId = null, source = null }) {
  const [docs, setDocs] = usePersisted(storageKey, [])
  // With `openNewest` (the app was opened with a file) the most recently saved document is open from the first
  // render, instead of starting on `initialContent`. `openDocId` (a Home shortcut) opens that document instead,
  // and starts on `initialContent` when it is gone. A native `source` file is kept outside the saved documents.
  const [newest] = useState(() => {
    if (source?.path || !Array.isArray(docs) || !docs.length) return null
    if (openDocId) return docs.find(d => d.id === openDocId) ?? null
    return openNewest ? [...docs].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0] : null
  })
  const [externalSource, setExternalSource] = useState(() => source?.path ? source : null)
  const [content, setContent] = useState(source?.path ? String(source.text ?? '') : newest ? newest.content : initialContent)
  const [currentDocId, setCurrentDocId] = useState(newest ? newest.id : null)
  const [saveStatus, setSaveStatus] = useState('')

  // Kept fresh every render so the debounced timer callbacks below always
  // read the latest typed content, not a stale closure from when the timer
  // was scheduled.
  const contentRef = useRef(content)
  contentRef.current = content

  // What was last put in place by the app rather than typed (open/new/delete), until the autosave pass has skipped it.
  // It is compared, not just flagged: loading what is already there causes no pass, and must not swallow the next edit.
  const loaded = useRef(source?.path ? { content, id: null } : newest ? { content, id: newest.id } : null)
  // The id the unsaved content gets when it is saved as a document; each draft has its own.
  const [draftId, setDraftId] = useState(generateId)
  const saveTimerRef = useRef(null)
  const createDocTimerRef = useRef(null)
  const saveStatusTimerRef = useRef(null)

  // A desktop-associated source stays outside profile storage. Editors use
  // `externalSource` to save it through their native bridge instead.
  useEffect(() => {
    if (!source?.path) return
    clearTimeout(saveTimerRef.current)
    clearTimeout(createDocTimerRef.current)
    loaded.current = { content: String(source.text ?? ''), id: null }
    setExternalSource(source)
    setCurrentDocId(null)
    setContent(String(source.text ?? ''))
    setSaveStatus('')
  }, [source?.path, source?.stamp])

  useEffect(() => {
    const skip = loaded.current && loaded.current.content === content && loaded.current.id === currentDocId
    loaded.current = null
    if (skip) return
    if (externalSource?.path) { setSaveStatus('unsaved'); return }

    clearTimeout(saveTimerRef.current)
    clearTimeout(createDocTimerRef.current)

    if (isEmpty(content)) { setSaveStatus(''); return }

    if (currentDocId) {
      setSaveStatus('saving')
      saveTimerRef.current = setTimeout(() => {
        const c = contentRef.current
        setDocs(prev => prev.map(d => d.id === currentDocId
          ? { ...d, content: c, autoName: extractAutoName(c), updatedAt: Date.now() }
          : d
        ))
        setSaveStatus('saved')
        clearTimeout(saveStatusTimerRef.current)
        saveStatusTimerRef.current = setTimeout(() => setSaveStatus(''), 2000)
      }, 300)
    } else {
      setSaveStatus('unsaved')
      createDocTimerRef.current = setTimeout(() => {
        const c = contentRef.current
        if (isEmpty(c)) return
        const newDocEntry = {
          id: draftId, name: null,
          autoName: extractAutoName(c), content: c,
          createdAt: Date.now(), updatedAt: Date.now(),
        }
        setCurrentDocId(newDocEntry.id)
        setDocs(prev => [...prev, newDocEntry])
        setSaveStatus('saved')
        clearTimeout(saveStatusTimerRef.current)
        saveStatusTimerRef.current = setTimeout(() => setSaveStatus(''), 2000)
      }, 1500)
    }

    return () => {
      clearTimeout(saveTimerRef.current)
      clearTimeout(createDocTimerRef.current)
    }
  }, [content, currentDocId, externalSource])

  useEffect(() => () => clearTimeout(saveStatusTimerRef.current), [])

  function openDoc(id) {
    clearTimeout(saveTimerRef.current)
    clearTimeout(createDocTimerRef.current)
    const doc = docs.find(d => d.id === id)
    if (!doc) return
    loaded.current = { content: doc.content, id }
    setDraftId(generateId())
    setExternalSource(null)
    setContent(doc.content)
    setCurrentDocId(id)
    setSaveStatus('')
  }

  function newDoc() {
    clearTimeout(saveTimerRef.current)
    clearTimeout(createDocTimerRef.current)
    loaded.current = { content: emptyContent, id: null }
    setDraftId(generateId())
    setExternalSource(null)
    setCurrentDocId(null)
    setContent(emptyContent)
    setSaveStatus('')
  }

  // Saves content that arrived whole (an imported file) as a document of its own, and opens it.
  function addDoc(text, name = null) {
    clearTimeout(saveTimerRef.current)
    clearTimeout(createDocTimerRef.current)
    const entry = { id: generateId(), name, autoName: extractAutoName(text), content: text, createdAt: Date.now(), updatedAt: Date.now() }
    loaded.current = { content: text, id: entry.id }
    setDraftId(generateId())
    setExternalSource(null)
    setDocs(prev => [...prev, entry])
    setCurrentDocId(entry.id)
    setContent(text)
    setSaveStatus('')
  }

  function deleteDoc(id) {
    setDocs(prev => prev.filter(d => d.id !== id))
    if (currentDocId === id) {
      loaded.current = { content: emptyContent, id: null }
      setDraftId(generateId())
      setCurrentDocId(null)
      setContent(emptyContent)
      setSaveStatus('')
    }
  }

  // A copy of a saved document, named "<name> copy"; it is added to the list, not opened. Gives the copy's id.
  function duplicateDoc(id) {
    const doc = docs.find(d => d.id === id)
    if (!doc) return null
    const copy = { ...doc, id: generateId(), name: `${displayName(doc)} copy`, createdAt: Date.now(), updatedAt: Date.now() }
    setDocs(prev => [...prev, copy])
    return copy.id
  }

  function renameDoc(id, name) {
    setDocs(prev => prev.map(d => d.id === id ? { ...d, name: name || null } : d))
  }

  const hasUnsavedContent = !externalSource?.path && !currentDocId && !isEmpty(content)

  return { content, setContent, docs, currentDocId, draftId, saveStatus, externalSource, hasUnsavedContent, openDoc, newDoc, addDoc, deleteDoc, duplicateDoc, renameDoc }
}
