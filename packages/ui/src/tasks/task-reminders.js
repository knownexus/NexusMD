// task-reminders.js — keeps a platform notifier in step with the tasks' reminders. The phone app's notifier schedules
// real notifications (they fire with the app closed); web and desktop use intervalNotifier, which checks every
// minute while the app is open.
//
// Notifier: { sync(reminders) [, whileOpen, permission() -> 'granted'|'denied'|'prompt'|'unsupported', request(),
//             openSettings()] }
import { dueReminders, rendererLog, ignore } from '@nexusmd/core'
import { getPlannerRuntime } from '../planner/runtime.js'
import { navigateToTasks } from './navigate.js'

const log = rendererLog('tasks', 'reminders')

let current = null
/** The notifier in use (the task detail asks it about permission), or null. */
export const getTaskNotifier = () => current
export const setTaskNotifier = (n) => { current = n }

/** Syncs the notifier now and whenever the tasks change (after `debounceMs` of quiet). Returns stop(). */
export function startTaskReminders({ store, notifier, debounceMs = 500, days = 14 }) {
  setTaskNotifier(notifier)
  let timer = null
  const run = () => {
    try { notifier.sync(dueReminders(store.getTasks(), { now: new Date(), days, includePast: !!notifier.whileOpen })) } catch (err) {
      ignore(log, 'the task reminders could not be scheduled; they are tried again on the next change', err, 'warn')
    }
  }
  run()
  const off = store.subscribe(() => { clearTimeout(timer); timer = setTimeout(run, debounceMs) })
  return () => { clearTimeout(timer); off() }
}

function remindedKey() {
  const { getProfileKey, namespace } = getPlannerRuntime()
  return getProfileKey(`${namespace}.tasks.reminded`)
}
function readReminded() {
  try { const v = JSON.parse(getPlannerRuntime().storage.getItem(remindedKey()) || '[]'); return new Set(Array.isArray(v) ? v : []) } catch (err) {
    ignore(log, 'the sent reminders could not be read, so a reminder may show again', err, 'warn')
    return new Set()
  }
}
function writeReminded(set) {
  // Only the newest few hundred are kept; older keys can never match an upcoming reminder.
  try { getPlannerRuntime().storage.setItem(remindedKey(), JSON.stringify([...set].slice(-300))) } catch (err) { ignore(log, 'the sent reminders could not be remembered, so one may show again', err, 'warn') }
}

const browserPermission = async () => {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported'
  return window.Notification.permission === 'default' ? 'prompt' : window.Notification.permission
}
const browserRequest = async () => {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported'
  const p = await window.Notification.requestPermission()
  return p === 'default' ? 'prompt' : p
}

/** Web and desktop: shows each reminder once when its time comes, checking every `every` ms while the app is open. */
export function intervalNotifier({ send, every = 60000, permission = browserPermission, request = browserRequest }) {
  let list = []
  const check = () => {
    const now = Date.now()
    const sent = readReminded()
    let changed = false
    for (const r of list) {
      if (r.at.getTime() > now || sent.has(r.key)) continue
      sent.add(r.key)
      changed = true
      try { send(r.title, r.body, { tag: r.key, onClick: () => navigateToTasks({ taskId: r.taskId }) }) } catch (err) { ignore(log, 'a task reminder could not be shown', err, 'warn') }
    }
    if (changed) writeReminded(sent)
  }
  const timer = setInterval(check, every)
  return {
    whileOpen: true,
    sync(reminders) { list = reminders; check() },
    permission,
    request,
    stop() { clearInterval(timer) },
  }
}
