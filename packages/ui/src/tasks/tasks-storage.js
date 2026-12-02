// tasks-storage.js — tasks on this device: one JSON array at `<ns>.tasks` (profile-scoped through the planner runtime,
// like global notes), synced by the host's pushPref and the cloud sync's 'tasks' collection. Also the one-time move
// of the Planner's "My tasks" rows into it, and its log (kept on this device; see key-registry.js).
import { migrateWeeks, rendererLog, ignore, readJsonKeepingDamaged } from '@nexusmd/core'
import { getPlannerRuntime } from '../planner/runtime.js'
import { getWeeksWithData, loadWeekPlanner } from '../planner/planner-storage.js'

const log = rendererLog('tasks', 'storage')

const bare = (suffix = '') => `${getPlannerRuntime().namespace}.tasks${suffix}`
/** The storage key the tasks are read from now (it changes with the profile). */
export const tasksStorageKey = () => getPlannerRuntime().getProfileKey(bare())

// True while the saved list could not be read: it opens empty (a copy is kept aside) and nothing is saved over it, or
// the next sync would read every task as deleted here and delete it on every device. Ended by startNewTaskList().
let damaged = false
export const tasksDamaged = () => damaged

export function loadTasks() {
  const { storage, getProfileKey, namespace } = getPlannerRuntime()
  damaged = false
  try { const raw = storage.getItem(tasksStorageKey()); if (raw) JSON.parse(raw) } catch (err) {
    damaged = true
    ignore(log, 'the saved tasks are damaged; saving stays off until a new list is started', err, 'warn')
  }
  const list = readJsonKeepingDamaged({
    storage, getProfileKey, namespace, log, storageKey: tasksStorageKey(),
    collection: 'tasks', itemKey: 'data', empty: [],
    what: 'the saved tasks could not be read, so they open empty',
  })
  return Array.isArray(list) ? list : []
}

// Saves on this device, then pushes and announces. When the device save fails (storage full or blocked) nothing is
// pushed or announced, as for a planner week. Returns whether it was saved here.
export function saveTasks(list) {
  const { storage, pushPref } = getPlannerRuntime()
  if (damaged) { ignore(log, 'the saved tasks are damaged, so a change was not saved over them', undefined, 'warn'); return false }
  const s = JSON.stringify(list)
  try { storage.setItem(tasksStorageKey(), s) } catch (err) {
    ignore(log, 'the tasks could not be saved on this device (storage full or blocked), so they were not sent to the account either', err, 'warn')
    return false
  }
  pushPref?.(bare(), s)
  try { if (typeof document !== 'undefined') document.dispatchEvent(new CustomEvent('nexusmd:data-changed', { detail: { collId: 'tasks' } })) } catch (err) { ignore(log, 'the change signal for cloud sync could not be sent', err, 'debug') }
  return true
}

/** After a damaged list: start over with an empty one (the damaged text was kept aside when it was read). */
export function startNewTaskList() {
  const { storage } = getPlannerRuntime()
  try { storage.setItem(tasksStorageKey(), '[]'); damaged = false } catch (err) { ignore(log, 'a new tasks list could not be started (storage full or blocked)', err, 'warn') }
}

function readLocal(suffix, empty) {
  const { storage, getProfileKey } = getPlannerRuntime()
  try { const raw = storage.getItem(getProfileKey(bare(suffix))); return raw == null ? empty : JSON.parse(raw) } catch (err) {
    ignore(log, `a tasks setting (${suffix}) could not be read`, err, 'warn')
    return empty
  }
}
function writeLocal(suffix, value) {
  const { storage, getProfileKey } = getPlannerRuntime()
  storage.setItem(getProfileKey(bare(suffix)), typeof value === 'string' ? value : JSON.stringify(value))
}

export const loadMigrationLog = () => { const l = readLocal('.migrationLog', []); return Array.isArray(l) ? l : [] }
export function saveMigrationLog(entries) {
  try { writeLocal('.migrationLog', entries); return true } catch (err) { ignore(log, 'the log of moved tasks could not be saved', err, 'warn'); return false }
}
export const isTasksMigrated = () => readLocal('.migrated', null) === 1
export const isBannerDismissed = () => readLocal('.bannerDismissed', null) === 1
export function dismissBanner() {
  try { writeLocal('.bannerDismissed', '1') } catch (err) { ignore(log, 'the tasks banner could not be marked as dismissed', err, 'warn') }
}

const NOTHING = Object.freeze({ ran: false, moved: 0, weeks: 0, merged: 0 })
let lastMigration = NOTHING
/** What the move did when it ran in this session (the banner reads the log for earlier runs). */
export const lastTasksMigration = () => lastMigration

/**
 * Moves the Planner's "My tasks" rows into the tasks, once per profile. Tasks already stored (synced from a device
 * that moved first) are kept; the move's ids are the same on every device, so its tasks are not added twice.
 * Writes the tasks, then the log, then the flag; nothing at all if the move cannot be worked out.
 */
export function ensureTasksMigrated() {
  if (isTasksMigrated()) return NOTHING
  let result
  try {
    const weeks = [...getWeeksWithData()].map(key => {
      const [year, week] = key.split('-W').map(Number)
      return { week: key, data: loadWeekPlanner(year, week)?.data || {} }
    })
    result = migrateWeeks(weeks)
  } catch (err) {
    ignore(log, 'the planner tasks could not be moved into the tasks list; they stay in their weeks and the move is tried again next time', err, 'warn')
    return NOTHING
  }
  const existing = loadTasks()
  const have = new Set(existing.map(t => t.id))
  const added = result.tasks.filter(t => !have.has(t.id))
  if (added.length && !saveTasks([...existing, ...added])) return NOTHING
  if (!saveMigrationLog(result.log)) return NOTHING
  try { writeLocal('.migrated', '1') } catch (err) { ignore(log, 'the tasks move could not be marked done, so it runs again next time (it adds nothing twice)', err, 'warn') }
  const weeksWithRows = new Set(result.log.map(e => e.week)).size
  const merged = result.merges.reduce((n, m) => n + m.weeks.length - 1, 0)
  lastMigration = { ran: true, moved: result.tasks.length, weeks: weeksWithRows, merged }
  return lastMigration
}
