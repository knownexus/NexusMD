# Android home-screen widgets and widget settings redesign — design

## Intent
Make the four Android home-screen widgets (Tasks, Git, Notes, Links) easier to use and read, and replace the widget
settings dialog with a full-screen settings screen with a live preview, as designed in the handoff
`docs/superpowers/specs/assets/android-widgets-redesign/` (README.md is the visual spec; `Home Screen Widgets.dc.html`
the reference: 2a proposed widgets, 3a proposed settings). One PR, chosen by the user.

## Goals (from the handoff, which is authoritative for sizes, colours and copy)
- Widgets: 22dp corners; taller tappable rows (36/40/48dp for text sizes 11/13/16) with dividers; header with title,
  count, a "{n} failed" chip (Git) and a + button (Tasks, Notes); status colours; a footer on the large tier with
  "Updated hh:mm" and "+{n} more" / "Open ›"; compact tiles with a left-aligned big number, a label and a + button.
- Tasks can be ticked done from the widget (Android 12+), and the count drops at once.
- + opens the app on a new task (Planner quick add) or a new note (Notes).
- Settings: full-screen screen with app bar (Cancel, "{Kind} widget"), live preview of the real widget, Appearance
  (Theme, Background, Text size) and Content (Rows, "Title and count") groups, and "Add widget" / "Save".

## Non-goals
- Widget picker previews (`previewLayout`), empty-state copy, the web/desktop apps, data the widgets show (no new
  snapshot fields).

## Constraints
- minSdk 24, target/compile 36. Interactive checkboxes in RemoteViews need API 31 (`RemoteViews.setCompoundButtonChecked`,
  `RemoteResponse`); below that the checkbox is hidden and a row tap opens the app as now.
- RemoteViews support a fixed set of views: the per-row structure stays 8 pre-declared rows (as today) with more
  children each; no ListView/collection adapter.
- No Android SDK on the build machine here: native code is verified by CI's "Android debug APK" build and on a device;
  JS logic by the existing suites (including `native-contract.test.js`, which checks native sources as text).

## Design

### Widgets (`NexusWidgetProvider` and the four providers; `widget_list.xml`, `widget_compact.xml`, `widget_bg.xml`, `widget_colors.xml`)
- Built as the handoff's §1 says. `Content` gains per-row `priority` (Tasks), `kind` (Links) and `done` (Tasks), and
  per-widget `failed` (Git), `total` (for "+{n} more") and `label`/`labelOne` (compact copy).
- Colours: the handoff's light and dark values as int constants in the provider (chosen per `WidgetConfig.theme`, as
  today) and in `widget_colors.xml` / `values-night`.
- Rows that fit: `floor((h − 24 − (header ? 40 : 0) − (large ? 28 : 0)) / rowH)`, then `min(fit, maxRows || 8, items)`.
- Priority: planner tasks carry `'1 - Critical'`, `'2 - High'`, `'3 - Medium'`, `'4 - Low'`. Shown as: Critical and High
  → "High" (danger), Medium → "Medium" (warning), Low → "Low" (muted); anything else → no dot or pill.
- The widget's own tap targets stay (`nexusmd://widget/<kind>`, Links rows `…/link?id=`); the footer's right side and
  the compact tile open the widget's view; + opens `nexusmd://widget/tasks/new` / `…/notes/new`.

### Ticking a task done (Android 12+)
- Each Tasks row's checkbox uses `setOnCheckedChangeResponse` with a fill-in intent (`RemoteResponse.fromFillInIntent`)
  against a mutable broadcast template on the list (one per widget), carrying the task id.
- `TasksWidgetProvider.onReceive` handles the broadcast: adds the id to a pending-completions set in SharedPreferences
  (`nexus_widgets` / `doneTasks`), and redraws every Tasks widget at once: the row shows checked and struck through,
  and the open count and compact number drop by the pending ones.
- The app takes them: `HomeWidgetsPlugin.takeDoneTasks()` returns and clears the set; the plugin also emits
  `widgetTaskDone { ids }` when the app is running. The app calls `takeDoneTasks()` at start and on resume, and listens
  for the event; each id is set to `status: 'Done'` in this week's planner tasks (an id not found is dropped), then the
  snapshot is pushed again (which no longer lists them, so the pending set no longer matters).
- A task ticked by mistake: unticking before the app takes it removes it from the pending set; after, it is undone in
  the Planner as any task is.

### New task / new note
- `routeWidgetLink`: `tasks/new` → `{ view: 'planner', action: 'new-task' }`, `notes/new` → `{ view: 'notes', action:
  'new-note' }`. The app passes `action` with the navigation (`window.NexusMDNav.action`); the Planner focuses its quick
  add field, Notes runs its existing `create()`.

### Settings screen (`WidgetConfigActivity` + `res/layout/widget_config.xml`)
- Full-screen activity (manifest theme changed from `Theme.Material.Light.Dialog` to a full-screen NoActionBar theme),
  built from layout XML as the handoff's §2 says. Font: system sans (Geist is not bundled).
- Live preview: the widget built by the same code the provider uses (a package-visible static
  `NexusWidgetProvider.buildViews(context, kind, cfg, w, h)`), applied into a FrameLayout with `RemoteViews.apply()` at
  the LIST tier size and re-applied on every change. Backdrop: a neutral colour (reading the wallpaper needs a storage
  permission the app does not ask for).
- Controls write to an in-memory `WidgetConfig`; "Add widget" (first configure) or "Save" (reconfigure, from the
  launcher's reconfigure action) runs the existing save and result; Cancel → `RESULT_CANCELED`.

## Testing
- JS (Vitest): `routeWidgetLink` for `tasks/new`, `notes/new`; the app's handling of taken completions (planner tasks
  set to Done, unknown ids dropped, snapshot re-pushed) as a pure helper `applyDoneTasks(plannerData, ids)`; the Planner
  and Notes reacting to `action`.
- Native source checks (in the style of `native-contract.test.js`): the provider uses `setCompoundButtonChecked` only
  under an API 31 check; the plugin declares `takeDoneTasks`; the manifest no longer uses the dialog theme; layouts
  declare the new ids the provider sets.
- CI: the "Android debug APK" workflow builds the APK on the PR.
- On a device (the user): each widget at compact, list and large size, light and dark; tick a task (12+), add task and
  note; the settings screen and its preview.

## My calls (please check)
- Critical shows as "High" (the handoff's copy has three levels).
- Below Android 12 the checkbox is hidden (the handoff's fallback).
- Neutral preview backdrop instead of the wallpaper.
- Completions reach the app both by event (app running) and by `takeDoneTasks()` on start/resume (app closed).
