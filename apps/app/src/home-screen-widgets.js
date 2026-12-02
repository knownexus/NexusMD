// home-screen-widgets.js — feeds the Android home-screen widgets (Tasks, Notes, Git, Links). The web app owns all the
// data (localStorage), so it pushes a small snapshot to the HomeWidgets native plugin (HomeWidgetsPlugin.java), which
// keeps it in SharedPreferences for the widget providers to draw. A tap on a widget opens nexusmd://widget/<kind>,
// which routeWidgetLink() turns back into a navigation inside the app.
import { registerPlugin, Capacitor } from '@capacitor/core'
import { readTarget, shortcutTitle, rendererLog, ignore, sortTasks, isOpen, weekKey, plFmtYmd } from '@nexusmd/core'

export const homeWidgetsPlugin = Capacitor.isNativePlatform() ? registerPlugin('HomeWidgets') : null
const log = rendererLog('app', 'home-screen-widgets')

// Tasks: the widget filters them itself (Today + overdue, This week, All open, Inbox), so it gets every open one.
const MAX = { tasks: 50, notes: 8, git: 6, links: 8 }
const clip = (s, n = 80) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
const snippet = (body) => clip(String(body ?? '').replace(/[#>*`\-]/g, ''), 80)

/**
 * The data the widgets draw. Confidential notes are left out entirely: a widget is visible on a locked phone.
 * @returns {{ v: 1, updatedAt: number, tasks: {open:number,items:object[]}, notes: {items:object[]}, git: {openPrs:number,failedBuilds:number,items:object[]}, links: object[] }}
 */
export function buildWidgetSnapshot({ tasks = [], notes = [], prs = [], builds = [], homeWidgets = [], needsMe = () => false, now = Date.now(), today = new Date() } = {}) {
  const open = sortTasks((Array.isArray(tasks) ? tasks : []).filter(t => t && isOpen(t) && !t.confidential), today)
  const activePrs = (Array.isArray(prs) ? prs : []).filter(p => p && p.status === 'active' && !p.draft)
  const failed = (Array.isArray(builds) ? builds : []).filter(b => b && b.status === 'failed')
  const links = []
  for (const w of Array.isArray(homeWidgets) ? homeWidgets : []) {
    if (w?.type !== 'link') continue
    const t = readTarget(w.config)
    // `kind` is what the Links widget shows at the end of the row: folder, file or document.
    if (t) links.push({ id: String(w.id), title: clip(shortcutTitle(t), 60), kind: t.target === 'doc' ? 'document' : t.kind === 'folder' ? 'folder' : 'file' })
  }
  return {
    v: 1,
    updatedAt: now,
    tasks: {
      open: open.length,
      items: open.slice(0, MAX.tasks).map(t => {
        const steps = Array.isArray(t.steps) ? t.steps : []
        return {
          id: String(t.id), title: clip(t.title || t.task), priority: clip(t.priority, 20), status: t.status || 'To Do',
          due: t.due || '', week: t.week || '', steps: steps.length ? `${steps.filter(s => s?.done).length}/${steps.length}` : '',
        }
      }),
      today: plFmtYmd(today),
      thisWeek: weekKey(today),
    },
    notes: {
      // Open notes only: the widget ticks them done, as the Notes screen does. `updatedAt` gives the row its age.
      items: (Array.isArray(notes) ? notes : []).filter(n => n && !n.confidential && n.status !== 'done').slice(0, MAX.notes)
        .map(n => ({ id: String(n.id), title: clip(n.title || snippet(n.body) || 'Untitled'), updatedAt: Date.parse(n.updatedAt) || 0 })),
    },
    git: {
      openPrs: activePrs.length,
      failedBuilds: failed.length,
      items: activePrs.slice(0, MAX.git).map(p => ({ id: String(p.id), title: clip(p.title), state: prState(p, needsMe) })),
    },
    links: links.slice(0, MAX.links),
  }
}

/**
 * A PR's review state as the Git widget shows it: 'needs' (yours to review, by the PR page's own rule), 'changes'
 * (a reviewer rejected or is waiting for the author), 'approved' (approved, nobody against), or '' (none yet).
 */
function prState(pr, needsMe) {
  let mine = false
  try { mine = !!needsMe(pr) } catch (err) { ignore(log, 'whether a PR needs me could not be worked out for the widget', err, 'debug') }
  if (mine) return 'needs'
  // The app's PRs (ADO and GitHub mappers) keep ids in `reviewers` and the votes in `reviewerDetails`.
  const votes = (Array.isArray(pr.reviewerDetails) ? pr.reviewerDetails : []).map(r => Number(r?.vote) || 0)
  if (votes.some(v => v < 0)) return 'changes'
  if (votes.some(v => v > 0)) return 'approved'
  return ''
}

/** Hands the snapshot to the native side. Resolves false (never throws) when there is no native plugin. */
export async function pushWidgetSnapshot(snapshot, plugin = homeWidgetsPlugin) {
  if (!plugin) return false
  try { await plugin.setSnapshot({ json: JSON.stringify(snapshot) }); return true } catch { return false }
}

const VIEWS = { tasks: 'tasks', notes: 'notes', git: 'pr' }
// The widgets' + buttons: open the app on a new task (the Tasks page, from the quick sheet's "More options") or a new
// note. Git's + opens the pull requests (a PR is not made on the phone); Links' + opens Home on adding a shortcut.
const ACTIONS = {
  'tasks/new': { view: 'tasks', action: 'new-task' },
  'notes/new': { view: 'notes', action: 'new-note' },
  'git/new': { view: 'pr' },
  'link/new': { view: 'dashboard', action: 'add-shortcut' },
}

/**
 * What a nexusmd://widget/... address asks the app to do, or null when it is not a widget address.
 * { view } opens a page; { target } opens a Home link shortcut (found by its widget id in homeWidgets).
 */
export function routeWidgetLink(url, homeWidgets = []) {
  let u
  try { u = new URL(String(url)) } catch { return null }
  if (u.protocol !== 'nexusmd:' || u.hostname !== 'widget') return null
  const kind = u.pathname.replace(/^\/+/, '')
  if (ACTIONS[kind]) return { ...ACTIONS[kind] }
  if (kind === 'tasks/open') {
    const id = u.searchParams.get('id')
    return id ? { view: 'tasks', filter: { taskId: id } } : { view: 'tasks' }
  }
  if (VIEWS[kind]) return { view: VIEWS[kind] }
  if (kind === 'link') {
    const w = (Array.isArray(homeWidgets) ? homeWidgets : []).find(x => x?.type === 'link' && String(x.id) === u.searchParams.get('id'))
    const target = w ? readTarget(w.config) : null
    return target ? { view: 'dashboard', target } : { view: 'dashboard' }
  }
  return null
}

/**
 * What the Tasks widget queued since the app last asked (status changes and quick adds from its sheet, ticks); the
 * plugin forgets them once given. An older plugin without the queue gives its ticks, as Done actions. Never throws.
 */
export async function takeTaskActions(plugin = homeWidgetsPlugin) {
  try {
    if (plugin?.takeTaskActions) {
      const r = await plugin.takeTaskActions()
      return Array.isArray(r?.actions) ? r.actions : []
    }
    return (await takeDoneTasks(plugin)).map(id => ({ op: 'status', id, status: 'Done' }))
  } catch (err) {
    ignore(log, 'the widget\'s queued task changes could not be read; they are asked for again next time', err, 'debug')
    return []
  }
}

/** The task ids ticked on a widget since the app last asked (the plugin forgets them once given). Never throws. */
export async function takeDoneTasks(plugin = homeWidgetsPlugin) {
  if (!plugin?.takeDoneTasks) return []
  try {
    const r = await plugin.takeDoneTasks()
    return Array.isArray(r?.ids) ? r.ids.map(String) : []
  } catch (err) {
    ignore(log, 'the tasks ticked on the widget could not be read; they are asked for again next time', err, 'debug')
    return []
  }
}

/**
 * Focuses the Planner's tasks quick-add field once it is on screen (a widget's +). False when there is none (the drawer or
 * inline entry style): another section's field is never used, so a new task cannot land in, say, meeting notes.
 */
export async function focusQuickAdd(doc = document, tries = 20, wait = 100) {
  for (let i = 0; i < tries; i++) {
    const input = doc.querySelector('input[aria-label="Add to My tasks"]')
    if (input) { input.focus(); return true }
    await new Promise(r => setTimeout(r, wait))
  }
  return false
}

/** Fired after the navigation for a widget's +, so a page already on screen hears it (it is not remounted). */
export const WIDGET_ACTION_EVENT = 'helm:widget-action'

/** True once for a waiting widget action of this name (window.NexusMDNav.action), which it clears so it never fires again. */
export function takeNavAction(name) {
  const nav = typeof window !== 'undefined' ? window.NexusMDNav : null
  if (!nav || nav.action !== name) return false
  window.NexusMDNav = { ...nav, action: null }
  return true
}

/** The note ids ticked on the Notes widget since the app last asked (the plugin forgets them once given). Never throws. */
export async function takeDoneNotes(plugin = homeWidgetsPlugin) {
  if (!plugin?.takeDoneNotes) return []
  try {
    const r = await plugin.takeDoneNotes()
    return Array.isArray(r?.ids) ? r.ids.map(String) : []
  } catch (err) {
    ignore(log, 'the notes ticked on the widget could not be read; they are asked for again next time', err, 'debug')
    return []
  }
}

/** Fired after the notes store changed outside the Notes screen (a widget tick), so an open one reads it again. */
export const NOTES_CHANGED_EVENT = 'helm:notes-changed'

/**
 * Marks the ticked notes done as the Notes screen does (status 'done', this week, changed now) in the notes store
 * (`load()` → notes, `save(notes)`). True when it saved; notes already done or not found are left as they are.
 */
export function saveDoneNotes(ids, { load, save, weekLabel, now = () => new Date().toISOString() }) {
  const want = new Set((Array.isArray(ids) ? ids : []).map(String))
  if (!want.size) return false
  const notes = load()
  if (!Array.isArray(notes)) return false
  let changed = false
  const next = notes.map(n => {
    if (!n || !want.has(String(n.id)) || n.status === 'done') return n
    changed = true
    return { ...n, status: 'done', completedWeek: weekLabel, updatedAt: now() }
  })
  if (changed) save(next)
  return changed
}

