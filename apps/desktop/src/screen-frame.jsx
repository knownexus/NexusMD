import React from 'react'
import { createPortal } from 'react-dom'
import { HeaderSlotContext } from '@nexusmd/ui'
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

/**
 * One open screen. It stays mounted while another is in front (`current` false), just not displayed, with its own scroll
 * position, its own controls in the window's header (`headerHost`) and its own error page. `mod` is the app errors are filed under.
 */
export function ScreenFrame({ id, current, fullBleed = false, mod, headerHost, children }) {
  const [slot, setSlot] = React.useState(null)
  return (
    <>
      {headerHost && createPortal(<div ref={setSlot} className="topbar-slot" style={current ? undefined : { display: 'none' }} />, headerHost)}
      <div data-screen={id} style={{
        display: current ? 'flex' : 'none', flexDirection: 'column', flex: 1, minHeight: 0,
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
