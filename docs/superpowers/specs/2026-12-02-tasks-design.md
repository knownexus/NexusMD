# Tasks: a store and page of their own — design

## Intent
Tasks stop being rows inside each Planner week and become records of their own, so they can be managed in one place:
a dedicated Tasks page on web, desktop and the Android app; the Planner's "My tasks" showing the tasks of its week;
and the Android Tasks widget able to add a task, open one and set its status. A task keeps the week it was added in
until it is done, and can also have no week at all (Inbox) or be moved to or taken off a week at any time.

Mockups (approved): `assets/tasks/desktop-layouts.html` (option **A, Workspace**, was picked) and
`assets/tasks/phone-and-widget.html` (phone page, drawer, detail, widget quick sheet, widget quick add).

## Decisions made with the user
- **Living tasks.** One record per task. It keeps its original week label while open; carry-over no longer copies
  task rows. Tasks can be standalone (no week) and attached to or detached from a week.
- **All three platforms** get the Tasks page (shared `@nexusmd/ui` view).
- **Extras in v1:** smart views, steps (a checklist inside a task), repeating tasks, due-date reminders.
- **Existing data:** imported, with carried copies merged into one task (see Migration).
- **Widget:** tapping a row opens a quick sheet over the home screen to set the status; + opens a quick-add sheet; the
  tick box stays a one-tap Done; each widget has a filter setting.
- **Layout:** A, Workspace (a rail of views and weeks, the list, the task on the right), in the Git Workspace look.
- **Structure:** option 1, a new `tasks` module that owns tasks; the Planner and widgets go through it.

## Non-goals
- Other Planner sections (Reminders, Tasks for team, Work item queue, meetings…) stay week rows and keep carry-over.
- Cross-device merging beyond what exists: tasks sync exactly as global notes do (whole list, per profile).
- Tags/projects, assignees, attachments, calendar view of tasks, natural-language dates beyond the shortcuts below.
- Reminders on web or desktop when the app is not running.

## Constraints
- Android and desktop keep data on the device (`helmPushPref` and desktop `pushPref` are no-ops); web pushes keys to
  its server and announces collection changes with `nexusmd:data-changed`.
- The widget's data lives in the web view's localStorage, so native code cannot write tasks directly; it queues
  actions for the app (the existing `takeDoneTasks` pattern).
- RemoteViews: the widget keeps its 8 pre-declared rows; no collection adapter.
- No Android SDK on the build machine: native code is verified by CI's Android debug APK build and on a device; JS by
  vitest, including `native-contract.test.js` (checks native sources as text).

## Design

### Task model (`packages/core/src/modules/tasks/`)
```
{ id, title, status, priority, category,     // status/priority/category use the Planner's existing values
  due: 'YYYY-MM-DD' | '',
  week: 'YYYY-Www' | null,                    // null = Inbox
  notes: '',
  steps: [{ id, text, done }],
  repeat: { every: n, unit: 'day'|'week'|'month' } | null,
  remind: { at: 'HH:MM' } | null,             // on the due date; only allowed with a due date
  confidential: false,
  createdAt, updatedAt, completedAt, order }
```
Pure functions in core (no React/DOM): `newTask`, `patchTask`, `completeTask` (returns the task and, for a repeating
task, the next one), `nextDue(due, repeat)`, `smartView(tasks, view, today)`, `sortTasks`, `weekGroups(tasks)`,
`parseQuickAdd(text)`, `applyWidgetActions(tasks, actions)`, `migrateWeeks(weeks)`, `splitMerge(log, mergeId)`.

Rules:
- `week` changes only by an explicit action (Move to this week, Change week, Remove from week, drag onto a week).
- New task's week: the shown week when made from the Planner or a week list; `null` from Inbox, Today, Upcoming,
  Overdue or search; the widget defaults to the current week with an Inbox chip.
- Repeating task marked Done: it becomes Done (`completedAt` set) and a new task is made with `due = nextDue(...)`,
  steps unticked, same title/priority/category/notes/repeat/remind; `week` = the ISO week of the new due date if the
  original had a week, else `null`. `nextDue` from the 31st with monthly repeat goes to the last day of a shorter month.
  With no due date, the next one is due one interval from today.
- Done tasks are kept. Delete removes the record, with an undo toast (5 s).
- Confidential tasks: hidden behind the Planner password as locked rows are today; never in widget snapshots or
  notifications; titles never logged.

### Storage and store (`packages/ui/src/tasks/`)
- `tasks-storage.js`: `loadTasks()` / `saveTasks(list)` on `<ns>.tasks`, profile-scoped through the planner runtime
  (`storage`, `getProfileKey`, `namespace`, `pushPref`). Reads use `readJsonKeepingDamaged` (collection `tasks`).
  `saveTasks` mirrors `saveWeekPlanner`: on a failed device write nothing is pushed or announced and it returns false;
  on success it pushes `<ns>.tasks` and dispatches `nexusmd:data-changed` with `{ collId: 'tasks' }`.
- `tasks-store.js`: in-memory store like `plannerStore` (`getTasks`, `setTasks`, `subscribe`) plus `useTasks()`;
  every change goes through core functions and then `saveTasks`. A failed save shows "This change wasn't saved on this
  device" and keeps the in-memory state, as the Planner does.

### Module (`modules/tasks/`)
- `app.manifest.json`: id `tasks`, nav `{ id:'tasks', label:'Tasks', icon:'check-circle' }`.
- `src/renderer/index.js`: `views: { tasks: TasksApp }`; `activate(host)` provides `tasks.list(filter)`,
  `tasks.add(partial)`, `tasks.update(id, patch)`, `tasks.setWeek(id, week|null)`, `tasks.remove(id)`, `tasks.open(id)`.
- The app (`apps/app/src/app.jsx`) adds `tasks` to its secondary nav list (movable to the bottom bar by the nav-order
  setting); web and desktop pick it up from the manifest.

### Migration (`migrateWeeks` in core; run by the store on first load)
1. If `<ns>.tasks.migrated` is set, skip. Otherwise read every week from `getWeeksWithData()`, oldest first.
2. Each row of a week's `tasks` becomes a task with that week: `task` → `title`, row notes (`plRowNotes`) → `notes`,
   `_confidential` → `confidential`, other columns copied.
3. Merge: a row is a copy of an earlier task when an open row (status not Done/Deferred) with the same title
   (case-folded, spaces collapsed) exists in the **previous week that has data**. Copies chain into one task: earliest
   `week` and `createdAt`; status, priority, due, category and notes from the latest copy.
4. Write the list, the log of original rows (`<ns>.tasks.migrationLog`: every source row with its week and the task id
   it went into), then the flag, in that order. Nothing is written until the whole result is built; a crash means
   it runs again. Week data is never changed.
5. Banner on the Tasks page until dismissed: "Moved {n} tasks from {w} weeks · merged {m} carried copies · Review".
   Review lists each merge with **Split**, which replaces the merged task by the separate tasks rebuilt from the log.
6. Late rows: when the Planner loads a week whose `tasks` rows have ids not in the log, they are imported by the same
   rules (and added to the log).

### Planner changes (`packages/ui/src/views/view-planner.jsx`, editors, glance, modals, docx)
- "My tasks" renders tasks from the store where `week === shown week`, through an adapter (task ↔ row: `title` ↔
  `task`, others the same); the inline, quick-add and drawer editors are unchanged. Edits call the tasks module.
- Current week only: a collapsed group under it, "Still open from earlier weeks ({n})", rows with their week label
  and **Move to this week**. The Tasks page's current-week list shows the same group.
- Row menu: **Remove from week** (to Inbox) and **Delete**; **Open in Tasks**.
- Carry-over: `collectCarryItems` skips the `tasks` section.
- Week data keeps its old `tasks` array untouched (backup) but the Planner no longer reads or writes it.
- Consumers switch to the store: glance stats and week summary (`planner-glance.jsx`, `planner-modals.jsx`), Home's
  tasks widget (`home-widgets.jsx`), nav badge counts (app and web `app.jsx`), the Dashboard quick add and add-task-
  from-note (`view-planner.jsx`, `apps/app/src/app.jsx`), the Android snapshot. DOCX export reads the week's tasks
  from the store; DOCX import creates tasks with that week.

### Tasks page (`packages/ui/src/tasks/`: `tasks-app.jsx`, `tasks-rail.jsx`, `tasks-list.jsx`, `task-detail.jsx`, `tasks-quick-add.jsx`, `tasks-banner.jsx`)
- Wide screens: three columns as mockup A. Phones: rail as a drawer opened by ☰ or the list name; list; detail as a
  full screen; floating "+ Task". Existing CSS tokens; Git Workspace styling (small-caps caps, pills, gold accent).
- Rail: Views (Today = due today; Overdue = open and due before today; Upcoming = due in the next 7 days; Inbox = no
  week; Done = newest first), then Planner weeks newest first with open counts. Weeks with no tasks are hidden except
  the current one.
- Top bar: Open / Done / All filter for the chosen list, search, + New task.
- Order: overdue, then due date, then priority, then manual `order`. Drag to reorder in a week or the Inbox; drag onto
  a week in the rail to change week (desktop/web; phones use Change week).
- Quick add per list: existing `p1`–`p4` and `due:` shortcuts, plus `w49` / `inbox` and `daily`, `every mon`,
  `every 2 weeks`, `every month`.
- Detail: status buttons; title, due, reminder, priority, category, week (Change / Remove), repeat, steps (add, tick,
  drag), notes, delete. Saves on change. "Open in Planner" goes to the week with the row highlighted.
- Search: title, notes and step text across all tasks, results grouped by week.
- Keys (desktop/web): `N` new, `/` search, `J`/`K` move, `X` toggle Done, `1`–`4` priority, `Esc` close detail.

### Android widget (`home-screen-widgets.js`, `HomeWidgetsPlugin.java`, `TasksWidgetProvider.java`, `WidgetConfig*`, new `TaskSheetActivity`)
- Snapshot: `tasks: { items: [{ id, title, priority, status, due, week, steps }], today, thisWeek }`, open
  non-confidential tasks, capped (50). `steps` is `"done/total"` or empty.
- Filter per widget in `WidgetConfig` (saved per widget id like the theme): Today + overdue (default), This week, All
  open, Inbox. Filtering and counting run natively in a small helper class mirrored by a JS test (as
  `WidgetLayoutMath` / `widget-layout-math.test.js`). The header shows the filter name and count.
- Row tap → `TaskSheetActivity` (dialog theme, bottom sheet, not the main activity): title, priority, due, week,
  steps; buttons To Do / In Progress / Blocked / Deferred / Done; "Open in NexusMD" →
  `nexusmd://widget/tasks/open?id=…` → `{ view:'tasks', open:id }`.
- + → the same activity in add mode: title; This week / Inbox; Today / Tomorrow / Pick date; P1–P4; Add task.
  "More options in NexusMD" → `nexusmd://widget/tasks/new` → the Tasks page with a new task open.
- Tick box: unchanged (Done in one tap, Android 12+).
- Actions queue: the sheet and ticks append `{ op:'status', id, status }` / `{ op:'add', tempId, title, week, due,
  priority }` to a queue in SharedPreferences and patch the stored snapshot so the widget redraws at once. The plugin
  gains `takeTaskActions()`; `takeDoneTasks()` stays one release as a wrapper returning the Done ids. The app takes the
  queue on start and on resume and applies it with `applyWidgetActions` (in order; unknown ids or bad entries are
  dropped one by one and logged at debug). Done on a repeating task makes the next one.

### Reminders (`packages/ui/src/tasks/task-reminders.js` with a per-platform notifier)
- Android: add `@capacitor/local-notifications`. After every tasks save, cancel and reschedule notifications for open,
  non-confidential tasks with `remind` in the next 14 days (also on app start). Tap opens the task. Permission asked
  the first time a reminder is set (Android 13+); if refused, the reminder field shows "Notifications are off for
  NexusMD" with a link to settings.
- Desktop: a one-minute check while running (including minimised to tray), through `electron/notifications.cjs`.
- Web: the existing notification adapter, while the tab is open; the reminder field says so.
- A reminder fires once per task and due date (fired keys kept in `<ns>.tasks.reminded`).

## Error handling
- Failed save: nothing pushed or announced; message shown; in-memory state kept.
- Damaged tasks list: `readJsonKeepingDamaged` keeps the bad copy and opens empty with a warning; never overwritten
  silently.
- Migration: all-or-nothing write order (list, log, flag); week data untouched.
- Widget actions: applied one by one; a bad one is dropped and logged, never blocking the rest.

## Testing
- Core: smart views around midnight and week/year boundaries (ISO week 53); `nextDue` (31st, leap day, every 2
  weeks); `completeTask` with repeat and week rules; merge chains, broken chains, title normalisation, `splitMerge`;
  `parseQuickAdd`; `applyWidgetActions` (adds, statuses, unknown ids, order).
- UI: storage (save, push, event, failed write, damaged data); store; Tasks page (views, filter, quick add, detail
  edits, change/remove week, search, keys, locked tasks); Planner "My tasks" through the adapter, the earlier-weeks
  group and Move to this week; carry-over without tasks; consumers (glance, Home widget, badges, DOCX).
- App: snapshot and its cap; widget routes (`tasks/open`, `tasks/new`); taking and applying the queue; reminder
  rescheduling against a fake plugin; `native-contract.test.js` extended for `takeTaskActions` and `TaskSheetActivity`.
- Device check (manual): sheet, quick add, ticks, filter setting, a reminder firing with the app closed.

## Milestones (each shippable)
1. Core model, store, migration, Planner switch-over and consumers. Nothing new on screen; the migration log is kept
   for the banner and Split, which arrive with the page.
2. Tasks page with smart views, steps and search.
3. Repeating tasks and reminders.
4. Widget: filter, quick sheet, quick add, actions queue.
