# Cross-platform tweaks and widget sync — design

## Intent
Widgets set up on the Android app appear in the Windows app (and back), through the account sync both already use,
together with the other appearance settings that mean the same on both. Where a widget sits stays each device's own.
The sync screens name what they show instead of printing canonical ids.

Today the two apps never meet: Android syncs its tweaks as one blob, `tweaks.account` / `tweaks.device`, for the
active profile only (key registry v1, namespace `helm`); desktop syncs `nexusmd:p.<pid>.tweaks#<field>`, a field map
private to desktop (registry v2). Only the profiles list and the ADO / GitHub / Jira connection fields (`ALIASES`)
cross platforms.

## Goals
- These tweaks fields sync between both apps, per profile: `theme`, `lightTheme`, `dimTheme`, `darkTheme`,
  `density`, `typeLabels`, `quickLinks`, `showMarkdown`, `homeWidgets` (the list in `TWEAK_ACCOUNT_FIELDS`).
- A widget's content (`id`, `type`, `config` without `width`) is shared per profile; its placement (order in the list,
  `config.width`) is per device. A widget that arrives from another device goes at the end, at its type's default width.
- Desktop's Dashboard grid (`dashLayouts`) becomes per device.
- First sync with different values on each side: widgets are kept from both sides (different widget ids never
  conflict); every other differing shared field goes to the existing conflict queue, on Android as well as desktop.
- Deleting a widget deletes it on every device; moving or resizing it never leaves the device.
- Every item in the conflicts list, the conflict dialog and the purge list has a readable label.

## Non-goals
- No change to how either app stores tweaks locally; only how sync splits them into items.
- Platform-only tweaks (`widgetOrder`, `navPlacement`, `navOrder`, `sidebar`, `widgetWidths`, ...) stay private to their app.
- No server change and no sync-format bump. Old app versions keep syncing the old ids among themselves.
- Link widgets to files keep resolving per device (another device's file shows the existing "unavailable" reason).

## Canonical ids

| Content | Id | Level |
| --- | --- | --- |
| Shared tweaks field | `p.<pid>.tweaks#<field>` (field in the shared list, except `homeWidgets`) | account |
| One widget | `p.<pid>.widgets#<widgetId>`: `{ id, type, config }`, `config.width` removed | account |
| Widget placement on this device | `<ns>:p.<pid>.widgetPlacement`: `{ order: [widgetId], widths: { [widgetId]: 'half' \| 'full' } }` | device |
| Desktop Dashboard grid | `nexusmd:p.<pid>.tweaks#dashLayouts` | device (was account) |
| Any other tweaks field | unchanged: `nexusmd:p.<pid>.tweaks#<field>` (desktop); `helm:p.<pid>.tweaks#<field>` (Android, new) | as the field is today |

`<ns>` is `nexusmd` or `helm`. The ids are neutral (no namespace) where both apps share them, as the `ALIASES` ids are.

## Components

### 1. Key registry: field routing (`packages/core/src/modules/account/key-registry.js`)
- The tweaks key of every profile (`nexusmd.p.<pid>.tweaks`, `helm.p.<pid>.tweaks`) classifies as a field map on both
  apps. Android no longer uses `split` / `splitTweaks` or the active-profile-only `tweaksKey`.
- New `routeField(containerClassification, field)` returns `{ id, level }` or `{ widgets: true }` or `null`:
  shared field → `p.<pid>.tweaks#<field>` (account); `homeWidgets` → widgets (component 2);
  `dashLayouts` (nexusmd) → its private id at device level; any other field → `<ns>:p.<pid>.tweaks#<field>` at the
  level it has today (Android keeps the M1 device-level rules for its own fields).
- `toStorageKey` maps `p.<pid>.tweaks`, `p.<pid>.widgets` and `<ns>:p.<pid>.widgetPlacement` to this app's tweaks key
  for that profile.
- `profileOf(id)` understands the new ids, so conflicts carry their profile.
- `TWEAK_ACCOUNT_FIELDS` stays the single list of shared fields.

### 2. Sync state: widgets as records (`packages/core/src/modules/account/account-sync-state.js`)
- `readSnapshot`: for a field map, each field goes through `routeField`. `homeWidgets` yields one `widget` entry per
  widget with an id (a widget without one stays local, never synced; a later duplicate id likewise), plus one
  `placement` entry for this device.
- `resolveTarget` returns `{ kind: 'widget', key, widgetId }` and `{ kind: 'placement', key }`; the shared and
  routed field ids resolve to `{ kind: 'field', key, field }` as fields do now.
- `writeLocal` for a widget: update in place (keeping this device's position and width), append if new (type's
  default width), remove on delete. For placement: reorder and set widths; ids it does not list stay after the listed
  ones in their current order; ids it lists that no longer exist are ignored.
- The write-race check (`unchangedSince`) and the unreadable-container rule apply as for records and fields: a tweaks
  key that does not parse is held, nothing in it pushed or written.

### 3. Sync engine: conflicts (`packages/core/src/modules/account/account-sync.js`)
- `ownerEdited` (which routes to `reconcileOwned` and the conflict queue) is true on Android for the shared ids
  (`p.<pid>.tweaks#...`, `p.<pid>.widgets#...`) as well as on desktop. Android's own items keep newest-wins.
- The conflict queue and `resolve` work for widget entries. `keepBoth` refuses them (a copy would duplicate the tile),
  and the conflict dialog (`packages/ui/src/sync-conflicts.jsx`) does not offer "Keep both" for a widget.
- Tweaks halves (`kind: 'tweaks'`) are no longer produced; the code paths that skip them stay harmless.

### 4. Readable labels (core, beside the registry; used by `packages/ui`)
- `describeSyncItem(registry, id, value?)` returns a label for any canonical id: shared and private tweaks fields by
  name ("Theme", "Quick links", "Desktop setting: navOrder"), widgets by type title ("Widget: Pull requests"),
  records by area and their title or name when the value has one ("Document: Meeting notes", "Calendar event:
  Standup"), connection fields ("Azure DevOps organisation"), secrets, profiles, device prefs, and a humanised fallback.
- `syncItemLabel` in `packages/ui/src/account-gate.jsx` (today `String(id)`) uses it in the conflicts list, the conflict
  dialog (with the conflict's value) and the purge list.

## Data flow (one profile, Android then desktop)
1. Android pushes `p.P1.tweaks#theme`, `p.P1.widgets#w1`, `p.P1.widgets#w2` and `helm:p.P1.widgetPlacement`.
2. Desktop pulls: `theme` differs from its own and it has never synced that id → conflict queued, labelled "Theme".
   `w1`, `w2` are new records → appended to its `homeWidgets` at default width. Placement is another device's → ignored.
3. Desktop pushes its own widgets (`w3`) and `nexusmd:p.P1.widgetPlacement`. Android pulls `w3` and appends it.
4. The user drags `w3` to the top on Android: only `helm:p.P1.widgetPlacement` changes; desktop's order is untouched.

## Migration and old versions
- Updated apps stop resolving `tweaks.account`, `tweaks.device` and desktop's `nexusmd:p.<pid>.tweaks#<shared field>`
  ids; those items stay on the server, unchanged.
- On the first sync after updating, each device pushes its local values under the new ids. The second device meets the
  first's: different widgets are kept from both, other differing fields are queued as conflicts.
- Devices on old versions keep syncing the old ids among themselves and join the new ids when they update.

## Edge cases
- Unknown widget type (from a newer version): kept in `homeWidgets`, not shown (as desktop filters today), synced back unchanged.
- A profile that exists on one app only: its items wait (resolveTarget finds no profile) and apply once it exists; the
  profiles list normally brings it first.
- Width is never in a widget record, so resizing never conflicts across devices.

## Testing
- Core unit tests: field routing on both namespaces (shared, private, `dashLayouts` device level, widgets);
  widgets → records + placement → widgets round trip (order and widths kept); arriving widget appended; delete removes;
  placement restore; Android queues conflicts on shared ids only; desktop unchanged.
- Two-device simulations with the existing fake-device helpers (`packages/core/tests/helpers/account-fakes.js`):
  Android and desktop on one profile exchange widgets and keep their own order; differing theme queues a conflict on the
  second device; a widget deleted on one disappears on the other; an old `tweaks.account` item is ignored.
- `describeSyncItem` covers every id kind, using the value's title when given; the UI renders labels, not ids.
- Existing suites stay green: core, desktop, `apps/app`, backend.

## Docs
`docs/accounts.md`: the sync table says which settings cross platforms, that widgets are per profile with placement
per device, and drops the out-of-date "widgets are device level" row.
