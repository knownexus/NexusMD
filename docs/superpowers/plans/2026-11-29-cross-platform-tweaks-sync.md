# Cross-platform Tweaks and Widget Sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Shared appearance tweaks and home widgets sync between the Android and desktop apps per profile, widget placement stays per device, and the sync screens show readable labels instead of canonical ids.

**Architecture:** The key registry routes each field of a profile's tweaks key to an id: shared fields to neutral `p.<pid>.tweaks#<field>`, `homeWidgets` to one record per widget (`p.<pid>.widgets#<id>`) plus a device-level placement item, everything else to its private id. The sync state (`account-sync-state.js`) reads and writes these new item kinds through a small pure module (`widget-sync.js`). The engine queues conflicts for shared ids on Android too. A new core module names any canonical id for the UI.

**Tech Stack:** JavaScript (ES modules), React (packages/ui), Vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-cross-platform-tweaks-sync-design.md`

## Global Constraints

- Shared fields: `theme`, `lightTheme`, `dimTheme`, `darkTheme`, `density`, `typeLabels`, `quickLinks`, `showMarkdown` (`TWEAK_ACCOUNT_FIELDS` minus `homeWidgets`).
- Ids: `p.<pid>.tweaks#<field>` (account), `p.<pid>.widgets#<widgetId>` (account), `<ns>:p.<pid>.widgetPlacement` (device), `nexusmd:p.<pid>.tweaks#dashLayouts` (device).
- A widget record is `{ id, type, config }` with `config.width` removed. Placement is `{ order: [widgetId], widths: { [widgetId]: 'half' | 'full' } }`.
- No change to how either app stores tweaks locally. No server change, no sync-format bump.
- Old ids (`tweaks.account`, `tweaks.device`, `nexusmd:p.<pid>.tweaks#<shared field>`) are no longer resolved by updated apps.
- Comments and labels follow the repo's plain style (see existing files): no marketing words, sentence case.

## Review Focus

1. A widget without an `id`, or a second widget with the same id, in `homeWidgets` → kept locally, never synced, never dropped by a write (Task 1, Task 3 tests).
2. A tweaks key that does not parse as an object → nothing in it (fields, widgets, placement) is pushed or written, and it is reported once (Task 3 test).
3. A remote widget value whose `id` does not match its item id, or without a `type` → refused by `validValue`, local list untouched (Task 3 test).
4. Placement naming a widget that was deleted, or missing a widget that arrived later → the deleted id is ignored, the new widget stays after the placed ones (Task 1 test).
5. A desktop old-style id `nexusmd:p.P1.tweaks#theme` or Android `tweaks.account` arriving from an old version → ignored, nothing written (Task 4 test).

---

### Task 1: Pure widget split / merge helpers

**Files:**
- Create: `packages/core/src/modules/account/widget-sync.js`
- Test: `packages/core/tests/account-widget-sync.test.js`

**Interfaces:**
- Produces:
  - `widgetIdOf(w: any): string | null`
  - `widgetContent(w: object): object` — copy with `config.width` removed (`config` always an object)
  - `splitWidgets(list: any): { records: Map<string, object>, placement: { order: string[], widths: Record<string, 'half'|'full'> } }`
  - `applyWidget(list: any, widgetId: string, widget: object | null): object[]` — new array; `null` deletes
  - `applyPlacement(list: any, placement: any): object[]` — new array

- [ ] **Step 1: Write the failing tests**

```js
// packages/core/tests/account-widget-sync.test.js
import { describe, it, expect } from 'vitest'
import { widgetIdOf, widgetContent, splitWidgets, applyWidget, applyPlacement } from '../src/modules/account/widget-sync.js'

const w = (id, type = 'pr', config = {}) => ({ id, type, config })

describe('widget sync helpers', () => {
  it('reads ids as strings and refuses widgets without one', () => {
    expect(widgetIdOf(w('a'))).toBe('a')
    expect(widgetIdOf({ id: 7, type: 'pr' })).toBe('7')
    expect(widgetIdOf({ id: '', type: 'pr' })).toBe(null)
    expect(widgetIdOf({ type: 'pr' })).toBe(null)
    expect(widgetIdOf(null)).toBe(null)
  })

  it('takes the width out of a widget, nothing else', () => {
    expect(widgetContent(w('a', 'pr', { filter: 'all', width: 'half' }))).toEqual(w('a', 'pr', { filter: 'all' }))
    expect(widgetContent({ id: 'a', type: 'notes' })).toEqual({ id: 'a', type: 'notes', config: {} })
  })

  it('splits a list into records and this device\'s placement', () => {
    const { records, placement } = splitWidgets([w('a', 'pr', { width: 'half' }), w('b', 'notes'), { type: 'x' }, w('a', 'tests')])
    expect([...records.keys()]).toEqual(['a', 'b'])
    expect(records.get('a')).toEqual(w('a', 'pr'))
    expect(placement).toEqual({ order: ['a', 'b'], widths: { a: 'half' } })
  })

  it('splits anything that is not a list into nothing', () => {
    expect(splitWidgets(undefined)).toEqual({ records: new Map(), placement: { order: [], widths: {} } })
  })

  it('updates a widget in place and keeps this device\'s width', () => {
    const list = [w('a', 'pr', { filter: 'all', width: 'half' }), w('b')]
    expect(applyWidget(list, 'a', w('a', 'pr', { filter: 'drafts' }))).toEqual([w('a', 'pr', { filter: 'drafts', width: 'half' }), w('b')])
  })

  it('appends a widget it does not have, at its default width', () => {
    expect(applyWidget([w('a')], 'c', w('c', 'notes', { width: 'full' }))).toEqual([w('a'), w('c', 'notes')])
  })

  it('removes a deleted widget and leaves widgets without ids alone', () => {
    const odd = { type: 'x' }
    expect(applyWidget([w('a'), odd, w('b')], 'a', null)).toEqual([odd, w('b')])
    expect(applyWidget([w('b')], 'zz', null)).toEqual([w('b')])
  })

  it('restores order and widths, keeping unplaced widgets after the placed ones', () => {
    const list = [w('a'), w('new'), w('b', 'pr', { width: 'half' })]
    const out = applyPlacement(list, { order: ['b', 'gone', 'a'], widths: { a: 'half' } })
    expect(out).toEqual([w('b'), w('a', 'pr', { width: 'half' }), w('new')])
  })

  it('treats a placement of the wrong shape as empty', () => {
    const list = [w('a'), w('b')]
    expect(applyPlacement(list, null)).toEqual(list)
  })
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd packages/core && npx vitest run tests/account-widget-sync.test.js`
Expected: FAIL — `Failed to load url ../src/modules/account/widget-sync.js`

- [ ] **Step 3: Write the implementation**

```js
// packages/core/src/modules/account/widget-sync.js — home widgets for account sync: the content of each widget
// (`{ id, type, config }`, shared per profile) apart from where it sits on this device (order and width).
// Pure functions over the `homeWidgets` list kept in tweaks; account-sync-state.js reads and writes through them.

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
const WIDTHS = new Set(['half', 'full'])

/** A widget's id as a string, or null when it has none that can be synced. */
export function widgetIdOf(w) {
  if (!isPlainObject(w)) return null
  if (typeof w.id === 'string') return w.id || null
  return Number.isFinite(w.id) ? String(w.id) : null
}

/** The widget without its width (where it sits, not what it is). */
export function widgetContent(w) {
  const config = isPlainObject(w.config) ? { ...w.config } : {}
  delete config.width
  return { ...w, config }
}

/** One record per widget with an id (the first of a duplicated id), and this device's placement of them. */
export function splitWidgets(list) {
  const records = new Map()
  const placement = { order: [], widths: {} }
  if (!Array.isArray(list)) return { records, placement }
  for (const w of list) {
    const id = widgetIdOf(w)
    if (!id || records.has(id)) continue
    records.set(id, widgetContent(w))
    placement.order.push(id)
    const width = w.config && w.config.width
    if (WIDTHS.has(width)) placement.widths[id] = width
  }
  return { records, placement }
}

/** The list with one widget set (in place, keeping this device's width), appended when new, or removed (`widget` null). */
export function applyWidget(list, widgetId, widget) {
  const out = Array.isArray(list) ? [...list] : []
  const i = out.findIndex((x) => widgetIdOf(x) === widgetId)
  if (widget == null) {
    if (i >= 0) out.splice(i, 1)
    return out
  }
  const content = widgetContent(widget)
  if (i < 0) {
    out.push(content)
    return out
  }
  const width = out[i] && out[i].config && out[i].config.width
  out[i] = WIDTHS.has(width) ? { ...content, config: { ...content.config, width } } : content
  return out
}

/** The list in this device's order and widths. Widgets the placement does not name keep their place after the named ones. */
export function applyPlacement(list, placement) {
  const items = Array.isArray(list) ? list : []
  const order = isPlainObject(placement) && Array.isArray(placement.order) ? placement.order.map(String) : []
  const widths = isPlainObject(placement) && isPlainObject(placement.widths) ? placement.widths : {}
  const rank = new Map(order.map((id, i) => [id, i]))
  const rankOf = (w) => { const id = widgetIdOf(w); return id != null && rank.has(id) ? rank.get(id) : Infinity }
  return items
    .map((w, i) => ({ w, i, r: rankOf(w) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map(({ w, r }) => {
      if (r === Infinity) return w
      const id = widgetIdOf(w)
      const config = isPlainObject(w.config) ? { ...w.config } : {}
      if (WIDTHS.has(widths[id])) config.width = widths[id]
      else delete config.width
      return { ...w, config }
    })
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd packages/core && npx vitest run tests/account-widget-sync.test.js`
Expected: PASS (9 tests)

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/modules/account/widget-sync.js packages/core/tests/account-widget-sync.test.js
git commit -m "feat(core): split home widgets into content and per-device placement"
```

---

### Task 2: Key registry routes tweaks fields

**Files:**
- Modify: `packages/core/src/modules/account/key-registry.js` (constants near `TWEAK_ACCOUNT_FIELDS` ~line 96; `classifyV2` line 210; helm `classify` tweaks branch lines 230-237; `toStorageKey` lines 262-265; `isLiveSafe` lines 414-419; returned object lines 421-436)
- Test: `packages/core/tests/account-key-registry.test.js`

**Interfaces:**
- Consumes: nothing from Task 1.
- Produces (on the registry object):
  - `routeField(c, field)` → `{ id, level, shared? }` | `{ widgets: true, base: 'p.<pid>.widgets', placementId: '<ns>:p.<pid>.widgetPlacement' }` | `null`. `c` is a `classify` result with `kind: 'fields'` and `pid`.
  - `resolveShared(id)` → `{ kind: 'field', key, field, level: 'account', auto: false, shared: true }` | `{ kind: 'widget', key, widgetId, level: 'account', auto: false, shared: true }` | `{ kind: 'placement', key, level: 'device', auto: false }` | `null`
  - `classify('<ns>.p.<pid>.tweaks')` → `{ id: '<ns>:p.<pid>.tweaks', kind: 'fields', pid, level, auto }` on both namespaces (helm level `'device'`). `classify('helm.tweaks')` → `null`.
- Exported constant: `SHARED_TWEAK_FIELDS` (frozen array).

- [ ] **Step 1: Find the tests that assert the retired Android split**

Run: `cd packages/core && grep -n "tweaks.account\|tweaks.device\|splitTweaks\|mergeTweaks\|'helm.tweaks'\|helm\.p\.[a-z0-9]*\.tweaks" tests/account-key-registry.test.js`
Each hit asserts helm tweaks behaviour that this task replaces. Rewrite each one to the new rule in the same `it` (same intent, new ids): a helm tweaks key with a profile is a field map `helm:p.<pid>.tweaks` at device level; `helm.tweaks` without a profile is not synced; `toStorageKey('tweaks.account')` and `toStorageKey('tweaks.device')` return `null`. Delete assertions whose only subject is `splitTweaks` / `mergeTweaks` / `getActiveProfileId` choosing the tweaks key (the functions stay exported but are no longer used by sync; keep one test that they still split and merge, so the export keeps its behaviour).

- [ ] **Step 2: Write the failing tests for routing**

Append to `packages/core/tests/account-key-registry.test.js`:

```js
describe('tweaks field routing (cross-platform)', () => {
  const desk = createKeyRegistry({ namespace: 'nexusmd' })
  const phone = createKeyRegistry({ namespace: 'helm', getActiveProfileId: () => 'P1' })
  const dc = desk.classify('nexusmd.p.P1.tweaks')
  const pc = phone.classify('helm.p.P1.tweaks')

  it('classifies every profile\'s tweaks key as a field map on both apps', () => {
    expect(dc).toMatchObject({ id: 'nexusmd:p.P1.tweaks', kind: 'fields', pid: 'P1', level: 'account' })
    expect(pc).toMatchObject({ id: 'helm:p.P1.tweaks', kind: 'fields', pid: 'P1', level: 'device' })
    expect(phone.classify('helm.p.P2.tweaks')).toMatchObject({ id: 'helm:p.P2.tweaks', pid: 'P2' })
    expect(phone.classify('helm.tweaks')).toBe(null)
  })

  it('routes shared fields to the same neutral id on both apps', () => {
    for (const f of SHARED_TWEAK_FIELDS) {
      expect(desk.routeField(dc, f)).toEqual({ id: `p.P1.tweaks#${f}`, level: 'account', shared: true })
      expect(phone.routeField(pc, f)).toEqual({ id: `p.P1.tweaks#${f}`, level: 'account', shared: true })
    }
    expect(SHARED_TWEAK_FIELDS).toEqual(['theme', 'lightTheme', 'dimTheme', 'darkTheme', 'density', 'typeLabels', 'quickLinks', 'showMarkdown'])
  })

  it('routes homeWidgets to widget records and this device\'s placement', () => {
    expect(desk.routeField(dc, 'homeWidgets')).toEqual({ widgets: true, base: 'p.P1.widgets', placementId: 'nexusmd:p.P1.widgetPlacement' })
    expect(phone.routeField(pc, 'homeWidgets')).toEqual({ widgets: true, base: 'p.P1.widgets', placementId: 'helm:p.P1.widgetPlacement' })
  })

  it('keeps every other field private: desktop dashLayouts per device, Android fields per device', () => {
    expect(desk.routeField(dc, 'dashLayouts')).toEqual({ id: 'nexusmd:p.P1.tweaks#dashLayouts', level: 'device' })
    expect(desk.routeField(dc, 'navOrder')).toEqual({ id: 'nexusmd:p.P1.tweaks#navOrder', level: 'account' })
    expect(phone.routeField(pc, 'widgetOrder')).toEqual({ id: 'helm:p.P1.tweaks#widgetOrder', level: 'device' })
    expect(desk.routeField(dc, '__proto__')).toBe(null)
    expect(desk.routeField(desk.classify('nexusmd.p.P1.md_documents'), 'theme')).toBe(null)
  })

  it('resolves the shared ids to this app\'s tweaks key for that profile', () => {
    expect(desk.resolveShared('p.P1.tweaks#theme')).toEqual({ kind: 'field', key: 'nexusmd.p.P1.tweaks', field: 'theme', level: 'account', auto: false, shared: true })
    expect(phone.resolveShared('p.P2.tweaks#quickLinks')).toMatchObject({ kind: 'field', key: 'helm.p.P2.tweaks', field: 'quickLinks' })
    expect(phone.resolveShared('p.P1.widgets#w1')).toEqual({ kind: 'widget', key: 'helm.p.P1.tweaks', widgetId: 'w1', level: 'account', auto: false, shared: true })
    expect(desk.resolveShared('nexusmd:p.P1.widgetPlacement')).toEqual({ kind: 'placement', key: 'nexusmd.p.P1.tweaks', level: 'device', auto: false })
  })

  it('resolves nothing else: other fields, the other app\'s placement, junk', () => {
    expect(desk.resolveShared('p.P1.tweaks#navOrder')).toBe(null)
    expect(desk.resolveShared('helm:p.P1.widgetPlacement')).toBe(null)
    expect(desk.resolveShared('p.P1.ado.org')).toBe(null)
    expect(desk.resolveShared(42)).toBe(null)
  })

  it('no longer maps the retired Android tweaks halves', () => {
    expect(phone.toStorageKey('tweaks.account')).toBe(null)
    expect(phone.toStorageKey('tweaks.device')).toBe(null)
  })

  it('names the profile of the new ids and lets open screens take them in', () => {
    expect(desk.profileOf('p.P1.widgets#w1')).toBe('P1')
    expect(desk.profileOf('nexusmd:p.P1.widgetPlacement')).toBe('P1')
    for (const id of ['p.P1.tweaks#theme', 'p.P1.widgets#w1', 'nexusmd:p.P1.widgetPlacement']) expect(desk.isLiveSafe(id)).toBe(true)
    expect(phone.isLiveSafe('helm:p.P1.widgetPlacement')).toBe(true)
    expect(desk.isLiveSafe('p.P1.ado.org')).toBe(false)
  })
})
```

Add `SHARED_TWEAK_FIELDS` to the file's import from `../src/modules/account/key-registry.js`.

- [ ] **Step 3: Run the tests to verify they fail**

Run: `cd packages/core && npx vitest run tests/account-key-registry.test.js`
Expected: FAIL — `SHARED_TWEAK_FIELDS` is undefined / `desk.routeField is not a function`

- [ ] **Step 4: Implement the routing**

In `key-registry.js`, after `TWEAK_ACCOUNT_FIELDS`:

```js
// The tweaks fields both apps share, per profile, under neutral ids (`p.<pid>.tweaks#<field>`). homeWidgets is shared too,
// but as one record per widget with its placement kept per device (see routeField and widget-sync.js).
export const SHARED_TWEAK_FIELDS = Object.freeze(TWEAK_ACCOUNT_FIELDS.filter(f => f !== 'homeWidgets'))

// nexusmd tweaks fields kept per device: where the Dashboard's widgets sit on this machine's screens.
const DEVICE_TWEAK_FIELDS_V2 = new Set(['dashLayouts'])
```

In `classifyV2`, replace the tweaks line:

```js
    if (name === 'tweaks') return { id, level: 'account', kind: 'fields', auto, pid }
```

In `classify` (helm), replace the whole `if (name === 'tweaks') { ... }` block:

```js
    // Each profile's tweaks are a field map, as on desktop; the shared fields and widgets cross platforms (routeField).
    // Tweaks outside a profile are not synced.
    if (name === 'tweaks') return pid ? { id: `${namespace}:${rest}`, level: 'device', kind: 'fields', auto: false, pid } : null
```

In `toStorageKey`, delete the `else if (id === TWEAKS_ACCOUNT_ID || id === TWEAKS_DEVICE_ID) { ... }` branch (the `classify(key)?.id === id` check at the end then refuses those ids).

Before `return {` add:

```js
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
```

Replace the `liveSafe` line:

```js
  const liveSafe = new RegExp(`^(?:${namespace}:p\\.[^.#]+\\.(?:tweaks#|widgetPlacement$|work\\.screens\\.off$|(?:${namespace}\\.)?settings\\.collapsed$)|p\\.[^.#]+\\.(?:tweaks|widgets)#)`)
```

Add `routeField` and `resolveShared` to the returned object. Remove the now-unused `tweaksKey` function and `activeProfile` helper only if nothing else uses them (`grep -n "tweaksKey\|activeProfile" key-registry.js`); keep `getActiveProfileId` as an accepted option so callers do not change.

- [ ] **Step 5: Run the registry tests to verify they pass**

Run: `cd packages/core && npx vitest run tests/account-key-registry.test.js`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add packages/core/src/modules/account/key-registry.js packages/core/tests/account-key-registry.test.js
git commit -m "feat(core): route each tweaks field to a shared or private sync id"
```

---

### Task 3: Sync state reads and writes the new items

**Files:**
- Modify: `packages/core/src/modules/account/account-sync-state.js` (`resolveTarget` lines 130-158; `readSnapshot` lines 172-259; `writeLocal` lines 326-360; `validValue` lines 507-518)
- Test: `packages/core/tests/account-sync-state.test.js`

**Interfaces:**
- Consumes: Task 1 `splitWidgets`, `applyWidget`, `applyPlacement`, `widgetIdOf`; Task 2 `registry.routeField`, `registry.resolveShared`.
- Produces:
  - `resolveTarget(registry, id)` returns the Task 2 shared targets, and for a private field `{ kind: 'field', key, field, level, auto }` with `level` from `routeField` (null when `routeField` gives another id, e.g. an old shared-field id).
  - Snapshot entries: `kind: 'field' | 'widget' | 'placement'`, `shared: true` on shared ones.
  - `writeLocal` handles `kind: 'widget'` and `kind: 'placement'`.

- [ ] **Step 1: Write the failing tests**

Append to `packages/core/tests/account-sync-state.test.js` (it already imports `readSnapshot`, `resolveTarget`, `writeLocal`, `validValue` or add them from `../src/modules/account/account-sync-state.js`, plus `createKeyRegistry` and `fakeStorage` from `./helpers/account-fakes.js`):

```js
describe('cross-platform tweaks items', () => {
  const desk = createKeyRegistry({ namespace: 'nexusmd' })
  const noSecrets = { get: async () => null }
  const tweaks = (o) => JSON.stringify(o)
  const snapOf = async (registry, init) => {
    const storage = fakeStorage(init)
    return { storage, ...(await readSnapshot({ registry, storage, secure: noSecrets, metaKey: 'nexusmd.account.meta' }, null)) }
  }

  it('snapshots shared fields, widget records, placement and private fields under their ids', async () => {
    const { snap } = await snapOf(desk, { 'nexusmd.p.P1.tweaks': tweaks({
      theme: 'dark', navOrder: ['a'], dashLayouts: {},
      homeWidgets: [{ id: 'w1', type: 'pr', config: { width: 'half' } }, { id: 'w2', type: 'notes', config: {} }],
    }) })
    expect(snap.get('p.P1.tweaks#theme')).toMatchObject({ level: 'account', kind: 'field', value: '"dark"' })
    expect(snap.get('nexusmd:p.P1.tweaks#navOrder')).toMatchObject({ level: 'account', kind: 'field' })
    expect(snap.get('nexusmd:p.P1.tweaks#dashLayouts')).toMatchObject({ level: 'device', kind: 'field' })
    expect(JSON.parse(snap.get('p.P1.widgets#w1').value)).toEqual({ id: 'w1', type: 'pr', config: {} })
    expect(snap.get('p.P1.widgets#w1')).toMatchObject({ level: 'account', kind: 'widget' })
    expect(JSON.parse(snap.get('nexusmd:p.P1.widgetPlacement').value)).toEqual({ order: ['w1', 'w2'], widths: { w1: 'half' } })
    expect(snap.get('nexusmd:p.P1.widgetPlacement')).toMatchObject({ level: 'device', kind: 'placement' })
    expect(snap.has('nexusmd:p.P1.tweaks#theme')).toBe(false)
    expect(snap.has('nexusmd:p.P1.tweaks#homeWidgets')).toBe(false)
  })

  it('holds a tweaks key that does not parse: nothing in it is read, it is reported once', async () => {
    const { snap, isUnreadable, unreadableIds } = await snapOf(desk, { 'nexusmd.p.P1.tweaks': '{oops' })
    expect([...snap.keys()].filter((id) => id.includes('P1'))).toEqual([])
    for (const id of ['p.P1.tweaks#theme', 'p.P1.widgets#w9', 'nexusmd:p.P1.widgetPlacement', 'nexusmd:p.P1.tweaks#navOrder']) expect(isUnreadable(id)).toBe(true)
    expect(unreadableIds()).toEqual(['nexusmd:p.P1.tweaks'])
  })

  it('resolves the new ids, and refuses an old desktop shared-field id', () => {
    expect(resolveTarget(desk, 'p.P1.widgets#w1')).toMatchObject({ kind: 'widget', key: 'nexusmd.p.P1.tweaks', widgetId: 'w1', shared: true })
    expect(resolveTarget(desk, 'nexusmd:p.P1.tweaks#dashLayouts')).toMatchObject({ kind: 'field', field: 'dashLayouts', level: 'device' })
    expect(resolveTarget(desk, 'nexusmd:p.P1.tweaks#theme')).toBe(null)
    expect(resolveTarget(desk, 'nexusmd:p.P1.tweaks#homeWidgets')).toBe(null)
  })

  it('writes a widget in place, appends a new one, removes a deleted one, keeps the other fields', async () => {
    const storage = fakeStorage({ 'nexusmd.p.P1.tweaks': tweaks({ theme: 'dark', homeWidgets: [{ id: 'w1', type: 'pr', config: { width: 'half', filter: 'all' } }] }) })
    const ctx = { registry: desk, storage, secure: noSecrets }
    const at = (id) => resolveTarget(desk, id)
    expect(await writeLocal(ctx, at('p.P1.widgets#w1'), JSON.stringify({ id: 'w1', type: 'pr', config: { filter: 'drafts' } }), false)).toBe(true)
    expect(await writeLocal(ctx, at('p.P1.widgets#w2'), JSON.stringify({ id: 'w2', type: 'notes', config: {} }), false)).toBe(true)
    let t = JSON.parse(storage.getItem('nexusmd.p.P1.tweaks'))
    expect(t.theme).toBe('dark')
    expect(t.homeWidgets).toEqual([{ id: 'w1', type: 'pr', config: { filter: 'drafts', width: 'half' } }, { id: 'w2', type: 'notes', config: {} }])
    expect(await writeLocal(ctx, at('p.P1.widgets#w1'), null, true)).toBe(true)
    t = JSON.parse(storage.getItem('nexusmd.p.P1.tweaks'))
    expect(t.homeWidgets.map((w) => w.id)).toEqual(['w2'])
    expect(await writeLocal(ctx, at('p.P1.widgets#w1'), null, true)).toBe(false)
  })

  it('writes this device\'s placement back over the list', async () => {
    const storage = fakeStorage({ 'nexusmd.p.P1.tweaks': tweaks({ homeWidgets: [{ id: 'a', type: 'pr', config: {} }, { id: 'b', type: 'pr', config: {} }] }) })
    const ctx = { registry: desk, storage, secure: noSecrets }
    expect(await writeLocal(ctx, resolveTarget(desk, 'nexusmd:p.P1.widgetPlacement'), JSON.stringify({ order: ['b', 'a'], widths: { a: 'half' } }), false)).toBe(true)
    expect(JSON.parse(storage.getItem('nexusmd.p.P1.tweaks')).homeWidgets).toEqual([{ id: 'b', type: 'pr', config: {} }, { id: 'a', type: 'pr', config: { width: 'half' } }])
  })

  it('never writes into a tweaks key that does not parse', async () => {
    const storage = fakeStorage({ 'nexusmd.p.P1.tweaks': '{oops' })
    const ctx = { registry: desk, storage, secure: noSecrets }
    expect(await writeLocal(ctx, resolveTarget(desk, 'p.P1.widgets#w1'), JSON.stringify({ id: 'w1', type: 'pr', config: {} }), false)).toBe(false)
    expect(storage.getItem('nexusmd.p.P1.tweaks')).toBe('{oops')
  })

  it('accepts only widget values that carry their own id and a type, and placement of the right shape', () => {
    const t = resolveTarget(desk, 'p.P1.widgets#w1')
    expect(validValue(t, JSON.stringify({ id: 'w1', type: 'pr', config: {} }))).toBe(true)
    expect(validValue(t, JSON.stringify({ id: 'w2', type: 'pr', config: {} }))).toBe(false)
    expect(validValue(t, JSON.stringify({ id: 'w1' }))).toBe(false)
    const p = resolveTarget(desk, 'nexusmd:p.P1.widgetPlacement')
    expect(validValue(p, JSON.stringify({ order: ['a'], widths: {} }))).toBe(true)
    expect(validValue(p, JSON.stringify({ order: 'a' }))).toBe(false)
  })
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd packages/core && npx vitest run tests/account-sync-state.test.js`
Expected: FAIL in the new `describe` (e.g. `snap.get('p.P1.tweaks#theme')` undefined)

- [ ] **Step 3: Implement**

At the top of `account-sync-state.js` add:

```js
import { splitWidgets, applyWidget, applyPlacement, widgetIdOf } from './widget-sync.js'
```

In `resolveTarget`, right after the secret branch:

```js
  const shared = registry.resolveShared ? registry.resolveShared(id) : null
  if (shared) return shared
```

and replace the field-map branch inside `if (parts) { ... }`:

```js
    if (bc && bc.kind === 'fields') {
      if (UNSAFE_FIELDS.has(parts.sub)) return null
      const route = registry.routeField ? registry.routeField(bc, parts.sub) : { id, level: bc.level }
      if (!route || route.id !== id) return null // shared fields and widgets have their own ids
      return { kind: 'field', key: baseKey, field: parts.sub, level: route.level, auto: !!bc.auto || isAutoField(parts.sub) }
    }
```

In `readSnapshot`:
- Replace `const containers = new Map() // base id -> { key, raw }` and `const unreadableBases = new Set()` with:

```js
  // Collection / field-map containers by storage key: their raw value (the write-race baseline of every record, field,
  // widget or placement in it), and the ones that do not parse (by key, and by container id for the report).
  const containers = new Map() // storage key -> raw
  const unreadableKeys = new Set()
  const unreadableBases = new Set()
```

- In the `if (c.kind === 'collection' || c.kind === 'fields')` branch: `containers.set(key, raw)` instead of `containers.set(c.id, { key, raw })`; on a wrong shape do `unreadableKeys.add(key); unreadableBases.add(c.id); continue` (both places). Replace the field loop body:

```js
        for (const field of Object.keys(parsed)) {
          if (UNSAFE_FIELDS.has(field)) continue
          const route = registry.routeField ? registry.routeField(c, field) : { id: `${c.id}#${field}`, level: c.level }
          if (!route) continue
          if (route.widgets) {
            const { records, placement } = splitWidgets(parsed[field])
            for (const [wid, rec] of records) {
              const value = stableJson(rec)
              snap.set(`${route.base}#${wid}`, { level: 'account', value, raw, storageKey: key, secret: false, kind: 'widget', widgetId: wid, auto: false, shared: true, hash: hashOf(value) })
            }
            const pv = stableJson(placement)
            snap.set(route.placementId, { level: 'device', value: pv, raw, storageKey: key, secret: false, kind: 'placement', auto: false, hash: hashOf(pv) })
            continue
          }
          const value = stableJson(parsed[field])
          snap.set(route.id, {
            level: route.level, value, raw, storageKey: key, secret: false, kind: 'field', field,
            auto: auto || isAutoField(field), hash: hashOf(value), ...(route.shared ? { shared: true } : {}),
          })
        }
```

- Replace `baseOf`, `isUnreadable`, `rawOf` and `noteWritten`:

```js
  const CONTAINED = new Set(['record', 'field', 'widget', 'placement'])
  const containerKeyOf = (id) => {
    const t = resolveTarget(registry, id)
    return t && CONTAINED.has(t.kind) ? t.key : null
  }
  const isUnreadable = (id) => unreadable.has(id) || unreadableKeys.has(containerKeyOf(id))
  const isUnavailable = (id) => isUnreadable(id)
    || (!snap.has(id) && resolveTarget(registry, id)?.kind === 'tweaks')
  const rawOf = (id) => {
    const key = containerKeyOf(id)
    if (key) return containers.has(key) ? containers.get(key) : null // the race check looks at the whole container
    return snap.has(id) ? snap.get(id).raw : unreadable.has(id) ? unreadable.get(id) : null
  }
  /**
   * After this device wrote into a container, its new raw value is the baseline, so the next item of the same key in
   * this round is not mistaken for a race.
   */
  const noteWritten = (target) => {
    if (!target || !CONTAINED.has(target.kind)) return
    containers.set(target.key, storage.getItem(target.key))
  }
```

(`unreadableIds` keeps using `unreadableBases`.)

In `writeLocal`, after the `field` line:

```js
  if (target.kind === 'widget') return writeWidget(storage, target, before, value, deleted)
  if (target.kind === 'placement') return writePlacement(storage, target, before, value, deleted)
```

and add below `writeField`:

```js
/** The tweaks object of a container, {} when absent; null when it does not parse (never written then). */
function tweaksOf(before) {
  if (before == null) return {}
  const obj = parseJson(before)
  return isPlainObject(obj) ? obj : null
}

/** One widget of `homeWidgets`: set in place (keeping this device's width), appended when new, or removed. */
function writeWidget(storage, target, before, value, deleted) {
  const obj = tweaksOf(before)
  if (!obj) return false
  const list = Array.isArray(obj.homeWidgets) ? obj.homeWidgets : []
  const widget = deleted ? null : parseJson(value)
  if (!deleted && (!isPlainObject(widget) || widgetIdOf(widget) !== target.widgetId)) return false
  const next = applyWidget(list, target.widgetId, widget)
  if (stableJson(next) === stableJson(list)) return false
  obj.homeWidgets = next
  storage.setItem(target.key, JSON.stringify(obj))
  return true
}

/** This device's placement (order and widths) laid back over `homeWidgets`. Placement is never deleted. */
function writePlacement(storage, target, before, value, deleted) {
  if (deleted) return false
  const obj = tweaksOf(before)
  if (!obj) return false
  const list = Array.isArray(obj.homeWidgets) ? obj.homeWidgets : []
  const next = applyPlacement(list, parseJson(value))
  if (stableJson(next) === stableJson(list)) return false
  obj.homeWidgets = next
  storage.setItem(target.key, JSON.stringify(obj))
  return true
}
```

In `validValue`, before `if (target.kind === 'field')`:

```js
  if (target.kind === 'widget') {
    const w = parseJson(value)
    return isPlainObject(w) && widgetIdOf(w) === target.widgetId && typeof w.type === 'string' && !!w.type
  }
  if (target.kind === 'placement') {
    const p = parseJson(value)
    return isPlainObject(p) && Array.isArray(p.order) && (p.widths === undefined || isPlainObject(p.widths))
  }
```

- [ ] **Step 4: Run the state tests**

Run: `cd packages/core && npx vitest run tests/account-sync-state.test.js`
Expected: the new tests PASS. Any older test in this file that asserts `tweaks.account` / `tweaks.device` for helm fails: rewrite it to the new ids (same intent: helm tweaks under a profile now give `p.<pid>.tweaks#<shared field>` at account level and `helm:p.<pid>.tweaks#<field>` at device level). Re-run until the file passes.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/modules/account/account-sync-state.js packages/core/tests/account-sync-state.test.js
git commit -m "feat(core): sync widgets as records and placement per device"
```

---

### Task 4: Engine: Android queues conflicts on shared ids; two-device simulations

**Files:**
- Modify: `packages/core/src/modules/account/account-sync.js` (`ownerEdited` line 146; `resolveInner` line 356)
- Modify: `packages/core/tests/account-sync.test.js` (helm split tests around lines 25-60 and 139-160)
- Create: `packages/core/tests/account-sync-cross-platform.test.js`

**Interfaces:**
- Consumes: Task 3 targets with `shared: true`; `device()` and `fakeServer()` from `tests/helpers/account-fakes.js`; `generateContainerKey` from `../src/modules/account/crypto.js`.
- Produces: `sync.conflicts()` lists shared-id conflicts on Android as on desktop (`kind: 'field' | 'widget'`).

- [ ] **Step 1: Write the failing two-device tests**

```js
// packages/core/tests/account-sync-cross-platform.test.js
// Android (helm) and desktop (nexusmd) on one account and one profile: the shared tweaks and widgets meet, placement
// stays on its device, and a differing setting is asked about rather than overwritten.
import { describe, it, expect } from 'vitest'
import { generateContainerKey } from '../src/modules/account/crypto.js'
import { fakeServer, device } from './helpers/account-fakes.js'

const PROFILES = JSON.stringify([{ id: 'P1', name: 'Work' }])
const w = (id, type = 'pr', config = {}) => ({ id, type, config })
const tw = (d, ns) => JSON.parse(d.storage.getItem(`${ns}.p.P1.tweaks`) || '{}')

async function pair(phoneTweaks, deskTweaks) {
  const srv = fakeServer()
  const ck = await generateContainerKey()
  const phone = device({ srv, ck, ns: 'helm', deviceId: 'phone', getActiveProfileId: () => 'P1', init: {
    'helm.profiles': PROFILES, 'helm.activeProfileId': 'P1', 'helm.p.P1.tweaks': JSON.stringify(phoneTweaks),
  } })
  const desk = device({ srv, ck, ns: 'nexusmd', deviceId: 'desk', init: {
    'nexusmd.profiles': PROFILES, 'nexusmd.activeProfileId': 'P1', 'nexusmd.p.P1.tweaks': JSON.stringify(deskTweaks),
  } })
  return { srv, ck, phone, desk }
}

describe('cross-platform tweaks sync', () => {
  it('keeps the widgets of both apps, each in its own order and widths', async () => {
    const { phone, desk } = await pair(
      { homeWidgets: [w('p1', 'notes'), w('p2', 'pr', { width: 'half' })] },
      { homeWidgets: [w('d1', 'builds', { width: 'full' })], dashLayouts: { '1920x1080': { cols: 3 } } },
    )
    await phone.sync.syncNow()
    await desk.sync.syncNow()
    await phone.sync.syncNow()
    expect(tw(desk, 'nexusmd').homeWidgets).toEqual([w('d1', 'builds', { width: 'full' }), w('p1', 'notes'), w('p2', 'pr')])
    expect(tw(phone, 'helm').homeWidgets).toEqual([w('p1', 'notes'), w('p2', 'pr', { width: 'half' }), w('d1', 'builds')])
    expect(tw(phone, 'helm').dashLayouts).toBeUndefined()
  })

  it('moving a widget on one device leaves the other device\'s order alone', async () => {
    const { phone, desk } = await pair({ homeWidgets: [w('a'), w('b')] }, {})
    await phone.sync.syncNow()
    await desk.sync.syncNow()
    phone.storage.setItem('helm.p.P1.tweaks', JSON.stringify({ homeWidgets: [w('b'), w('a')] }))
    await phone.sync.syncNow()
    await desk.sync.syncNow()
    expect(tw(desk, 'nexusmd').homeWidgets.map((x) => x.id)).toEqual(['a', 'b'])
  })

  it('a widget deleted on one device disappears on the other', async () => {
    const { phone, desk } = await pair({ homeWidgets: [w('a'), w('b')] }, {})
    await phone.sync.syncNow()
    await desk.sync.syncNow()
    desk.storage.setItem('nexusmd.p.P1.tweaks', JSON.stringify({ homeWidgets: [w('b')] }))
    await desk.sync.syncNow()
    await phone.sync.syncNow()
    expect(tw(phone, 'helm').homeWidgets.map((x) => x.id)).toEqual(['b'])
  })

  it('a theme set on one app reaches the other', async () => {
    const { phone, desk } = await pair({ theme: 'dark', quickLinks: [{ label: 'X', url: 'https://x', color: 'red' }] }, {})
    await phone.sync.syncNow()
    await desk.sync.syncNow()
    expect(tw(desk, 'nexusmd')).toMatchObject({ theme: 'dark', quickLinks: [{ label: 'X', url: 'https://x', color: 'red' }] })
  })

  it('a different theme on both sides is asked about, on Android too', async () => {
    const { phone, desk } = await pair({ theme: 'dark' }, { theme: 'light' })
    await desk.sync.syncNow()
    await phone.sync.syncNow()
    expect(tw(phone, 'helm').theme).toBe('dark')
    const cs = phone.sync.conflicts()
    expect(cs.map((c) => c.id)).toEqual(['p.P1.tweaks#theme'])
    await phone.sync.resolve('p.P1.tweaks#theme', { take: 'remote' })
    expect(tw(phone, 'helm').theme).toBe('light')
  })

  it('ignores the old ids an older version still writes', async () => {
    const { srv, ck, desk } = await pair({}, { theme: 'light' })
    await seed(srv, ck, 'tweaks.account', { theme: 'dim' })          // Android before this change
    await seed(srv, ck, 'nexusmd:p.P1.tweaks#theme', '"dim"')        // desktop before this change
    await desk.sync.syncNow()
    expect(tw(desk, 'nexusmd').theme).toBe('light')
    expect(desk.sync.conflicts()).toEqual([])
  })
})
```

Add the seeding helper and its imports at the top of the file (the fake server stores items by opaque id, encrypted as the engine does):

```js
import { generateContainerKey, encryptJson, opaqueId } from '../src/modules/account/crypto.js'

async function seed(srv, ck, id, value) {
  const wid = await opaqueId(id, ck)
  await srv.client.putItems([{ id: wid, ifMatch: 0, ciphertext: await encryptJson({ id, value, updatedAt: 1 }, ck, `nexusmd-item|${wid}`) }])
}
```

(replacing the plain `generateContainerKey` import).

- [ ] **Step 2: Run them to verify they fail**

Run: `cd packages/core && npx vitest run tests/account-sync-cross-platform.test.js`
Expected: FAIL — `a different theme on both sides is asked about` (phone takes desktop's theme: no conflict queued on helm). Others may already pass after Tasks 2-3.

- [ ] **Step 3: Implement**

In `account-sync.js` line 146:

```js
  // Account-level values the person edits go to the conflict queue on desktop, and on Android for the ids both apps
  // share (target.shared), so a setting changed on two platforms is asked about rather than overwritten.
  const ownerEdited = (target) => (queues || !!target.shared) && target.level === 'account' && !target.auto && target.kind !== 'tweaks'
```

In `resolveInner`, change `if (target.kind === 'record' || target.kind === 'field')` to:

```js
      if (target.kind === 'record' || target.kind === 'field' || target.kind === 'widget' || target.kind === 'placement') {
```

`sync.conflicts()` (line ~855) lists every queued conflict with no namespace filter, so nothing else changes for Android to show them; its settings screen already renders `SyncConflictsCard`.

- [ ] **Step 4: Rewrite the old helm split tests in `account-sync.test.js`**

Run: `cd packages/core && npx vitest run tests/account-sync.test.js`
The tests at ~25-60 ("splits tweaks", `psnap.get('tweaks.account')`) and ~139-160 (two helm devices exchanging `helm.tweaks`) fail. Rewrite them to the new rule with a profile: init `'helm.p.P1.tweaks'` and `getActiveProfileId: () => 'P1'`, expect `p.P1.tweaks#theme` (account) and `helm:p.P1.tweaks#widgets` (device) in the snapshot, and two helm devices still exchanging `theme` while keeping their own `widgets`. Re-run until the file passes.

- [ ] **Step 5: Run all core account tests**

Run: `cd packages/core && npx vitest run tests/account-`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add packages/core/src/modules/account/account-sync.js packages/core/tests/account-sync.test.js packages/core/tests/account-sync-cross-platform.test.js
git commit -m "feat(core): Android and desktop share tweaks and widgets per profile"
```

---

### Task 5: Readable sync item labels

**Files:**
- Create: `packages/core/src/modules/account/sync-labels.js`
- Modify: `packages/core/src/modules/account/index.js` (export), `packages/core/tests/public-api.test.js` (add `'describeSyncItem'` beside `'listUnpushed'`)
- Modify: `packages/ui/src/account-gate.jsx:349` (`syncItemLabel`), `packages/ui/src/sync-conflicts.jsx:149,195`, `packages/ui/src/applied-policy.js:10-14`
- Test: `packages/core/tests/account-sync-labels.test.js`, `packages/ui/tests/applied-policy.test.js` (create if absent: `ls packages/ui/tests | grep applied`)

**Interfaces:**
- Produces: `describeSyncItem(id: string, value?: string | object | null): string` exported from `@nexusmd/core`; `syncItemLabel(id, value?)` in `@nexusmd/ui` calls it.
- Consumes: `WIDGET_CONFIG_TYPES` from `packages/core/src/modules/widgets/index.js` (`label` and optional `title(config)` per type), `ALIASES` and `COLLECTIONS` from `key-registry.js`.

- [ ] **Step 1: Write the failing tests**

```js
// packages/core/tests/account-sync-labels.test.js
import { describe, it, expect } from 'vitest'
import { describeSyncItem } from '../src/modules/account/sync-labels.js'

describe('describeSyncItem', () => {
  it.each([
    ['p.P1.tweaks#theme', undefined, 'Theme'],
    ['p.P1.tweaks#quickLinks', undefined, 'Quick links'],
    ['p.P1.tweaks#showMarkdown', undefined, 'Documents in the phone\'s bar'],
    ['p.P1.widgets#w1', JSON.stringify({ id: 'w1', type: 'pr', config: { filter: 'drafts' } }), 'Widget: Draft PRs'],
    ['p.P1.widgets#w1', JSON.stringify({ id: 'w1', type: 'builds', config: {} }), 'Widget: Builds'],
    ['p.P1.widgets#w1', undefined, 'Widget'],
    ['nexusmd:p.P1.widgetPlacement', undefined, 'Widget positions on this device'],
    ['nexusmd:p.P1.md_documents#a1', JSON.stringify({ id: 'a1', title: 'Meeting notes' }), 'Document: Meeting notes'],
    ['nexusmd:p.P1.calendar.events#e1', JSON.stringify({ id: 'e1', title: 'Standup' }), 'Calendar event: Standup'],
    ['nexusmd:p.P1.dbManager.savedQueries#q', JSON.stringify({ id: 'q', name: 'All patients' }), 'Saved query: All patients'],
    ['nexusmd:p.P1.lists#l1', undefined, 'List'],
    ['p.P1.ado.org', undefined, 'Azure DevOps organisation'],
    ['p.P1.github.repos', undefined, 'GitHub repositories'],
    ['p.P1.jira.apiToken', undefined, 'Jira API token'],
    ['profiles', undefined, 'Profiles'],
    ['nexusmd:p.P1.tweaks#navOrder', undefined, 'Desktop setting: navOrder'],
    ['helm:p.P1.tweaks#widgetOrder', undefined, 'Android setting: widgetOrder'],
    ['nexusmd:p.P1.planner.weeks', undefined, 'Desktop: planner.weeks'],
    ['sec:nexusmd:nexusmd.p.P1.google.auth', undefined, 'Saved sign-in (desktop)'],
  ])('%s → %s', (id, value, label) => {
    expect(describeSyncItem(id, value)).toBe(label)
  })

  it('takes an already-parsed value and never throws on junk', () => {
    expect(describeSyncItem('nexusmd:p.P1.md_documents#a1', { id: 'a1', title: 'X' })).toBe('Document: X')
    expect(describeSyncItem('nexusmd:p.P1.md_documents#a1', '{bad')).toBe('Document')
    expect(describeSyncItem(undefined)).toBe('Unknown item')
  })
})
```

- [ ] **Step 2: Run to verify failure**

Run: `cd packages/core && npx vitest run tests/account-sync-labels.test.js`
Expected: FAIL — cannot load `sync-labels.js`

- [ ] **Step 3: Implement**

First check the ADO / GitHub / Jira field names in `ALIASES` (`grep -n "_FIELDS = " packages/core/src/modules/account/key-registry.js`) so every field has a label below.

```js
// packages/core/src/modules/account/sync-labels.js — a readable name for any canonical sync id (the conflicts list, the
// conflict dialog, the purge list). Ids are self-describing (see key-registry.js), so no registry is needed; a record's
// title or name is used when the value carries one.
import { WIDGET_CONFIG_TYPES } from '../widgets/index.js'

const TWEAK_LABELS = {
  theme: 'Theme', lightTheme: 'Light theme', dimTheme: 'Dim theme', darkTheme: 'Dark theme', density: 'Density',
  typeLabels: 'Type labels', quickLinks: 'Quick links', showMarkdown: 'Documents in the phone\'s bar',
}
const COLLECTION_LABELS = {
  'planner.globalNotes': 'Note', 'planner.versions': 'Planner version', 'calendar.events': 'Calendar event', lists: 'List',
  'timelog.v1': 'Time entry', md_documents: 'Document', json_editor_documents: 'JSON document',
  regex_tester_documents: 'Regex test', 'dbManager.savedQueries': 'Saved query',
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
  try { const v = JSON.parse(value); return v && typeof v === 'object' ? v : null } catch { return null }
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
  try { if (typeof t.title === 'function') title = t.title(w.config || {}) || t.label } catch { /* keep the type label */ }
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
```

Export from `packages/core/src/modules/account/index.js`: `export { describeSyncItem } from './sync-labels.js'`, and add `'describeSyncItem'` to `EXPECTED` in `packages/core/tests/public-api.test.js` next to `'listUnpushed'`.

- [ ] **Step 4: Run core label + API tests**

Run: `cd packages/core && npx vitest run tests/account-sync-labels.test.js tests/public-api.test.js`
Expected: PASS

- [ ] **Step 5: Use the labels in the UI and treat the new ids as live**

`packages/ui/src/account-gate.jsx:349`:

```js
// A readable name for a sync item (the conflict's value, when given, names a record by its title).
export const syncItemLabel = (id, value) => describeSyncItem(id, value)
```

(add `describeSyncItem` to the file's `@nexusmd/core` import).

`packages/ui/src/sync-conflicts.jsx` line 149: `syncItemLabel(c.id, c.local.value ?? c.remote.value)`; line 195: same.

`packages/ui/src/applied-policy.js` `collOf`:

```js
function collOf(id) {
  if (/tweaks#|widgets#|widgetPlacement$/.test(id)) return 'tweaks'
  if (/work\.screens\.off$/.test(id)) return 'work-screens'
  return 'settings-collapsed'
}
```

Add a test (in the existing applied-policy test file, or a new `packages/ui/tests/applied-policy.test.js`):

```js
import { describe, it, expect } from 'vitest'
import { appliedAction } from '../src/applied-policy.js'

describe('appliedAction for shared tweaks and widgets', () => {
  it('re-reads tweaks live when only shared tweaks or widgets of the active profile changed', () => {
    const items = [{ id: 'p.P1.tweaks#theme', profileId: 'P1' }, { id: 'p.P1.widgets#w1', profileId: 'P1' }]
    const isLiveSafe = (id) => /^p\.[^.#]+\.(?:tweaks|widgets)#/.test(id)
    expect(appliedAction({ applied: 2, items }, { active: 'P1', isLiveSafe })).toEqual({ type: 'live', collIds: ['tweaks'] })
  })
})
```

Run: `cd packages/ui && npx vitest run`
Expected: PASS. If a test asserts the old raw-id text in the conflicts card, update it to the label.

- [ ] **Step 6: Commit**

```bash
git add packages/core/src/modules/account/sync-labels.js packages/core/src/modules/account/index.js packages/core/tests/account-sync-labels.test.js packages/core/tests/public-api.test.js packages/ui/src/account-gate.jsx packages/ui/src/sync-conflicts.jsx packages/ui/src/applied-policy.js packages/ui/tests
git commit -m "feat(sync): readable names for sync items; shared tweaks apply live"
```

---

### Task 6: Docs and full verification

**Files:**
- Modify: `docs/accounts.md` (section "What is synced, and at which level (Android)", lines ~153-175)

- [ ] **Step 1: Update the docs**

In `docs/accounts.md`, rename the section to "What is synced, and at which level", and replace the table rows for tweaks:
- Replace the row "Account | Theme settings and other appearance tweaks: ..." with: `| Account, per profile, both apps | Theme, light, dim and dark themes, density, type labels, quick links, Documents in the phone's bar |`
- Add: `| Account, per profile, both apps | Home widgets: which widgets and what each shows |`
- Replace the row "Device | The rest of the tweaks object: widgets, navigation and any new tweak the app adds later" with: `| Device | Where widgets sit (order and width) and, on desktop, the Dashboard grid |` and `| Device (Android) | The rest of Android's tweaks: navigation and any new tweak the app adds later |`
- Under the table add: "Android and desktop share the rows marked *both apps* for the same profile. A widget added on one appears at the end on the other, at its default width; moving or resizing it there changes only that device. The first time both already hold different settings, Settings, Data & sync lists each one to choose from; widgets from both are kept."

- [ ] **Step 2: Run every affected suite**

Run each and expect PASS:
- `cd packages/core && npx vitest run`
- `cd packages/ui && npx vitest run`
- `cd apps/desktop && npx vitest run`
- `cd apps/app && npx vitest run`

If `apps/app` tests assert `tweaks.account` (e.g. `apps/app/src/account.test.js`), rewrite them to the per-profile ids as in Task 4 Step 4.

- [ ] **Step 3: Commit**

```bash
git add docs/accounts.md apps/app/src
git commit -m "docs(accounts): which settings cross platforms; widgets per profile, placement per device"
```
