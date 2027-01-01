import React from 'react'
import { GlobalNotesView, loadGlobalNotes, saveGlobalNotes } from '@nexusmd/ui'
import { getIsoWeek } from '@nexusmd/core'

// Standalone top-level "Notes" view: the week-agnostic notes library, lifted out
// of the Planner into its own sidebar tab. There is no "current week" here, so we
// compute this week's short label for the note "Complete in <week>" action.
function thisWeekShortLabel() {
  const now = new Date()
  const day = now.getDay() || 7
  const monday = new Date(now)
  monday.setDate(now.getDate() - day + 1)
  return `W${getIsoWeek(monday)}`
}

// `active` is false while another screen is in front (the shell keeps this one mounted, hidden).
export default function DesktopNotesView({ active = true }) {
  const [notes, setNotesRaw] = React.useState(() => loadGlobalNotes())
  const setNotes = React.useCallback((fn) => setNotesRaw(prev => {
    const next = typeof fn === 'function' ? fn(prev) : fn
    saveGlobalNotes(next)
    return next
  }), [])
  // Notes can be added elsewhere meanwhile (the Dashboard, the Planner), and a save here writes the whole list: read it again on return.
  const wasActive = React.useRef(active)
  React.useLayoutEffect(() => {
    if (active && !wasActive.current) setNotesRaw(loadGlobalNotes())
    wasActive.current = active
  }, [active])
  // Or beside another screen: when that one saves them.
  React.useEffect(() => {
    const onStored = e => {
      if (!String(e.detail?.key).endsWith('.planner.globalNotes')) return
      setNotesRaw(prev => { const next = loadGlobalNotes(); return JSON.stringify(next) === JSON.stringify(prev) ? prev : next })
    }
    window.addEventListener('nexusmd:persisted', onStored)
    return () => window.removeEventListener('nexusmd:persisted', onStored)
  }, [])
  const weekLabel = thisWeekShortLabel()

  return (
    <div style={{ padding: 4 }}>
      <GlobalNotesView notes={notes} setNotes={setNotes} weekLabel={weekLabel} />
    </div>
  )
}
