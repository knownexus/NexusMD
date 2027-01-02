import React from 'react'
import { createPortal } from 'react-dom'
import { HeaderSlotContext, Icon } from '@nexusmd/ui'
import { reportRenderError } from '@nexusmd/core'

// A screen that crashes takes only itself down: its tab shows this, the other open screens go on.
class ScreenErrorBoundary extends React.Component {
  state = { error: null }
  static getDerivedStateFromError(error) { return { error } }
  componentDidCatch(error, info) { reportRenderError(error, info.componentStack, this.props.mod) }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div role="alert" style={{ margin: 'auto', padding: 24, maxWidth: 480, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, textAlign: 'center' }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>This screen stopped working</h2>
        <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>{this.state.error?.message || 'It hit an unexpected error.'}</p>
        <button className="btn" onClick={() => this.setState({ error: null })}>Try again</button>
      </div>
    )
  }
}

const ORDER = { left: 1, right: 3 } // the divider is 2

/**
 * One open screen. It stays mounted while another is in front (`place` null), just not displayed, with its own scroll
 * position, its own error page, and its own part of the window's header (`headerHost`): `header`, then the screen's controls.
 * `place` is 'only', or 'left' or 'right' beside another screen; `inUse` tells which of those two has the keys. `width` is the
 * pane's in px; without it the pane takes the room there is. Panes are placed with CSS: moving a mounted screen in the page would
 * lose its scroll position. `mod` is the app errors are filed under.
 */
export function ScreenFrame({ id, place, inUse = !!place, width, fullBleed = false, mod, headerHost, header = null, onUse, onClosePane, children }) {
  const [slot, setSlot] = React.useState(null)
  const body = React.useRef(null)
  const head = React.useRef(null)
  const split = place === 'left' || place === 'right'
  // Anything used inside the pane, its header or a dialog of its own (React passes those events on) puts it in use.
  const use = split && !inUse ? () => onUse?.(id) : undefined
  const pane = split ? (inUse ? 'current' : 'other') : undefined
  const box = { order: ORDER[place], flex: width ? `0 0 ${width}px` : '1 1 0%', minWidth: 0 }

  // A click into an HTML page (a frame) stays in the page: all that shows here is the window losing focus to that frame.
  const latestUse = React.useRef(use)
  latestUse.current = use
  React.useEffect(() => {
    const onBlur = () => {
      const at = document.activeElement
      if (at?.tagName === 'IFRAME' && body.current?.contains(at)) latestUse.current?.()
    }
    window.addEventListener('blur', onBlur)
    return () => window.removeEventListener('blur', onBlur)
  }, [])

  // Put in use from elsewhere (a tab, a key) while the cursor was in the other pane: typing must not go on over there.
  React.useEffect(() => {
    if (pane !== 'current') return
    const at = document.activeElement?.closest?.('[data-pane]')
    if (at && at !== body.current && at !== head.current) body.current.focus({ preventScroll: true })
  }, [pane])

  return (
    <>
      {headerHost && createPortal(
        <div ref={head} className="pane-head" data-pane={pane} onPointerDownCapture={use} onFocusCapture={use}
          style={place ? box : { display: 'none' }}>
          <div className="pane-head-parts">
            {place && header}
            <div ref={setSlot} className="topbar-slot" />
          </div>
          {split && (
            <button type="button" className="btn sm ghost icon" aria-label={`Close the ${place} pane`} title="Close this pane (its tab stays)" onClick={() => onClosePane?.(id)}>
              <Icon name="x" size={13} />
            </button>
          )}
        </div>, headerHost)}
      <div ref={body} data-screen={id} data-pane={pane} className="pane-body" tabIndex={split ? -1 : undefined} onPointerDownCapture={use} onFocusCapture={use} style={{
        ...box, display: place ? 'flex' : 'none', flexDirection: 'column', minHeight: 0,
        // Full-bleed screens lay out their own padding and scrolling (a scrolling page beside a fixed drawer).
        overflow: fullBleed ? 'hidden' : 'auto', padding: fullBleed ? 0 : 18,
      }}>
        <HeaderSlotContext.Provider value={slot}>
          <ScreenErrorBoundary mod={mod}>{children}</ScreenErrorBoundary>
        </HeaderSlotContext.Provider>
      </div>
    </>
  )
}
