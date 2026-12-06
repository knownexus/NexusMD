import React from 'react'
import { CodeEditor, languageForPath } from '@nexusmd/editor-kit/code-editor.jsx'
import { findMatches } from '@nexusmd/core'
import { useFind, FindBar, useFindShortcut, useDomFind, useMarkdownTextSize, useCtrlWheelTextSize, TextSizeControls, MarkdownPreview } from '@nexusmd/ui'
import { ipcMessage } from './use-git-actions.js'
import { fileStats, formatSize } from './file-stats.js'

// Given to the find hooks while there is nothing to search: closed, and Ctrl+F does nothing.
const NO_FIND = { open: false, query: '', matchCase: false, index: 0, count: 0, report() {}, setOpen() {} }

/** The preview's text size buttons, for the path bar. The size is the app's one text size, as rendered Markdown uses. */
export function PreviewTextSize() {
  const [size, setSize] = useMarkdownTextSize()
  return <TextSizeControls size={size} onChange={setSize} />
}

export const isMarkdownPath = path => /\.(md|markdown)$/i.test(path)

/** A repository's Markdown, formatted (a TextPreview's `renderText`). Strict: the file may be someone else's. */
export const renderMarkdown = text => <div className="nx-gw-fx-md"><MarkdownPreview markdown={text} strict ctrlWheel={false} /></div>

// Ctrl+scroll over what is inside changes the text size. A component of its own so that it is mounted with the
// content: the wheel listener is bound once, and the preview is drawn before its file has loaded.
function Zoomable({ rootRef, size, setSize, children }) {
  useCtrlWheelTextSize(rootRef, size, setSize)
  return <div ref={rootRef} style={{ display: 'contents' }}>{children}</div>
}

/**
 * A file's text, read-only and highlighted, for the explorer's preview. `load()` resolves
 * { text } or { missing: true } or { text: null, note } (why it isn't shown: binary, too large),
 * and is called again whenever `loadKey` changes. `extra` follows a note (e.g. a link to GitHub).
 * `markedLines` ([1-based line, …]) are tinted as changed; `showStatus` adds the footer (language, lines,
 * size, line endings, encoding). `renderText(text)` draws the text some other way than the code view (rendered
 * Markdown).
 * `keptState` ({ scrollTop, find }) is put back once the text shows (a tab coming back); `onKeep(patch, { user })` hears
 * the scroll and the find as they change, `user` true only for what the user did (a scroll, find opened, text selected),
 * never for the restore.
 */
export function TextPreview({ path, load, loadKey, extra = null, markedLines = null, showStatus = false, renderText = null, line = null, findQuery = null, findToken = null, keptState = null, onKeep = null, onJumpApplied = null }) {
  const [state, setState] = React.useState({ status: 'loading' })
  const [textSize, setTextSize] = useMarkdownTextSize()
  const latest = React.useRef(load)
  latest.current = load
  React.useEffect(() => {
    let live = true
    setState(s => (s.status === 'ready' && s.path === path ? s : { status: 'loading' }))
    Promise.resolve().then(() => latest.current()).then(
      r => { if (live) setState(r?.missing ? { status: 'missing' } : r?.text == null ? { status: 'note', note: r?.note } : { status: 'ready', path, text: r.text }) },
      e => { if (live) setState({ status: 'error', error: ipcMessage(e) || String(e) }) },
    )
    return () => { live = false }
  }, [path, loadKey])
  const lineClasses = React.useMemo(() => (markedLines?.length ? markedLines.map(n => [n, 'nx-gw-changed-line']) : null), [markedLines])

  const keepRef = React.useRef(onKeep)
  keepRef.current = onKeep
  const restoring = React.useRef({ scroll: null, find: false })
  // Find in the file. The code view (CodeMirror) marks matches itself; rendered Markdown is searched in the page.
  const find = useFind()
  const rootRef = React.useRef(null)
  const codeApi = React.useRef(null)
  const renderedRef = React.useRef(null)
  const ready = state.status === 'ready'
  const codeActive = ready && !renderText
  useFindShortcut(rootRef, ready ? find : NO_FIND)
  useDomFind(renderedRef, ready && renderText ? find : NO_FIND, state.text)
  const { open: findOpen, query: findText, matchCase: findCase, index: findIndex, report: findReport, setOpen: openFind, setQuery: setFindText } = find
  React.useEffect(() => {
    const api = codeApi.current
    if (!codeActive || !api) return
    if (!findOpen || !findText) { api.clearFind(); findReport(0); return }
    findReport(api.find(findText, { matchCase: findCase, index: findIndex }))
  }, [codeActive, path, state.text, findOpen, findText, findCase, findIndex, findReport])
  // A search result opens the file with its term already in the bar (findToken changes for each click).
  // The match on the clicked line is the current one, so the view stays on that line instead of going to the file's first match.
  const lineNo = typeof line === 'object' && line ? line.line : line
  const goToMatch = find.goTo
  React.useEffect(() => {
    if (!findQuery || !ready) return
    // The find bar a search result opens is not the user's: it keeps no tab.
    restoring.current.find = true
    setFindText(findQuery)
    openFind(true)
    onJumpApplied?.()
    if (typeof lineNo === 'number' && state.text != null) {
      const rows = state.text.split('\n')
      let offset = 0
      for (let i = 0; i < Math.min(lineNo - 1, rows.length); i++) offset += rows[i].length + 1
      const at = findMatches(state.text, findQuery, { matchCase: false }).findIndex(m => m.start >= offset)
      if (at >= 0) goToMatch(at)
    }
  }, [findQuery, findToken, ready, setFindText, openFind, goToMatch]) // eslint-disable-line react-hooks/exhaustive-deps

  // A tab's place and find, put back once the text shows; what changes after that is the user's.
  const scrollerOf = () => rootRef.current?.parentElement?.querySelector('.nx-gw-fx-code, .nx-gw-fx-md') ?? null
  React.useLayoutEffect(() => {
    if (!ready || !keptState) return
    const el = scrollerOf()
    if (el && keptState.scrollTop) { restoring.current.scroll = keptState.scrollTop; el.scrollTop = keptState.scrollTop }
    const f = keptState.find
    if (f && (f.query || f.open)) {
      restoring.current.find = true
      if (f.query) setFindText(f.query)
      if (f.open) openFind(true)
    }
  }, [ready, path]) // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    if (!ready) return undefined
    const el = scrollerOf()
    if (!el) return undefined
    let timer = null
    const onScroll = () => {
      const want = restoring.current.scroll
      if (want != null && Math.abs(el.scrollTop - want) < 2) { restoring.current.scroll = null; return }
      restoring.current.scroll = null
      clearTimeout(timer)
      timer = setTimeout(() => keepRef.current?.({ scrollTop: el.scrollTop }, { user: true }), 0)
    }
    const onUp = () => { const sel = window.getSelection?.(); if (sel && String(sel).trim()) keepRef.current?.({}, { user: true }) }
    el.addEventListener('scroll', onScroll)
    el.addEventListener('mouseup', onUp)
    return () => { clearTimeout(timer); el.removeEventListener('scroll', onScroll); el.removeEventListener('mouseup', onUp) }
  }, [ready, path, renderText])
  const findSeen = React.useRef(false)
  React.useEffect(() => {
    if (!findSeen.current) { findSeen.current = true; if (!findOpen && !findText) return }
    const restored = restoring.current.find
    restoring.current.find = false
    keepRef.current?.({ find: { open: findOpen, query: findText, matchCase: findCase } }, { user: findOpen && !restored })
  }, [findOpen, findText, findCase])

  if (state.status === 'loading') return <div className="nx-gw-fx-note nx-gw-fx-pad">Loading…</div>
  if (state.status === 'error') return <div role="alert" className="nx-alert bad nx-gw-fx-pad">{state.error}</div>
  if (state.status === 'missing') return <div className="nx-gw-fx-note nx-gw-fx-pad">This file isn’t there any more.</div>
  if (state.status === 'note') return <div className="nx-gw-fx-note nx-gw-fx-pad">{state.note}{extra && <> {extra}</>}</div>
  if (renderText) {
    return (
      <Zoomable rootRef={rootRef} size={textSize} setSize={setTextSize}>
        <FindBar find={find} />
        <div ref={renderedRef} style={{ display: 'contents' }}>{renderText(state.text)}</div>
      </Zoomable>
    )
  }
  const stats = showStatus ? fileStats(state.text, path) : null
  return (
    <Zoomable rootRef={rootRef} size={textSize} setSize={setTextSize}>
      <FindBar find={find} />
      <div className="nx-gw-fx-code">
        <CodeEditor key={path} value={state.text} language={languageForPath(path)} ariaLabel={`Preview of ${path}`} readOnly lineClasses={lineClasses} line={line}
          fontSize={Math.round(12 * textSize) / 100} apiRef={codeApi} onFind={() => find.setOpen(true)} />
      </div>
      {stats && (
        <div role="status" aria-label="File details" className="nx-gw-fx-status">
          <span>{stats.language}</span>
          <span>{`${stats.lines.toLocaleString()} ${stats.lines === 1 ? 'line' : 'lines'}`}</span>
          <span>{formatSize(stats.bytes)}</span>
          <span>{stats.eol}</span>
          <span>{stats.encoding}</span>
        </div>
      )}
    </Zoomable>
  )
}
