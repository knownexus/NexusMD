// sync-labels.js — a readable name for any canonical sync id (the conflicts list, the conflict dialog, the purge list).
// Ids are self-describing (see key-registry.js), so no registry is needed; a record's title or name is used when the
// value carries one.
import { WIDGET_CONFIG_TYPES } from '../widgets/index.js'
import { rendererLog, ignore } from '../../log.js'

const log = rendererLog('account', 'sync-labels')

const TWEAK_LABELS = {
  theme: 'Theme', lightTheme: 'Light theme', dimTheme: 'Dim theme', darkTheme: 'Dark theme', density: 'Density',
  typeLabels: 'Type labels', quickLinks: 'Quick links', showMarkdown: 'Documents in the phone\'s bar',
}
const COLLECTION_LABELS = {
  'planner.globalNotes': 'Note', 'planner.versions': 'Planner version', 'calendar.events': 'Calendar event', lists: 'List',
  'timelog.v1': 'Time entry', md_documents: 'Document', json_editor_documents: 'JSON document', html_documents: 'HTML document',
  regex_tester_documents: 'Regex test', 'dbManager.savedQueries': 'Saved query', tasks: 'Task',
}
const SERVICE = { ado: 'Azure DevOps', github: 'GitHub', jira: 'Jira' }
const FIELD_LABELS = {
  org: 'organisation', pat: 'personal access token', projects: 'projects', testProject: 'test project',
  uatProject: 'UAT project', uatPipelineId: 'UAT pipeline', uatBranch: 'UAT branch', refreshSecs: 'refresh interval',
  workItems: 'work items', repos: 'repositories', issues: 'issues', inWork: 'in-work filter', login: 'login',
  site: 'site', email: 'email', apiToken: 'API token', projectKeys: 'project keys', jql: 'query', boardId: 'board',
  enabled: 'on or off',
}
const PLATFORM = { nexusmd: 'Desktop', helm: 'Android' }

const parsed = (value) => {
  if (value && typeof value === 'object') return value
  if (typeof value !== 'string') return null
  try { const v = JSON.parse(value); return v && typeof v === 'object' ? v : null } catch (err) {
    ignore(log, 'a sync item value is not JSON, so it is named without its title', err, 'debug')
    return null
  }
}
const nameOf = (value) => {
  const v = parsed(value)
  const n = v && (v.title || v.name || v.label || v.summary)
  return typeof n === 'string' && n.trim() ? n.trim() : null
}
const withName = (area, value) => { const n = nameOf(value); return n ? `${area}: ${n}` : area }

function widgetLabel(value) {
  const w = parsed(value)
  const t = w && WIDGET_CONFIG_TYPES[w.type]
  if (!t) return 'Widget'
  let title = t.label
  try { if (typeof t.title === 'function') title = t.title(w.config || {}) || t.label } catch (err) {
    ignore(log, 'a widget title could not be built from its settings, so its type names it', err, 'debug')
  }
  return `Widget: ${title}`
}

export function describeSyncItem(id, value) {
  if (typeof id !== 'string' || !id) return 'Unknown item'
  if (id === 'profiles') return 'Profiles'
  if (id === 'activeProfileId') return 'Profile in use on this device'
  let m = /^sec:(nexusmd|helm):/.exec(id)
  if (m) return `Saved sign-in (${m[1] === 'nexusmd' ? 'desktop' : 'Android'})`
  m = /^p\.[^.#]+\.tweaks#(.+)$/.exec(id)
  if (m) return TWEAK_LABELS[m[1]] || m[1]
  if (/^p\.[^.#]+\.widgets#/.test(id)) return widgetLabel(value)
  if (/^(?:nexusmd|helm):p\.[^.#]+\.widgetPlacement$/.test(id)) return 'Widget positions on this device'
  m = /^p\.[^.#]+\.(ado|github|jira)\.(.+)$/.exec(id) || /^(ado|github|jira)\.(.+)$/.exec(id)
  if (m) return `${SERVICE[m[1]]} ${FIELD_LABELS[m[2]] || m[2]}`
  // Content both apps share, under its neutral id: a list, task or note by name, a planner week by its number.
  m = /^p\.[^.#]+\.([^#]+)(?:#.*)?$/.exec(id)
  if (m) {
    const week = /^planner\.week\.(\d+)-W(\d+)$/.exec(m[1])
    if (week) return `Planner week ${Number(week[2])}, ${week[1]}`
    if (COLLECTION_LABELS[m[1]]) return withName(COLLECTION_LABELS[m[1]], value)
  }
  m = /^(nexusmd|helm):(?:p\.[^.#]+\.)?(.+)$/.exec(id)
  if (m) {
    const [, ns, rest] = m
    const tf = /^tweaks#(.+)$/.exec(rest)
    if (tf) return `${PLATFORM[ns]} setting: ${tf[1]}`
    const i = rest.indexOf('#')
    const base = i > 0 ? rest.slice(0, i) : rest
    if (COLLECTION_LABELS[base]) return withName(COLLECTION_LABELS[base], value)
    return `${PLATFORM[ns]}: ${rest}`
  }
  return id
}
