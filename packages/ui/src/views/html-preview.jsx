// html-preview.jsx — an HTML page, running, as the Editor and Documents show it. On desktop the page has an address of its own
// (electron/pages), so its storage lasts and the files beside it load. Elsewhere it runs in a frame with no origin, where storage
// lasts until it closes (withPageShim). Either way it can't reach the app's data.
import React from 'react'
import { rendererLog, ignored, withPageShim } from '@nexusmd/core'

const log = rendererLog('documents', 'html-preview')

const FRAME = { flex: 1, width: '100%', height: '100%', minHeight: 0, border: 0, display: 'block', background: '#fff', colorScheme: 'light' }
const SANDBOX = 'allow-scripts allow-forms allow-modals allow-popups'

// `path` is the file the page is on disk; a page that isn't a file has a `pageKey` instead, which is what its storage is kept under.
export function HtmlPreview({ html, name, path = null, pageKey = null, className }) {
  const pages = window.electronAPI?.pages
  const props = { html, name, title: `Preview of ${name}`, className }
  return pages ? <AddressedPage {...props} pages={pages} path={path} pageKey={pageKey}/> : <InlinePage {...props}/>
}

function AddressedPage({ pages, html, name, path, pageKey, title, className }) {
  const [url, setUrl] = React.useState(null)
  const [failed, setFailed] = React.useState(false)
  React.useEffect(() => {
    let gone = false
    let token = null
    const close = () => pages.close(token).catch(ignored(log, 'a closed page could not be dropped; it goes with the window', 'debug'))
    setFailed(false)
    pages.open({ ...(path ? { path } : { key: pageKey ?? 'draft' }), name, text: html }).then(page => {
      token = page.token
      if (gone) close()
      else setUrl(page.url)
    }).catch(err => {
      log.warn('a page could not be shown', err)
      if (!gone) setFailed(true)
    })
    return () => { gone = true; if (token) close() }
  }, [pages, html, name, path, pageKey])

  if (failed) return <div role="alert" style={{ padding: 16 }}>This page could not be shown.</div>
  if (!url) return null
  // Keyed by address: a frame already on one page is not allowed to move to another's.
  return <iframe key={url} title={title} src={url} className={className} style={FRAME} sandbox={`${SANDBOX} allow-same-origin allow-downloads`} allow="clipboard-write; fullscreen"/>
}

function InlinePage({ html, title, className }) {
  const frame = React.useRef(null)
  const page = React.useMemo(() => withPageShim(html), [html])
  React.useEffect(() => {
    const onMessage = e => {
      if (e.data?.type !== 'nexusmd:page-link' || !frame.current || e.source !== frame.current.contentWindow) return
      // A tap in the page counts as one here; without it, a page could open windows on its own.
      if (/^https?:/i.test(e.data.url) && navigator.userActivation?.isActive) window.open(e.data.url, '_blank', 'noopener')
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])
  return <iframe ref={frame} title={title} srcDoc={page} className={className} style={FRAME} sandbox={SANDBOX}/>
}
