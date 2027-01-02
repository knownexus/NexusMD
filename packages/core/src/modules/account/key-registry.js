// key-registry.js — decides, for every localStorage key on a device, whether it syncs to the
// account, at which level, and under which canonical item id.
//
//   level 'account'  shared by every device signed in to the account
//   level 'device'   a per-device preference (still synced, but kept in the device container)
//
// Canonical ids (they only ever appear inside encrypted payloads; the sync engine hashes them
// to opaque ids, so readability is fine):
//   profiles / activeProfileId       neutral, identical on every platform
//   tweaks.account / tweaks.device   the two halves of the tweaks object (helm only; see splitTweaks)
//   [p.<pid>.]<alias id>             neutral ids for the ADO / GitHub / Jira connection fields,
//                                    plain keys and (nexusmd) secrets named `nexusmd.p.<pid>.<alias>`
//   p.<pid>.<content name>[#<rec>]   neutral ids for the content both apps keep under the same name
//                                    and shape (SHARED_CONTENT: lists, planner, tasks, calendar, time log)
//   <ns>:<rest>                      everything else (tokens included), private to a platform
//   <ns>:<rest>#<recordId>           one record of a collection, or one field of a field map (nexusmd)
//   sec:<ns>:<name>                  any other secure-storage entry, private to a platform
//
// nexusmd (desktop, registry v2) differs from helm (Android, the Milestone 1 rules, unchanged):
//   - user data lives only under `nexusmd.p.<pid>.`; outside it only `profiles`, `activeProfileId`
//     and `feature.*` sync, every other global key is not synced;
//   - device level: `sidebar.width`, any key ending in `.local`, and the settings that hold this
//     machine's paths (MACHINE_PATHS); everything else under a profile is account level;
//   - content keys (COLLECTIONS) are record collections (`kind: 'collection'`), the per-profile
//     tweaks key is a field map (`kind: 'fields'`), and every result says whether the app writes
//     the value on its own (`auto`, see MACHINE_WRITTEN).
//
// Headless: no localStorage access here. The platform passes in the storage keys it has.

const NAMESPACES = ['nexusmd', 'helm']

// Caches and in-flight state: rebuilt on their own, and stale or wrong on another machine.
// Shared with the desktop settings file (apps/desktop/src/settings-file.js), which carries
// secrets decrypted instead of as `<ns>.sec.*` keys. Namespace-aware: covers desktop
// (`nexusmd.`) and Android (`helm.`) keys alike.
// The damaged copy a restore keeps (see sync/collections.js): `<ns>.[p.<pid>.]sync.quarantine.<collection>.<item>.<time>`.
// It is private text, so it is never synced or exported, and it lives inside its profile so deleting the
// profile deletes it.
export const QUARANTINE_KEY = /^(?:nexusmd|helm)\.(?:p\.[^.]+\.)?sync\.quarantine\./
export const isQuarantineKey = (key) => QUARANTINE_KEY.test(key)

export const SYNC_SKIP = [
  /^(?:nexusmd|helm)\.sec\./,
  /^(?:nexusmd|helm)\.oauth\.pending$/,
  /^(?:nexusmd|helm)\.sync\.base\./,
  QUARANTINE_KEY,
  /\.cache(\.v\d+)?$/,
  /\.wiTypeDefs\./,
  /\.git\.snapshot$/,
  /^(?:nexusmd|helm)\.(?:p\.[^.]+\.)?workitems\.status\.v\d+$/,
]

export const isSkippedKey = (key) => SYNC_SKIP.some(re => re.test(key))

// helm keys that never sync, on top of NEVER_SYNC. The content Milestone 1 did not carry (lists,
// planner, tasks, calendar, time log) has joined SHARED_CONTENT, which both apps sync inside a profile.
const CONTENT_NEVER_SYNC = [
  // The shared content only syncs inside a profile; a copy outside one (from before profiles) stays put.
  /^helm\.(?:lists|tasks|calendar\.events|timelog|planner\.(?:week|globalNotes|versions))(?:\.|$)/,
  // The phone's time log under its old name (time-log-key.js moves it to timelog.v1), and the backup
  // copies of a damaged log the Time view kept under that naming: private, never synced.
  /^helm\.(?:p\.[^.]+\.)?nexusmd\.(?:timelog|sync\.quarantine)\./,
]

// On top of the shared skip list, keys that account sync never carries: the account's own
// state and device-local state.
const NEVER_SYNC = [
  /\.account\./,
  /^(?:nexusmd|helm)\.(?:p\.[^.]+\.)?planner$/,   // Android's legacy whole-planner blob
  // Device-local state: queued unsent mutations (must not replay on another device), large
  // virtual-file blobs, SAF folder URIs that mean nothing elsewhere, and migration markers.
  /^(?:nexusmd|helm)\.(?:p\.[^.]+\.)?offlineQueue$/,
  // The desktop's open tabs: where this window is. Taken from another computer they would reload this one.
  /^nexusmd\.(?:p\.[^.]+\.)?tabs$/,
  /^(?:nexusmd|helm)\.(?:p\.[^.]+\.)?tasks\.(?:migrated|migrationLog|bannerDismissed|reminded)$/,
  /\.android\.(?:editorfs|apifs):/,
  /\.android\.editor\.safFolders$/,
  /^(?:nexusmd|helm)\.(?:p\.[^.]+\.)?(?:migrated|planner\.legacyMigrated)$/,
]

// Connection fields that mean the same thing on both platforms but are stored under different
// names. Verified against core's makeAdoConfig / makeGithubConfig / makeJiraConfig (which both
// platforms use) and the key builders in modules/work/src/renderer/{ado,github,jira}-client.js
// (desktop: getProfileKey('ado.' | 'github.' | 'jira.' + name)) and apps/app/src/{ado,github,jira}-client.js
// (Android: getProfileKey('helm.android.' | 'helm.android.github.' | 'helm.android.jira.' + name)).
// `nexusmd` and `helm` are the key names after the `<ns>.` or `<ns>.p.<pid>.` prefix.
const ADO_FIELDS = ['org', 'pat', 'projects', 'testProject', 'uatProject', 'uatPipelineId', 'uatBranch', 'refreshSecs', 'workItems']
const GITHUB_FIELDS = ['pat', 'repos', 'issues', 'inWork', 'login', 'refreshSecs']
const JIRA_FIELDS = ['site', 'email', 'apiToken', 'projectKeys', 'jql', 'boardId', 'enabled', 'refreshSecs']

export const ALIASES = Object.freeze([
  ...ADO_FIELDS.map(n => ({ id: `ado.${n}`, nexusmd: `ado.${n}`, helm: `android.${n}` })),
  ...GITHUB_FIELDS.map(n => ({ id: `github.${n}`, nexusmd: `github.${n}`, helm: `android.github.${n}` })),
  ...JIRA_FIELDS.map(n => ({ id: `jira.${n}`, nexusmd: `jira.${n}`, helm: `android.jira.${n}` })),
].map(Object.freeze))

// Everything in tweaks that follows the person; every other field (known device ones and any
// the future adds) stays on the device. `homeWidgets` joined later (it was device level in M1), so a first
// sync where both sides already hold different widgets raises a conflict rather than silently taking the
// other side's.
export const TWEAK_ACCOUNT_FIELDS = Object.freeze([
  'theme', 'lightTheme', 'dimTheme', 'darkTheme', 'density', 'typeLabels', 'quickLinks', 'showMarkdown',
  'homeWidgets',
])

// The tweaks fields both apps share, per profile, under neutral ids (`p.<pid>.tweaks#<field>`). homeWidgets is shared too,
// but as one record per widget with its placement kept per device (see routeField and widget-sync.js).
export const SHARED_TWEAK_FIELDS = Object.freeze(TWEAK_ACCOUNT_FIELDS.filter(f => f !== 'homeWidgets'))

// nexusmd tweaks fields kept per device: where the Dashboard's widgets sit on this machine's screens.
const DEVICE_TWEAK_FIELDS_V2 = new Set(['dashLayouts'])

// Per-device preferences, matched against the key name without its `<ns>.` / `p.<pid>.` prefix.
// The Milestone 1 list: still the rule for helm, and what wasDeviceLevelInM1 recognises.
const M1_DEVICE_LEVEL = [
  /^sidebar\.width$/,
  /^fields\./,
  /^builds\.(?:collapsed|sortDir|hiddenCols|colOrder|statuses)$/,
  /^wi\./,
  /^notif\./,
  /^refreshInterval$/,
  /^markdown\.textSize$/,
]

// nexusmd: settings that hold filesystem paths, which only mean something on the machine they
// were set on (a Windows C:/ path on a Mac, a Mac /Users/ path on Linux). New ones should use a
// `<area>.local` key instead, which is device level without being listed here.
//   devenv.config          devenv's folder, PowerShell executable and profile
//   outputPath             the output folder
//   editor.recent          recently opened files and folders
//   dbManager.local        SQLite file paths of saved connections (the rest of them sync)
const MACHINE_PATHS = [/^devenv\.config$/, /^outputPath$/, /^editor\.recent$/]

// nexusmd: the per-device preferences: the window layout of this machine, any `.local` key
// (git.local, dbManager.local: Git Workspace repos and roots, SQLite paths), and MACHINE_PATHS.
// The app writes sidebar.width both globally and per profile; both forms sync, at device level.
const DEVICE_LEVEL = [/^sidebar\.width$/, /\.local$/, ...MACHINE_PATHS]
const GLOBAL_DEVICE_LEVEL = /^sidebar\.width$/

// nexusmd: connection fields that are credentials. They sync only as secrets (neutral id
// `p.<pid>.<alias id>`, secure-storage name `nexusmd.p.<pid>.<alias name>`); a plaintext key
// holding one is never synced (the token migration moves it into secure storage).
const TOKEN_ALIAS_IDS = new Set(['ado.pat', 'github.pat', 'jira.apiToken'])

// nexusmd content keys that hold many records, matched against the name after `p.<pid>.`.
// `path` is where the record array sits in the stored JSON: null for an array at the root,
// otherwise the property of the root object that holds it. Each record syncs as its own item,
// `<base id>#<record id>`.
export const COLLECTIONS = Object.freeze([
  { name: /^planner\.globalNotes$/, path: null },
  { name: /^planner\.versions$/, path: null },
  { name: /^calendar\.events$/, path: null },
  { name: /^lists$/, path: 'lists' },
  { name: /^timelog\.v1$/, path: 'entries' },
  { name: /^md_documents$/, path: 'docs' },
  { name: /^json_editor_documents$/, path: null },
  { name: /^html_documents$/, path: null },
  { name: /^regex_tester_documents$/, path: null },
  { name: /^dbManager\.savedQueries$/, path: null },
  { name: /^tasks$/, path: null },
].map(Object.freeze))

// nexusmd values the app writes on its own (token refreshes, seen flags, collapsed state,
// last-used markers, open-connection lists), matched against the name after `p.<pid>.`. They
// resolve newest-wins and never raise a conflict.
export const MACHINE_WRITTEN = Object.freeze([
  /\.auth$/,
  /^seenPr$/,
  /collapsed/i,
  /^dbManager\.(openConnections|listHidden|lastType)$/,
  /^apiClient\.collapsedDirs$/,
  /^planner\.(reminderDismissed|landing)$/,
  /^editor\.recent$/,
])

const isMachineWritten = (name) => MACHINE_WRITTEN.some(re => re.test(name))

// Content both apps keep under the same name (after `<ns>.p.<pid>.`) and in the same shape: the
// shared @nexusmd/ui planner, tasks, calendar and time log code and the core Lists model write it on desktop and
// Android alike. It syncs under neutral ids, `p.<pid>.<name>` (records `p.<pid>.<name>#<id>`),
// so a list, week, note or task edited on one platform reaches the other. `path` is as in
// COLLECTIONS; planner weeks are one plain item per week. Desktop synced these under
// `nexusmd:p.<pid>.<name>` before (registry v2): those items are no longer placed, and the
// desktop's copy goes out again under the neutral id.
export const SHARED_CONTENT = Object.freeze([
  { name: /^lists$/, path: 'lists' },
  // planner-storage.js weekKeyBare: `planner.week.<year>-W<two-digit week>`.
  { name: /^planner\.week\.\d{4}-W\d{2}$/ },
  { name: /^planner\.globalNotes$/, path: null },
  { name: /^planner\.versions$/, path: null },
  { name: /^tasks$/, path: null },
  { name: /^calendar\.events$/, path: null },
  // The phone's log was at `nexusmd.timelog.v1` under its profile until time-log-key.js moved it here.
  { name: /^timelog\.v1$/, path: 'entries' },
].map(Object.freeze))

const sharedContentOf = (name) => SHARED_CONTENT.find(c => c.name.test(name)) ?? null

// The classification of a shared content key, on either platform.
function classifyShared(pid, name) {
  const c = sharedContentOf(name)
  if (!c) return null
  // `shared`: edited on both platforms, so Android also asks about a clash rather than taking the newer copy.
  // `content`: the person's own data, not a setting's default, so a device's first sync asks too (account-sync.js).
  const base = { id: `p.${pid}.${name}`, level: 'account', auto: isMachineWritten(name), shared: true, content: true }
  return 'path' in c ? { ...base, kind: 'collection', collection: { path: c.path } } : base
}

const TWEAKS_DEVICE_ID = 'tweaks.device'

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v)

// Remote JSON can carry own '__proto__' / 'constructor' / 'prototype' properties; assigning them
// with a plain `obj[k] = v` could reach Object.prototype. They are never kept.
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const ownSafeEntries = (obj) => (isPlainObject(obj)
  ? Object.keys(obj).filter(k => !UNSAFE_KEYS.has(k)).map(k => [k, obj[k]])
  : [])

export function createKeyRegistry({ namespace, getActiveProfileId } = {}) {
  if (!NAMESPACES.includes(namespace)) {
    throw new Error(`createKeyRegistry requires namespace 'nexusmd' or 'helm' (got ${JSON.stringify(namespace)})`)
  }
  const prefix = `${namespace}.`
  const secPrefix = `${namespace}.sec.`
  const otherAliasField = namespace // 'nexusmd' | 'helm': the ALIASES column for this platform
  const byName = new Map(ALIASES.map(r => [r[otherAliasField], r]))
  const byId = new Map(ALIASES.map(r => [r.id, r]))
  const v2 = namespace === 'nexusmd'
  const neverSync = v2 ? NEVER_SYNC : [...NEVER_SYNC, ...CONTENT_NEVER_SYNC]

  // '<ns>.p.<pid>.<name>' -> { pid, name }; '<ns>.<name>' -> { pid: null, name }.
  const parse = (key) => {
    const rest = key.slice(prefix.length)
    const m = /^p\.([^.]+)\.(.+)$/.exec(rest)
    return m ? { pid: m[1], name: m[2], rest } : { pid: null, name: rest, rest }
  }

  const isAccountSecretName = (name) => /(?:^|\.)account\./.test(name)

  // nexusmd (registry v2). `#` separates a record id from its base id, so no key holding one
  // is synced: its id would read as a record of another item.
  function classifyV2({ pid, name, rest }) {
    if (rest.includes('#')) return null
    if (!pid) {
      if (name === 'profiles') return { id: 'profiles', level: 'account', auto: false }
      if (name === 'activeProfileId') return { id: 'activeProfileId', level: 'device', auto: false }
      // Outside a profile only the window layout is a device preference; paths belong under a profile.
      if (/^feature\./.test(name) || GLOBAL_DEVICE_LEVEL.test(name)) {
        return { id: `${namespace}:${rest}`, level: 'device', auto: false }
      }
      return null // global user data is not synced; it belongs under a profile
    }
    const auto = isMachineWritten(name)
    const id = `${namespace}:${rest}`
    if (name === 'tweaks') return { id, level: 'account', kind: 'fields', auto, pid }
    const coll = COLLECTIONS.find(c => c.name.test(name))
    if (coll) return { id, level: 'account', kind: 'collection', collection: { path: coll.path }, auto }
    const level = DEVICE_LEVEL.some(re => re.test(name)) ? 'device' : 'account'
    const alias = byName.get(name)
    if (alias && TOKEN_ALIAS_IDS.has(alias.id)) return null // a token syncs only as a secret
    return { id: alias ? `p.${pid}.${alias.id}` : id, level, auto }
  }

  function classify(storageKey) {
    if (typeof storageKey !== 'string' || !storageKey.startsWith(prefix)) return null
    if (isSkippedKey(storageKey) || neverSync.some(re => re.test(storageKey))) return null
    const parsed = parse(storageKey)
    const { pid, name, rest } = parsed
    if (!name) return null
    if (pid && !rest.includes('#')) {
      const shared = classifyShared(pid, name)
      if (shared) return shared
    }
    if (v2) return classifyV2(parsed)

    if (!pid && name === 'profiles') return { id: 'profiles', level: 'account' }
    if (!pid && name === 'activeProfileId') return { id: 'activeProfileId', level: 'device' }

    // Each profile's tweaks are a field map, as on desktop; the shared fields and widgets cross platforms (routeField).
    // Tweaks outside a profile are not synced.
    if (name === 'tweaks') return pid ? { id: `${namespace}:${rest}`, level: 'device', kind: 'fields', auto: false, pid } : null

    const level = M1_DEVICE_LEVEL.some(re => re.test(name)) ? 'device' : 'account'
    const alias = byName.get(name)
    if (alias) return { id: pid ? `p.${pid}.${alias.id}` : alias.id, level }
    return { id: `${namespace}:${rest}`, level }
  }

  function toStorageKey(id) {
    if (typeof id !== 'string' || !id) return null
    let key = null

    const token = tokenSecretName(id)
    if (token) return `${secPrefix}${token}`

    const secret = /^sec:(nexusmd|helm):(.+)$/.exec(id)
    if (secret) {
      if (secret[1] !== namespace || isAccountSecretName(secret[2])) return null
      return `${secPrefix}${secret[2]}`
    }

    const own = /^(nexusmd|helm):(.+)$/.exec(id)
    if (own) {
      if (own[1] !== namespace) return null
      key = `${prefix}${own[2]}`
    } else if (id === 'profiles' || id === 'activeProfileId') {
      key = `${prefix}${id}`
    } else {
      const shared = /^p\.([^.#]+)\.([^#]+)$/.exec(id)
      if (shared && sharedContentOf(shared[2])) {
        key = `${prefix}p.${shared[1]}.${shared[2]}`
      } else {
        const m = /^(?:p\.([^.]+)\.)?(.+)$/.exec(id)
        const alias = m && byId.get(m[2])
        if (!alias) return null
        key = `${prefix}${m[1] ? `p.${m[1]}.` : ''}${alias[namespace]}`
      }
    }

    // Accept only the canonical id classify gives this key, so a remote id can neither name a
    // key that is not synced nor reach a key through a second spelling (e.g. 'nexusmd:tweaks').
    return classify(key)?.id === id ? key : null
  }

  function splitTweaks(obj) {
    const account = {}
    const device = {}
    if (!isPlainObject(obj)) return { account, device }
    for (const [k, v] of ownSafeEntries(obj)) {
      if (TWEAK_ACCOUNT_FIELDS.includes(k)) account[k] = v
      else device[k] = v
    }
    return { account, device }
  }

  function mergeTweaks(local, { account, device } = {}) {
    const out = {}
    for (const [k, v] of ownSafeEntries(local)) out[k] = v
    for (const [k, v] of ownSafeEntries(account)) if (TWEAK_ACCOUNT_FIELDS.includes(k)) out[k] = v
    for (const [k, v] of ownSafeEntries(device)) if (!TWEAK_ACCOUNT_FIELDS.includes(k)) out[k] = v
    return out
  }

  // Union by id, local entries first (in their order), then remote-only ones. For the same id the
  // entries are combined field by field and the later one wins: remote over local, and the last
  // of two duplicates inside one list. That is the Milestone 1 rule; it does not claim the remote
  // is newer. Nothing is ever deleted.
  const mergeProfiles = (local, remote) => {
    const out = []
    const index = new Map()
    const take = (list) => {
      if (!Array.isArray(list)) return
      for (const p of list) {
        if (!isPlainObject(p) || typeof p.id !== 'string' || !p.id || UNSAFE_KEYS.has(p.id)) continue
        const fields = Object.fromEntries(ownSafeEntries(p))
        if (index.has(p.id)) {
          out[index.get(p.id)] = { ...out[index.get(p.id)], ...fields }
        } else {
          index.set(p.id, out.length)
          out.push(fields)
        }
      }
    }
    take(local)
    take(remote)
    return out
  }

  // nexusmd (Task 5): profile records carry updatedAt / deletedAt / purgedAt. Per id the record
  // with the larger updatedAt wins as a whole (so a soft delete or a restore syncs instead of
  // being undone by the union); a purged record always wins and is kept forever as a tombstone
  // without data (id, name, the three times). Records with the same updatedAt (or none) keep
  // the Milestone 1 field merge, the later list winning.
  const tombstone = (p) => ({ id: p.id, name: p.name, updatedAt: p.updatedAt, deletedAt: p.deletedAt ?? null, purgedAt: p.purgedAt })
  const time = (v) => (Number.isFinite(v) ? v : 0)
  const mergeProfilesV2 = (local, remote) => {
    const out = []
    const index = new Map()
    const take = (list) => {
      if (!Array.isArray(list)) return
      for (const p of list) {
        if (!isPlainObject(p) || typeof p.id !== 'string' || !p.id || UNSAFE_KEYS.has(p.id)) continue
        const next = Object.fromEntries(ownSafeEntries(p))
        if (!index.has(p.id)) { index.set(p.id, out.length); out.push(next); continue }
        const i = index.get(p.id)
        const prev = out[i]
        if (prev.purgedAt && !next.purgedAt) continue
        if (next.purgedAt && !prev.purgedAt) { out[i] = next; continue }
        const dt = time(next.updatedAt) - time(prev.updatedAt)
        out[i] = dt > 0 ? next : dt < 0 ? prev : { ...prev, ...next }
      }
    }
    take(local)
    take(remote)
    return out.map((p) => (p.purgedAt ? tombstone(p) : p))
  }

  // Secure-storage entries, found by the platform as localStorage keys starting with secPrefix.
  // Account secrets are never synced (secretId returns null for them).
  // nexusmd: a token (TOKEN_ALIAS_IDS) kept as a secret (`nexusmd.p.<pid>.<alias name>`) gets the
  // neutral alias id `p.<pid>.<alias id>`, shared with Android, and that id is always a secret
  // id on this platform. Every other secret keeps the platform-private `sec:<ns>:<name>`.
  const neutralSecretId = (name) => {
    const m = /^nexusmd\.p\.([^.#]+)\.(.+)$/.exec(name)
    const alias = m && byName.get(m[2])
    return alias && TOKEN_ALIAS_IDS.has(alias.id) ? `p.${m[1]}.${alias.id}` : null
  }
  // The secure-storage name for a neutral token id, null for any other id (and on helm).
  function tokenSecretName(id) {
    if (!v2 || typeof id !== 'string') return null
    const n = /^p\.([^.#]+)\.(.+)$/.exec(id)
    const alias = n && TOKEN_ALIAS_IDS.has(n[2]) && byId.get(n[2])
    return alias ? `nexusmd.p.${n[1]}.${alias.nexusmd}` : null
  }
  const secretId = (name) => {
    if (typeof name !== 'string' || !name || isAccountSecretName(name)) return null
    if (v2 && name.includes('#')) return null // `#` separates record ids
    return (v2 && neutralSecretId(name)) || `sec:${namespace}:${name}`
  }
  const isSecretId = (id) => typeof id === 'string' && (id.startsWith('sec:') || !!tokenSecretName(id))
  // A plaintext storage key holding a token (nexusmd). Never synced; account switch removes it.
  const isPlainTokenKey = (key) => {
    if (!v2 || typeof key !== 'string' || !key.startsWith(prefix)) return false
    const { pid, name } = parse(key)
    const alias = pid && byName.get(name)
    return !!alias && TOKEN_ALIAS_IDS.has(alias.id)
  }
  // The secure-storage name for a secret id of this platform, null for the other platform's.
  const secretName = (id) => {
    if (typeof id !== 'string') return null
    const token = tokenSecretName(id)
    if (token) return token
    const m = /^sec:(nexusmd|helm):(.+)$/.exec(id)
    return m && m[1] === namespace && !isAccountSecretName(m[2]) ? m[2] : null
  }

  // The profile an item belongs to: `p.<pid>.` at the start of the canonical id, after `<ns>:`,
  // or at the start of a secret's name (`sec:<ns>:` then the name, itself maybe `<ns>.p.<pid>.`).
  const profileOf = (id) => {
    if (typeof id !== 'string') return null
    const s = id.replace(/^sec:(?:nexusmd|helm):/, '').replace(/^(?:nexusmd|helm)[:.]/, '')
    const m = /^p\.([^.#]+)\./.exec(s)
    return m ? m[1] : null
  }

  // True for ids whose value Milestone 1 kept in the device container: the active profile, the
  // device half of tweaks, keys matching the M1 device-level names, and (as field-map items)
  // every tweaks field that is not an M1 account field.
  const ownIdRe = new RegExp(`^${namespace}:(?:p\\.[^.#]+\\.)?(.+)$`)
  const wasDeviceLevelInM1 = (id) => {
    if (id === 'activeProfileId' || id === TWEAKS_DEVICE_ID) return true
    const m = typeof id === 'string' ? ownIdRe.exec(id) : null
    if (!m) return false
    const field = /^tweaks#(.+)$/.exec(m[1])
    if (field) return !TWEAK_ACCOUNT_FIELDS.includes(field[1])
    return !m[1].includes('#') && M1_DEVICE_LEVEL.some(re => re.test(m[1]))
  }

  // Ids of items a running app can take in without reloading: a profile's tweaks (sidebar, layout, widgets), the Work screens
  // switched off, and which Settings sections are collapsed. The screens that show them read them again when told
  // (see the shell and work-screens). Everything else (documents, tokens, the profiles list, ...) is read when the app
  // starts, so a change to one of those still reloads.
  const liveSafe = new RegExp(`^(?:${namespace}:p\\.[^.#]+\\.(?:tweaks#|widgetPlacement$|work\\.screens\\.off$|(?:${namespace}\\.)?settings\\.collapsed$)|p\\.[^.#]+\\.(?:tweaks|widgets)#)`)
  const isLiveSafe = (id) => typeof id === 'string' && liveSafe.test(id)

  const tweaksKeyOf = (pid) => `${prefix}p.${pid}.tweaks`

  // Where one field of a profile's tweaks syncs: a shared field to its neutral id, homeWidgets to widget records and this
  // device's placement, anything else to its private id (nexusmd: account level but dashLayouts; helm: device level, as in M1).
  function routeField(c, field) {
    if (!c || c.kind !== 'fields' || !c.pid || typeof field !== 'string' || UNSAFE_KEYS.has(field)) return null
    if (field === 'homeWidgets') {
      return { widgets: true, base: `p.${c.pid}.widgets`, placementId: `${namespace}:p.${c.pid}.widgetPlacement` }
    }
    if (SHARED_TWEAK_FIELDS.includes(field)) return { id: `p.${c.pid}.tweaks#${field}`, level: 'account', shared: true }
    const id = `${c.id}#${field}`
    if (!v2) return { id, level: 'device' }
    return { id, level: DEVICE_TWEAK_FIELDS_V2.has(field) ? 'device' : 'account' }
  }

  // The local place of a neutral tweaks / widget id, or of this app's widget placement; null for any other id.
  const placementRe = new RegExp(`^${namespace}:p\\.([^.#]+)\\.widgetPlacement$`)
  function resolveShared(id) {
    if (typeof id !== 'string') return null
    let m = /^p\.([^.#]+)\.tweaks#(.+)$/.exec(id)
    if (m) {
      return SHARED_TWEAK_FIELDS.includes(m[2])
        ? { kind: 'field', key: tweaksKeyOf(m[1]), field: m[2], level: 'account', auto: false, shared: true }
        : null
    }
    m = /^p\.([^.#]+)\.widgets#(.+)$/.exec(id)
    if (m) return { kind: 'widget', key: tweaksKeyOf(m[1]), widgetId: m[2], level: 'account', auto: false, shared: true }
    m = placementRe.exec(id)
    if (m) return { kind: 'placement', key: tweaksKeyOf(m[1]), level: 'device', auto: false }
    return null
  }

  return {
    namespace,
    secPrefix,
    // Which ids this registry resolves. A device whose last pull ran with another version (an older app) may have passed
    // over items it could not place, so its next pull reads the whole feed again (account-sync.js pullItems).
    // 3: lists, planner weeks and notes, and tasks moved to neutral ids shared with the other platform.
    // 4: calendar events and the time log joined them.
    syncVersion: 4,
    routeField,
    resolveShared,
    classify,
    toStorageKey,
    splitTweaks,
    mergeTweaks,
    mergers: { profiles: v2 ? mergeProfilesV2 : mergeProfiles },
    secretId,
    isSecretId,
    secretName,
    isPlainTokenKey,
    profileOf,
    wasDeviceLevelInM1,
    isLiveSafe,
  }
}
