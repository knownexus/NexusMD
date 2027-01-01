import React from 'react'
import { overlayOpen } from './overlay-open.js'
import { getGitConfig, setGitConfig } from './git-config.js'
import { useGitConfig } from './use-git-config.js'

// A tab kind's key in the saved view state.
const KEYS = { changes: 'changes', files: 'files', 'github-files': 'githubFiles' }

// Whether `el` is on screen: attached, with nothing hidden (display: none) at or above it.
export function shown(el) {
  if (!el || !el.isConnected) return false
  for (let n = el; n; n = n.parentElement) if (getComputedStyle(n).display === 'none') return false
  return true
}

// Shown, and not in the pane beside the one in use (the desktop marks its panes with data-pane): its keys count.
export const inUse = el => shown(el) && !el.closest('[data-pane="other"]')

// An open/closed choice saved in the view state under `section` (railOpen, treeOpen), for one tab kind. Ctrl+`shortcut`
// toggles it while the tab is shown, except over a dialog: `active` is false while another tab of the workspace is
// up, and `rootRef` (the tab's own element) says whether the page holding it is hidden. Tabs that stay mounted
// behind others must not answer for them.
function useOpenFlag(section, shortcut, kind, { active = true, rootRef = null } = {}) {
  const key = KEYS[kind]
  const config = useGitConfig()
  const open = config.view[section][key] !== false
  const toggle = React.useCallback(() => {
    const view = getGitConfig().view
    setGitConfig({ view: { ...view, [section]: { ...view[section], [key]: !view[section][key] } } })
  }, [section, key])
  React.useEffect(() => {
    const onKey = e => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key !== shortcut) return
      if (!active || (rootRef && !inUse(rootRef.current))) return
      if (overlayOpen('[aria-modal="true"]')) return
      e.preventDefault()
      toggle()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggle, shortcut, active, rootRef])
  return { open, toggle }
}

/** Whether a tab's right-hand panel is open (it starts open) and a toggle that saves the choice; Ctrl+] too. */
export const useRail = (kind, options) => useOpenFlag('railOpen', ']', kind, options)

/** The same for the Files tab's list on the left ('files' or 'github-files'); Ctrl+[ too. */
export const useTreeOpen = (kind, options) => useOpenFlag('treeOpen', '[', kind, options)
