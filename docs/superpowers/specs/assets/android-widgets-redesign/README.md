# Handoff: Android home-screen widgets + widget settings redesign

Repo: `knownexus/NexusMD` (branch `master`), scope `apps/app/android` + `apps/app/src/home-screen-widgets.js`.

## Overview
Makes the four home-screen widgets (Tasks, Git, Notes, Links) easier to use: taller tappable rows, actions on the widget (complete task, add task/note), status shown by color, self-explaining compact tiles, an honest footer — and replaces the stacked-radio settings dialog with a full-screen settings screen with a live preview.

## About the design files
`Home Screen Widgets.dc.html` is a **design reference built in HTML**, not code to ship. Recreate it natively in the existing Android code (RemoteViews widgets, `WidgetConfigActivity`). Sections in the file:
- **1a** — current widgets (recreated from source, for comparison)
- **2a** — proposed widgets
- **3a** — current vs proposed settings screen (proposed is interactive)

## Fidelity
High-fidelity. Colors, sizes and copy are final. 1 CSS px in the mock = 1 dp (sizes) / 1 sp (text).

---

## 1. Widgets (section 2a)

Tiers are unchanged (`NexusWidgetProvider.tierFor`): COMPACT (h<100 or w<130), LIST, LARGE (h≥220 and w≥220). Widget sizes used in the mock: compact 150×84, list 250×200, large 330×320.

### Shared
- Background: `widget_bg.xml` corner radius **16dp → 22dp**. Keep the color filter + `setImageAlpha` opacity mechanism.
- Text colors unchanged (`#1B1F24`/`#5F6B7A` light, `#E8ECF1`/`#9AA5B4` dark). New colors below.
- Padding **12dp → 12dp vertical / 14dp horizontal** (list/large); compact `10dp 12dp 10dp 16dp`.
- `sp` = `WidgetConfig.rowSp()` (11 / 13 / 16).

### Header (list/large, when `showHeader`)
Height 36dp + 4dp bottom margin, horizontal, centered vertically, 8dp gaps:
1. Title — `sp+3`, medium (500), text color. Copy: Tasks / Git / Notes / Links.
2. Count — `sp`, muted. Copy: `"{n} open"` (Tasks), `"{n} PRs"` (Git), `"{n} recent"` (Notes), `"{n} pinned"` (Links).
3. Git only, if failedBuilds > 0: chip `"{n} failed"` — `sp-1`, medium, danger text on dangerSoft, pill radius, padding 2×8dp.
4. Flexible spacer.
5. Tasks & Notes only: **+ button** 36×36dp circle, accentSoft bg, accent "+" at 22sp. Content description "Add task" / "New note". Opens `nexusmd://widget/tasks/new` and `nexusmd://widget/notes/new` (new routes — see §3).

### Rows
- Row height **36 / 40 / 48dp** for sp 11 / 13 / 16 (replaces the ~21dp text-height rows). Whole row is the click target (existing per-row PendingIntent).
- 1dp divider above every row except the first (`#14 1B1F24` ≈ rgba(27,31,36,.08) light, rgba(232,236,241,.09) dark). Implement as a 1dp `View` per row or a row background drawable with a top line.
- Title: `sp+1`, regular, single line, ellipsize end. Drop the `"• "` prefix in Tasks.
- Rows that fit: `floor((h − 24 − (header ? 40 : 0) − (large ? 28 : 0)) / rowH)`, then `min(fit, maxRows || 8, items)`.
- **Tasks leading checkbox**: 18dp circle, 1.5dp muted stroke, inside a 28dp touch area. Checked: accent fill + "✓" in widget bg color, row title muted + strikethrough. On Android 12+ use `RemoteViews.setCompoundButtonChecked` / `RemoteResponse.fromFillInIntent` on a `CheckBox`; fall back to hiding the checkbox below API 31. Checking sends a broadcast handled by the provider → pushes completion to the app (§3). Count in header decrements immediately.
- **Tasks trailing priority**: LIST tier = 8dp dot; LARGE tier = pill (`sp-1`, medium, padding 2×8dp, pill radius) with text `High`/`Medium`/`Low`. Colors: High danger/dangerSoft, Medium warning/warningSoft, Low muted/lowSoft.
- **Links trailing**: kind text (`folder`/`file`/`document`), `sp-1`, muted, all tiers.
- Git / Notes rows: title only.

### Footer (LARGE only)
Height 28dp, pinned to bottom, bottom-aligned, space-between:
- Left: `"Updated 10:42"` (existing `updatedAt` formatting), `sp-1`, muted.
- Right: `"+{hidden} more"` when total > shown, else `"Open ›"`; `sp-1`, medium, accent. Tap opens the widget's view.
`hidden` = total count (`tasks.open`, `git.openPrs`, notes/links length) − rows shown.

### Compact tile
Horizontal: text column (flex 1, vertically centered) + optional + button (36dp, same as header, Tasks/Notes only), 8dp gap.
- Number: `round(sp*2.3)` sp, bold, text color, line-height 1, letter-spacing −0.02em. Left-aligned (was centered).
- Label (3dp top margin): `sp-1`, text color. Copy: `open tasks`/`open task`, `open PRs`, `recent notes`, `pinned links`.
- Git only, failedBuilds > 0: `"{n} build failed"`, `sp-2`, medium, danger.

### New colors (add to `widget_colors.xml` / `values-night`)
Light: accent `#9A7E22`, accentSoft `#1F9A7E22`, danger `#A02617`, dangerSoft `#1AA02617`, warning `#A85E10`, warningSoft `#1AA85E10`, lowSoft `#1F5F6B7A`, divider `#141B1F24`.
Dark: accent `#D9B85A`, accentSoft `#29D9B85A`, danger `#F8A090`, dangerSoft `#24F8A090`, warning `#EEB056`, warningSoft `#24EEB056`, lowSoft `#299AA5B4`, divider `#17E8ECF1`.
(Accent/status values match `packages/ui/src/styles/base.css`.) Since `NexusWidgetProvider` picks colors in code per `WidgetConfig.theme`, mirror these as int constants there too.

### Layout files
- `widget_list.xml`: header becomes `[title][count][failedChip][spacer][addButton]`; each of the 8 rows becomes `[divider]` + horizontal `[checkbox?][title][dot?][pill?][meta?]` at fixed row height; footer becomes a horizontal `[updated][more]`.
- `widget_compact.xml`: horizontal root with `[column: big, label, sub][addButton]`, start-aligned.

## 2. Widget settings (section 3a, right phone)

Replace the code-built dialog in `WidgetConfigActivity` (currently `Theme.Material.Light.Dialog`) with a full-screen activity (layout XML recommended). Keep `WidgetConfig` fields and save/broadcast logic as is.

Screen bg `#F4F1E8`, text `#2C2618`, muted `#76705E`, card surface `#FBF8EE`, border `#C9BD9C`, segment track `#EBE5D4`, accent `#9A7E22`, accent-fg `#FBF8EE`. Font: Geist if bundled, else system sans.

Top to bottom:
1. **App bar** 56dp: text button "Cancel" (14sp medium muted, 40dp tall, 12dp h-padding, 8dp radius) on the left → `RESULT_CANCELED`. Centered title `"{Kind} widget"` (15sp, 600, −0.01em).
2. **Live preview** 16dp side margin, 248dp tall, 20dp radius, wallpaper-colored backdrop (use `WallpaperManager` drawable if allowed, else a neutral). Centered: the actual widget rendered at LIST tier (inflate the `RemoteViews` with `apply()` into a FrameLayout, re-applied on every change). Caption bottom-center, 10sp mono: "PREVIEW · RESIZE ON HOME SCREEN FOR MORE ROWS".
3. Scrolling settings, padding 20/16/16dp, 20dp between groups. Group label: 10.5sp, 600, uppercase, 0.06em tracking, muted, 4dp side inset, 8dp below. Card: surface, 1dp border, 12dp radius, 14dp padding, 14dp between rows. Each row: 84dp label column (13.5sp, 500) + control.
   - **Appearance**
     - Theme — segmented: System / Light / Dark
     - Background — slider 20–100 step 5 (accent tint) + right value `"{n}%"` (12sp mono muted, 40dp wide)
     - Text size — segmented with "Aa" at 12 / 14 / 17sp (Small / Medium / Large as content descriptions)
   - **Content**
     - Rows — segmented: Fit / 3 / 5 / 8 (Fit = 0)
     - Whole-row toggle (min 40dp): "Title and count" (13.5sp 500) + hint "Hide to fit one more row" (12sp muted); switch 40×24dp, track accent on / `#C9BD9C` off, 20dp thumb `#FBF8EE`.
   - Segmented control: track `#EBE5D4`, 10dp radius, 3dp padding, 2dp gap; segments 34dp tall, 8dp radius, 13sp; selected = `#FBF8EE` bg, text `#2C2618`, 600, shadow `0 1 2 rgba(44,38,24,.12)`; unselected = transparent, `#76705E`, 500.
4. **Bottom bar**: 1dp top border `#EBE5D4`, padding 12/16/24dp. Full-width button 48dp, 12dp radius, accent bg, `#FBF8EE` 15sp 600. Copy: "Add widget" on first configure, "Save" when reconfiguring → existing `finishWithResult()`.

All controls write to the in-memory `WidgetConfig` and immediately re-render the preview; nothing is saved until the button.

## 3. Data / routing changes needed
- `home-screen-widgets.js` `buildWidgetSnapshot`: no new fields required for the visuals. Optional: add `git.failed` items if failed builds should be listable later.
- New native → app action: completing a task from the widget. Suggested: provider stores pending completions in SharedPreferences, redraws optimistically, and the plugin (`HomeWidgetsPlugin`) emits a `widgetTaskDone {id}` event the web app listens for (then re-pushes the snapshot).
- `routeWidgetLink`: add `tasks/new` → planner with new-task form, `notes/new` → notes with a new note.
- Snapshot task items need `id` passed through (already present) for the checkbox intent.

## Files
- `Home Screen Widgets.dc.html` — design reference (sections 1a, 2a, 3a). Use the Tweaks panel to view text sizes / opacity / rows / header.
- `github.md` — source file map.

## Not covered
Empty states keep current copy; widget picker previews (`previewLayout`) are not designed.
