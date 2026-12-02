// navigate.js — opening the Tasks page (optionally on one task) from elsewhere. Web and desktop listen for
// 'nexusmd:navigate', the phone app for 'helm:navigate'; each keeps `filter` in window.NexusMDNav.pendingFilter,
// which the Tasks page reads when it opens.
export function navigateToTasks({ taskId = null, list = null } = {}) {
  const detail = { view: 'tasks', filter: taskId || list ? { taskId, list } : null }
  window.dispatchEvent(new CustomEvent('nexusmd:navigate', { detail }))
  window.dispatchEvent(new CustomEvent('helm:navigate', { detail }))
}
