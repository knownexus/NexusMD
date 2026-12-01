# Android Widgets Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The four Android home-screen widgets and their settings screen look and behave as the design handoff says, including ticking tasks done and quick add.

**Architecture:** The app side (JS) gains the new widget routes, a pure `applyDoneTasks` and a bridge to the plugin's pending completions. The native side keeps the provider's structure (one `build()` for every widget, 8 fixed rows) with richer rows, header, footer and compact tile; a broadcast on the Tasks provider records completions; `WidgetConfigActivity` becomes a full-screen layout with a live preview built by the provider's own code.

**Tech Stack:** Java (Android, RemoteViews, minSdk 24 / target 36), XML layouts, Capacitor plugin, React, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-01-android-widgets-redesign-design.md` (visual spec: `docs/superpowers/specs/assets/android-widgets-redesign/README.md`)

## Global Constraints

- Sizes, colours and copy exactly as the handoff README (§1, §2). 1 CSS px = 1 dp / 1 sp.
- Colours light: accent `#9A7E22`, accentSoft `#1F9A7E22`, danger `#A02617`, dangerSoft `#1AA02617`, warning `#A85E10`, warningSoft `#1AA85E10`, lowSoft `#1F5F6B7A`, divider `#141B1F24`. Dark: accent `#D9B85A`, accentSoft `#29D9B85A`, danger `#F8A090`, dangerSoft `#24F8A090`, warning `#EEB056`, warningSoft `#24EEB056`, lowSoft `#299AA5B4`, divider `#17E8ECF1`. Text `#1B1F24`/`#5F6B7A` light, `#E8ECF1`/`#9AA5B4` dark.
- Every text colour passed to `setTextColor` is opaque (`0xFF……`); see the existing test in `native-contract.test.js`.
- Interactive checkbox only on API ≥ 31 (`Build.VERSION.SDK_INT >= Build.VERSION_CODES.S`); hidden below.
- Priority mapping: `'1 - Critical'`, `'2 - High'` → High; `'3 - Medium'` → Medium; `'4 - Low'` → Low; anything else → none.
- Native code cannot be compiled here (no Android SDK): it is checked by source tests and by CI's "Android debug APK" workflow on the PR.

## Review Focus

1. A task ticked on the widget while the app is closed, then the app opened days later → the task is Done in this week's planner, or dropped if not found; nothing else changes (Task 1 test).
2. A widget link `nexusmd://widget/tasks/new` arriving while the Planner shows the drawer or inline style (no quick-add field) → the Planner still opens; nothing throws (Task 1 test).
3. A snapshot with more tasks than rows → the footer says "+{n} more" with n = open − shown (Task 2 test on the pure counting helper).
4. Unticking a task before the app takes it → it is no longer pending (Task 3 test on the pending-set helper).
5. Theme "System" in the settings preview → the preview follows the phone's night mode as the widget does (same `buildViews`; Task 4 source test).

---

### Task 1: App side — routes, done tasks, new task / new note

**Files:**
- Modify: `apps/app/src/home-screen-widgets.js`
- Modify: `apps/app/src/app.jsx` (widget link handler ~line 1175; widget push effect ~1168)
- Modify: `apps/app/src/views/view-notes.jsx` (mount: run `create()` for `action: 'new-note'`)
- Test: `apps/app/src/home-screen-widgets.test.js`, `apps/app/src/widget-actions.test.jsx` (create)

**Interfaces:**
- Produces:
  - `routeWidgetLink(url, homeWidgets)` also returns `{ view: 'planner', action: 'new-task' }` for `tasks/new` and `{ view: 'notes', action: 'new-note' }` for `notes/new`.
  - `applyDoneTasks(plannerData, ids) → plannerData` (same object when nothing changes): tasks whose `String(id)` is in `ids` and not already Done get `status: 'Done'`.
  - `takeDoneTasks(plugin = homeWidgetsPlugin) → Promise<string[]>` (never throws; `[]` without a plugin).
  - `focusQuickAdd(doc = document, tries = 20, wait = 100) → Promise<boolean>`: focuses `input[aria-label="Add to My tasks"]` (or the first `.qa-bar input`) once it is in the page.
  - Navigation detail `action` is copied to `window.NexusMDNav.action`.

- [ ] **Step 1: Failing tests**

Append to `home-screen-widgets.test.js` (and add `applyDoneTasks, takeDoneTasks` to its import):

```js
describe('widget actions', () => {
  it('routes the + buttons to a new task and a new note', () => {
    expect(routeWidgetLink('nexusmd://widget/tasks/new')).toEqual({ view: 'planner', action: 'new-task' })
    expect(routeWidgetLink('nexusmd://widget/notes/new')).toEqual({ view: 'notes', action: 'new-note' })
    expect(routeWidgetLink('nexusmd://widget/tasks')).toEqual({ view: 'planner' })
  })

  it('marks the ticked tasks Done in this week, dropping ids it does not know', () => {
    const data = { tasks: [{ id: 't1', task: 'a' }, { id: 2, task: 'b', status: 'To Do' }, { id: 't3', task: 'c', status: 'Done' }], notes: [] }
    const next = applyDoneTasks(data, ['t1', '2', 'gone'])
    expect(next.tasks.map(t => t.status)).toEqual(['Done', 'Done', 'Done'])
    expect(next.notes).toBe(data.notes)
    expect(applyDoneTasks(data, ['gone'])).toBe(data)
    expect(applyDoneTasks(data, [])).toBe(data)
    expect(applyDoneTasks({}, ['t1'])).toEqual({})
  })

  it('names what each link opens as the Links widget shows it: folder, file or document', () => {
    const w = (id, config) => ({ id, type: 'link', config })
    const repo = { provider: 'github', name: 'NexusMD', fullName: 'knownexus/NexusMD' }
    const s = buildWidgetSnapshot({ homeWidgets: [
      w('a', { target: 'git', kind: 'folder', path: '/src', repo }),
      w('b', { target: 'git', kind: 'file', path: '/README.md', repo }),
      w('c', { target: 'doc', tool: 'markdown', docId: 'd1', name: 'Plan' }),
      w('d', { target: 'editor', kind: 'file', path: 'C:/x.md', name: 'x.md', platform: 'android' }),
    ] })
    expect(s.links.map(l => l.kind)).toEqual(['folder', 'file', 'document', 'file'])
  })

  it('takes the pending completions from the plugin, and never throws', async () => {
    expect(await takeDoneTasks({ takeDoneTasks: async () => ({ ids: ['t1', 2] }) })).toEqual(['t1', '2'])
    expect(await takeDoneTasks({ takeDoneTasks: async () => { throw new Error('x') } })).toEqual([])
    expect(await takeDoneTasks(null)).toEqual([])
    expect(await takeDoneTasks({ takeDoneTasks: async () => ({ ids: 'nope' }) })).toEqual([])
  })
})
```

Create `widget-actions.test.jsx`:

```jsx
import { describe, it, expect, afterEach } from 'vitest'
import { focusQuickAdd } from './home-screen-widgets.js'

afterEach(() => { document.body.innerHTML = '' })

describe('focusQuickAdd', () => {
  it('focuses the tasks quick-add field once it is shown', async () => {
    setTimeout(() => { document.body.innerHTML = '<div class="qa-bar"><input aria-label="Add to My tasks"></div>' }, 30)
    expect(await focusQuickAdd(document, 10, 20)).toBe(true)
    expect(document.activeElement.getAttribute('aria-label')).toBe('Add to My tasks')
  })
  it('gives up quietly when the planner has no quick-add field (drawer or inline style)', async () => {
    expect(await focusQuickAdd(document, 3, 5)).toBe(false)
  })
})
```

- [ ] **Step 2: Run to verify failure**

Run: `cd apps/app && npx vitest run src/home-screen-widgets.test.js src/widget-actions.test.jsx`
Expected: FAIL (`applyDoneTasks`, `takeDoneTasks`, `focusQuickAdd` not exported; `tasks/new` returns null)

- [ ] **Step 3: Implement in `home-screen-widgets.js`**

In `buildWidgetSnapshot`, the link item's `kind` becomes what the Links widget shows (it draws `kind` as the row's trailing text):

```js
    if (t) links.push({ id: String(w.id), title: clip(shortcutTitle(t), 60), kind: t.target === 'doc' ? 'document' : t.kind === 'folder' ? 'folder' : 'file' })
```

If the existing test 'lists only valid link widgets' asserts the old `kind` values (`'git'` …), update that expectation to the new ones.

Replace the `routeWidgetLink` view lookup and add the helpers:

```js
const VIEWS = { tasks: 'planner', notes: 'notes', git: 'pr' }
// The widgets' + buttons: open the app on a new task (the Planner's quick add) or a new note.
const ACTIONS = { 'tasks/new': { view: 'planner', action: 'new-task' }, 'notes/new': { view: 'notes', action: 'new-note' } }
```

and in `routeWidgetLink`, after `const kind = …`:

```js
  if (ACTIONS[kind]) return { ...ACTIONS[kind] }
```

Then add:

```js
/** This week's planner with the tasks ticked on a widget set to Done; the same object when nothing changes. */
export function applyDoneTasks(plannerData, ids) {
  const want = new Set((Array.isArray(ids) ? ids : []).map(String))
  const tasks = plannerData && Array.isArray(plannerData.tasks) ? plannerData.tasks : null
  if (!want.size || !tasks) return plannerData
  let changed = false
  const next = tasks.map(t => {
    if (!t || !want.has(String(t.id)) || t.status === 'Done') return t
    changed = true
    return { ...t, status: 'Done' }
  })
  return changed ? { ...plannerData, tasks: next } : plannerData
}

/** The task ids ticked on a widget since the app last asked (the plugin forgets them once given). Never throws. */
export async function takeDoneTasks(plugin = homeWidgetsPlugin) {
  if (!plugin?.takeDoneTasks) return []
  try {
    const r = await plugin.takeDoneTasks()
    return Array.isArray(r?.ids) ? r.ids.map(String) : []
  } catch { return [] }
}

/** Focuses the Planner's tasks quick-add field once it is on screen (a widget's +). False when there is none. */
export async function focusQuickAdd(doc = document, tries = 20, wait = 100) {
  for (let i = 0; i < tries; i++) {
    const input = doc.querySelector('input[aria-label="Add to My tasks"]') || doc.querySelector('.qa-bar input')
    if (input) { input.focus(); return true }
    await new Promise(r => setTimeout(r, wait))
  }
  return false
}
```

If the repo's logging guard flags the `catch { return [] }` (run `node apps/desktop/build/untraced-catches.mjs | grep home-screen-widgets`), log it the way other `apps/app` files do (`ignore(log, 'the widget completions could not be read', err, 'debug')` with `rendererLog`/`ignore` from `@nexusmd/core`).

- [ ] **Step 4: Wire the app (`app.jsx`)**

Import `applyDoneTasks, takeDoneTasks, focusQuickAdd`. Below the widget push effect add:

```jsx
  // Tasks ticked on the Tasks widget: taken at start, when the app comes back, and as they happen while it is open.
  useEffect(() => {
    if (!homeWidgetsPlugin) return undefined;
    const apply = (ids) => { if (ids.length) setPlannerData(prev => applyDoneTasks(prev, ids)); };
    const take = () => takeDoneTasks().then(apply);
    take();
    const onShow = () => { if (document.visibilityState === 'visible') take(); };
    document.addEventListener('visibilitychange', onShow);
    const sub = homeWidgetsPlugin.addListener?.('widgetTaskDone', e => apply((e?.ids || []).map(String)));
    return () => { document.removeEventListener('visibilitychange', onShow); Promise.resolve(sub).then(s => s?.remove?.()); };
  }, []);
```

In the deep-link handler, pass the action through:

```jsx
    else window.dispatchEvent(new CustomEvent('helm:navigate', { detail: { view: r.view, ...(r.action ? { action: r.action } : {}) } }));
    if (r.action === 'new-task') focusQuickAdd();
```

and in the `helm:navigate` handler's `window.NexusMDNav = { … }` add `action: e.detail.action || null`.

- [ ] **Step 5: Notes runs `create()` for a new note (`view-notes.jsx`)**

In `NotesView`, after `create` is defined:

```jsx
  // A widget's "New note": start one as soon as Notes opens.
  useEffect(() => {
    if (window.NexusMDNav?.action !== 'new-note') return;
    window.NexusMDNav = { ...window.NexusMDNav, action: null };
    create();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
```

No test renders `NotesView` today (its only test, `notes-relock.test.js`, is pure), so this one-effect change is covered by the device check in Task 5.

- [ ] **Step 6: Run the app suite**

Run: `cd apps/app && npx vitest run`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add apps/app/src/home-screen-widgets.js apps/app/src/home-screen-widgets.test.js apps/app/src/widget-actions.test.jsx apps/app/src/app.jsx apps/app/src/views/view-notes.jsx
git commit -m "feat(app): widget routes for new task/note, and tasks ticked on the widget become Done"
```

---

### Task 2: Widget visuals (layouts, colours, provider)

**Files:**
- Modify: `apps/app/android/app/src/main/res/layout/widget_list.xml`, `widget_compact.xml`, `drawable/widget_bg.xml`, `values/widget_colors.xml`, `values-night/widget_colors.xml`
- Create: `apps/app/android/app/src/main/res/drawable/widget_pill.xml`, `widget_add.xml`, `widget_dot.xml`
- Modify: `apps/app/android/app/src/main/java/com/knownexus/nexus/NexusWidgetProvider.java`, `TasksWidgetProvider.java`, `GitWidgetProvider.java`, `NotesWidgetProvider.java`, `LinksWidgetProvider.java`
- Create: `apps/app/android/app/src/main/java/com/knownexus/nexus/WidgetLayoutMath.java` (pure, no Android imports)
- Test: `apps/app/src/native-contract.test.js` (widget section), `apps/app/src/widget-layout-math.test.js` (create; runs the Java through `java` if present, else checks the source)

**Interfaces:**
- Produces:
  - `WidgetLayoutMath.rowDp(float sp) → int` (36/40/48 for 11/13/16), `rowsThatFit(int h, boolean header, boolean large, float sp, int maxRows, int items) → int`, `priorityLevel(String p) → int` (0 none, 1 low, 2 medium, 3 high), `priorityLabel(int level) → String`.
  - `NexusWidgetProvider.buildViews(Context, NexusWidgetProvider provider, WidgetConfig cfg, int w, int h) → RemoteViews` (static, package-visible; Task 4 previews with it).
  - Layout ids per row i (0..7): `widget_row{i}`, `widget_row{i}_div`, `widget_row{i}_check`, `widget_row{i}_t`, `widget_row{i}_dot`, `widget_row{i}_pill`, `widget_row{i}_m`; header `widget_title`, `widget_count`, `widget_failed`, `widget_add`; footer `widget_footer`, `widget_updated`, `widget_more`; compact `widget_big`, `widget_label`, `widget_sub`, `widget_add`.

- [ ] **Step 1: Failing tests**

Create `apps/app/src/widget-layout-math.test.js`:

```js
// The widgets' layout arithmetic lives in plain Java (WidgetLayoutMath.java, no Android classes) so it can be run here:
// compiled with the JDK when there is one, otherwise only its source is checked.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const SRC = path.resolve(import.meta.dirname, '../android/app/src/main/java/com/knownexus/nexus/WidgetLayoutMath.java')
const haveJava = (() => { try { execFileSync('javac', ['-version'], { stdio: 'ignore' }); return true } catch { return false } })()

function run(expr) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wlm-'))
  const pkg = path.join(dir, 'com', 'knownexus', 'nexus')
  fs.mkdirSync(pkg, { recursive: true })
  fs.copyFileSync(SRC, path.join(pkg, 'WidgetLayoutMath.java'))
  fs.writeFileSync(path.join(pkg, 'Probe.java'), `package com.knownexus.nexus;\npublic class Probe { public static void main(String[] a) { System.out.print(${expr}); } }\n`)
  execFileSync('javac', ['-d', dir, path.join(pkg, 'WidgetLayoutMath.java'), path.join(pkg, 'Probe.java')])
  const out = execFileSync('java', ['-cp', dir, 'com.knownexus.nexus.Probe']).toString()
  fs.rmSync(dir, { recursive: true, force: true })
  return out
}

describe.runIf(haveJava)('WidgetLayoutMath (compiled)', () => {
  it('row heights follow the text size', () => {
    expect(run('WidgetLayoutMath.rowDp(11f) + "," + WidgetLayoutMath.rowDp(13f) + "," + WidgetLayoutMath.rowDp(16f)')).toBe('36,40,48')
  })
  it('fits rows into the height less padding, header and footer, capped by the setting and the items', () => {
    // list 250x200, medium text, header: floor((200-24-40)/40) = 3
    expect(run('WidgetLayoutMath.rowsThatFit(200, true, false, 13f, 0, 8)')).toBe('3')
    // large 330x320 with footer: floor((320-24-40-28)/40) = 5; capped by maxRows 3 and by 2 items
    expect(run('WidgetLayoutMath.rowsThatFit(320, true, true, 13f, 0, 8)')).toBe('5')
    expect(run('WidgetLayoutMath.rowsThatFit(320, true, true, 13f, 3, 8)')).toBe('3')
    expect(run('WidgetLayoutMath.rowsThatFit(320, true, true, 13f, 0, 2)')).toBe('2')
    // no header: one more row
    expect(run('WidgetLayoutMath.rowsThatFit(200, false, false, 13f, 0, 8)')).toBe('4')
    // unknown height (older launchers): 5
    expect(run('WidgetLayoutMath.rowsThatFit(0, true, false, 13f, 0, 8)')).toBe('5')
  })
  it('maps planner priorities to three levels', () => {
    expect(run('WidgetLayoutMath.priorityLevel("1 - Critical") + "," + WidgetLayoutMath.priorityLevel("2 - High") + "," + WidgetLayoutMath.priorityLevel("3 - Medium") + "," + WidgetLayoutMath.priorityLevel("4 - Low") + "," + WidgetLayoutMath.priorityLevel("") + "," + WidgetLayoutMath.priorityLevel(null)')).toBe('3,3,2,1,0,0')
    expect(run('WidgetLayoutMath.priorityLabel(3) + "," + WidgetLayoutMath.priorityLabel(2) + "," + WidgetLayoutMath.priorityLabel(1) + "," + WidgetLayoutMath.priorityLabel(0)')).toBe('High,Medium,Low,')
  })
  it('hides the rest behind "+n more" from the total, not the items sent', () => {
    expect(run('WidgetLayoutMath.moreLabel(11, 3)')).toBe('+8 more')
    expect(run('WidgetLayoutMath.moreLabel(3, 3)')).toBe('Open ›')
  })
})

describe('WidgetLayoutMath (source)', () => {
  it('has no Android imports, so it can be compiled and tested off the device', () => {
    const src = fs.readFileSync(SRC, 'utf8')
    expect(src).not.toMatch(/^import android\./m)
  })
})
```

In `native-contract.test.js`'s `describe('Home-screen widgets can be read', …)`, replace the first test's colour check with:

```js
  it('draws its text opaque: Android reads a colour with no alpha byte as fully transparent', () => {
    // Text colours are named constants; each pair (night : day) is opaque.
    const names = ['text', 'muted', 'accent', 'danger', 'warning']
    for (const name of names) {
      const colours = java.match(new RegExp(`int ${name} = night \\? (0x[0-9A-Fa-f]+) : (0x[0-9A-Fa-f]+);`))?.slice(1)
      expect(colours, name).toHaveLength(2)
      for (const colour of colours) expect(colour, name).toMatch(/^0xFF[0-9A-F]{6}$/i)
    }
    const used = [...java.matchAll(/setTextColor\([^,]+,\s*([^)]+)\)/g)].map(m => m[1].trim())
    expect(used.length).toBeGreaterThan(0)
    expect(used.filter(c => !names.includes(c) && !/^(levelText|bgText)$/.test(c))).toEqual([])
  })

  it('declares every view id the provider sets, in the layouts', () => {
    const list = read('android', 'app', 'src', 'main', 'res', 'layout', 'widget_list.xml')
    const compact = read('android', 'app', 'src', 'main', 'res', 'layout', 'widget_compact.xml')
    const ids = new Set([...java.matchAll(/R\.id\.(widget_[a-z0-9_]+)/g)].map(m => m[1]))
    for (let i = 0; i < 8; i++) for (const s of ['', '_div', '_check', '_t', '_dot', '_pill', '_m']) ids.add(`widget_row${i}${s}`)
    for (const id of ids) expect(list.includes(`@+id/${id}"`) || compact.includes(`@+id/${id}"`), id).toBe(true)
    expect(read('android', 'app', 'src', 'main', 'res', 'drawable', 'widget_bg.xml')).toMatch(/android:radius="22dp"/)
  })
```

(Keep the background-alpha test as it is.)

- [ ] **Step 2: Run to verify failure**

Run: `cd apps/app && npx vitest run src/widget-layout-math.test.js src/native-contract.test.js`
Expected: FAIL (`WidgetLayoutMath.java` missing; colours `accent`/`danger`/`warning` not found; ids missing; radius 16dp)

- [ ] **Step 3: `WidgetLayoutMath.java`**

```java
package com.knownexus.nexus;

/** The widgets' layout arithmetic and labels, kept free of Android classes so it can be compiled and tested off the device. */
final class WidgetLayoutMath {
    private WidgetLayoutMath() { }

    /** A row's height in dp for the row text size: 36 / 40 / 48 for 11 / 13 / 16 sp. */
    static int rowDp(float sp) { return sp <= 11f ? 36 : sp >= 16f ? 48 : 40; }

    /** How many rows show: what fits under the header and over the footer, capped by the setting (0 = as many) and the items. */
    static int rowsThatFit(int h, boolean header, boolean large, float sp, int maxRows, int items) {
        int fit = h <= 0 ? 5 : Math.max(1, (h - 24 - (header ? 40 : 0) - (large ? 28 : 0)) / rowDp(sp));
        int cap = maxRows > 0 ? maxRows : 8;
        return Math.max(0, Math.min(Math.min(fit, cap), Math.min(items, 8)));
    }

    /** 3 high (Critical, High), 2 medium, 1 low, 0 none, from the planner's "1 - Critical" … "4 - Low". */
    static int priorityLevel(String p) {
        if (p == null) return 0;
        String s = p.toLowerCase();
        if (s.contains("critical") || s.contains("high")) return 3;
        if (s.contains("medium")) return 2;
        if (s.contains("low")) return 1;
        return 0;
    }

    static String priorityLabel(int level) { return level == 3 ? "High" : level == 2 ? "Medium" : level == 1 ? "Low" : ""; }

    /** The large tier's footer link: how many are not shown, or a way to open the view. */
    static String moreLabel(int total, int shown) { return total > shown ? "+" + (total - shown) + " more" : "Open ›"; }
}
```

- [ ] **Step 4: Resources**

`widget_bg.xml`: change `android:radius="16dp"` to `android:radius="22dp"`.

`values/widget_colors.xml` (add inside `<resources>`):

```xml
    <color name="widget_accent">#FF9A7E22</color>
    <color name="widget_accent_soft">#1F9A7E22</color>
    <color name="widget_danger">#FFA02617</color>
    <color name="widget_danger_soft">#1AA02617</color>
    <color name="widget_warning">#FFA85E10</color>
    <color name="widget_warning_soft">#1AA85E10</color>
    <color name="widget_low_soft">#1F5F6B7A</color>
    <color name="widget_divider">#141B1F24</color>
```

`values-night/widget_colors.xml`:

```xml
    <color name="widget_accent">#FFD9B85A</color>
    <color name="widget_accent_soft">#29D9B85A</color>
    <color name="widget_danger">#FFF8A090</color>
    <color name="widget_danger_soft">#24F8A090</color>
    <color name="widget_warning">#FFEEB056</color>
    <color name="widget_warning_soft">#24EEB056</color>
    <color name="widget_low_soft">#299AA5B4</color>
    <color name="widget_divider">#17E8ECF1</color>
```

`drawable/widget_pill.xml` (tinted per use with `setInt(id, "setColorFilter", …)` is not available on TextView backgrounds in RemoteViews, so the pill/chip backgrounds use `setInt(id, "setBackgroundColor", soft)` on an inner view; the shape gives the radius):

```xml
<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
    <solid android:color="#00000000" />
    <corners android:radius="999dp" />
</shape>
```

`drawable/widget_add.xml`:

```xml
<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="oval">
    <solid android:color="@color/widget_accent_soft" />
</shape>
```

`drawable/widget_dot.xml`:

```xml
<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="oval">
    <solid android:color="#FFFFFFFF" />
    <size android:width="8dp" android:height="8dp" />
</shape>
```

(The dot is white and tinted with `setInt(dotId, "setColorFilter", level colour)` — it is an `ImageView`, where `setColorFilter` works.)

- [ ] **Step 5: Layouts**

`widget_compact.xml`:

```xml
<?xml version="1.0" encoding="utf-8"?>
<FrameLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:id="@+id/widget_root" android:layout_width="match_parent" android:layout_height="match_parent">
    <ImageView android:id="@+id/widget_bg" android:layout_width="match_parent" android:layout_height="match_parent"
        android:scaleType="fitXY" android:src="@drawable/widget_bg" />
    <LinearLayout android:layout_width="match_parent" android:layout_height="match_parent"
        android:orientation="horizontal" android:gravity="center_vertical"
        android:paddingStart="16dp" android:paddingEnd="12dp" android:paddingTop="10dp" android:paddingBottom="10dp">
        <LinearLayout android:layout_width="0dp" android:layout_height="wrap_content" android:layout_weight="1" android:orientation="vertical">
            <TextView android:id="@+id/widget_big" android:layout_width="wrap_content" android:layout_height="wrap_content"
                android:textStyle="bold" android:maxLines="1" android:includeFontPadding="false" android:letterSpacing="-0.02" />
            <TextView android:id="@+id/widget_label" android:layout_width="wrap_content" android:layout_height="wrap_content"
                android:layout_marginTop="3dp" android:maxLines="1" android:ellipsize="end" />
            <TextView android:id="@+id/widget_sub" android:layout_width="wrap_content" android:layout_height="wrap_content"
                android:textStyle="bold" android:maxLines="1" android:visibility="gone" />
            <TextView android:id="@+id/widget_title" android:layout_width="wrap_content" android:layout_height="wrap_content" android:visibility="gone" />
        </LinearLayout>
        <TextView android:id="@+id/widget_add" android:layout_width="36dp" android:layout_height="36dp" android:layout_marginStart="8dp"
            android:background="@drawable/widget_add" android:gravity="center" android:text="+" android:textSize="22sp" android:visibility="gone" />
    </LinearLayout>
</FrameLayout>
```

`widget_list.xml`: root `FrameLayout` + `widget_bg` as today; content column with `android:paddingStart="14dp" android:paddingEnd="14dp" android:paddingTop="12dp" android:paddingBottom="12dp"`:

```xml
        <LinearLayout android:id="@+id/widget_header" android:layout_width="match_parent" android:layout_height="36dp"
            android:layout_marginBottom="4dp" android:orientation="horizontal" android:gravity="center_vertical">
            <TextView android:id="@+id/widget_title" android:layout_width="wrap_content" android:layout_height="wrap_content" android:maxLines="1" android:fontFamily="sans-serif-medium" />
            <TextView android:id="@+id/widget_count" android:layout_width="wrap_content" android:layout_height="wrap_content" android:layout_marginStart="8dp" android:maxLines="1" />
            <TextView android:id="@+id/widget_failed" android:layout_width="wrap_content" android:layout_height="wrap_content" android:layout_marginStart="8dp"
                android:paddingStart="8dp" android:paddingEnd="8dp" android:paddingTop="2dp" android:paddingBottom="2dp" android:background="@drawable/widget_pill"
                android:fontFamily="sans-serif-medium" android:maxLines="1" android:visibility="gone" />
            <View android:layout_width="0dp" android:layout_height="1dp" android:layout_weight="1" />
            <TextView android:id="@+id/widget_add" android:layout_width="36dp" android:layout_height="36dp" android:background="@drawable/widget_add"
                android:gravity="center" android:text="+" android:textSize="22sp" android:visibility="gone" />
        </LinearLayout>
        <TextView android:id="@+id/widget_empty" android:layout_width="match_parent" android:layout_height="wrap_content" android:layout_marginTop="6dp" />
```

then 8 rows, each (shown here for row 0; repeat with `row1`…`row7`; row 0's divider stays `gone`):

```xml
        <View android:id="@+id/widget_row0_div" android:layout_width="match_parent" android:layout_height="1dp" android:background="@color/widget_divider" android:visibility="gone" />
        <LinearLayout android:id="@+id/widget_row0" android:layout_width="match_parent" android:layout_height="40dp"
            android:orientation="horizontal" android:gravity="center_vertical">
            <CheckBox android:id="@+id/widget_row0_check" android:layout_width="28dp" android:layout_height="28dp" android:layout_marginEnd="6dp" android:visibility="gone" />
            <TextView android:id="@+id/widget_row0_t" android:layout_width="0dp" android:layout_height="wrap_content" android:layout_weight="1" android:maxLines="1" android:ellipsize="end" />
            <ImageView android:id="@+id/widget_row0_dot" android:layout_width="8dp" android:layout_height="8dp" android:layout_marginStart="8dp" android:src="@drawable/widget_dot" android:visibility="gone" />
            <TextView android:id="@+id/widget_row0_pill" android:layout_width="wrap_content" android:layout_height="wrap_content" android:layout_marginStart="8dp"
                android:paddingStart="8dp" android:paddingEnd="8dp" android:paddingTop="2dp" android:paddingBottom="2dp" android:background="@drawable/widget_pill"
                android:fontFamily="sans-serif-medium" android:maxLines="1" android:visibility="gone" />
            <TextView android:id="@+id/widget_row0_m" android:layout_width="wrap_content" android:layout_height="wrap_content" android:layout_marginStart="8dp" android:maxLines="1" android:visibility="gone" />
        </LinearLayout>
```

then a spacer (`<View android:layout_width="match_parent" android:layout_height="0dp" android:layout_weight="1" />`) and the footer:

```xml
        <LinearLayout android:id="@+id/widget_footer" android:layout_width="match_parent" android:layout_height="28dp"
            android:orientation="horizontal" android:gravity="bottom" android:visibility="gone">
            <TextView android:id="@+id/widget_updated" android:layout_width="0dp" android:layout_height="wrap_content" android:layout_weight="1" android:maxLines="1" />
            <TextView android:id="@+id/widget_more" android:layout_width="wrap_content" android:layout_height="wrap_content" android:fontFamily="sans-serif-medium" android:maxLines="1" />
        </LinearLayout>
```

Row heights are set from code (`setViewLayoutHeight`, API 31) where available; below 31 the 40dp in the layout stays.

- [ ] **Step 6: Provider**

In `NexusWidgetProvider.Content` add:

```java
        String label = "", labelOne = ""; // compact tile: "open tasks" / "open task"
        int total = 0;                     // everything there is (open tasks, open PRs, notes, links), for "+n more"
        int failed = 0;                    // Git: failed builds
        boolean addButton = false;         // Tasks, Notes: the + button
        final String[] ids = new String[ROWS];
        final int[] level = new int[ROWS]; // Tasks: priority level (WidgetLayoutMath)
        final boolean[] done = new boolean[ROWS];
```

and an overload `void add(String text, String meta, String link, String id, int level)` that also records `ids[used]` and `level[used]` (the existing `add` calls it with `null, 0`).

Rewrite `build(...)` as `static RemoteViews buildViews(Context context, NexusWidgetProvider p, WidgetConfig cfg, int w, int h)` (the instance `build` calls it with `this`), keeping today's snapshot read, `dark()`, opacity and `widget_bg` filter/alpha lines, and drawing:

```java
        int text = night ? 0xFFE8ECF1 : 0xFF1B1F24;
        int muted = night ? 0xFF9AA5B4 : 0xFF5F6B7A;
        int accent = night ? 0xFFD9B85A : 0xFF9A7E22;
        int danger = night ? 0xFFF8A090 : 0xFFA02617;
        int warning = night ? 0xFFEEB056 : 0xFFA85E10;
        int accentSoft = night ? 0x29D9B85A : 0x1F9A7E22;
        int dangerSoft = night ? 0x24F8A090 : 0x1AA02617;
        int warningSoft = night ? 0x24EEB056 : 0x1AA85E10;
        int lowSoft = night ? 0x299AA5B4 : 0x1F5F6B7A;
```

- Compact: `widget_big` = `c.big` (or "–"), `round(sp*2.3)` sp, `text`; `widget_label` = `"1".equals(c.big) ? c.labelOne : c.label`, `sp-1`, `text`; `widget_sub` visible for Git with `c.failed > 0`: `c.failed + " build failed"`, `sp-2`, `danger`; `widget_add` visible when `c.addButton`, text colour `accent`, click → `tap(context, kind() + "/new", 9)`.
- List/large header: `widget_title` `sp+3` `text`; `widget_count` `sp` `muted`; `widget_failed` visible for `c.failed > 0`: `c.failed + " failed"`, `sp-1`, colour `danger`, `setInt(R.id.widget_failed, "setBackgroundColor", dangerSoft)`; `widget_add` as in compact; header `GONE` when `!cfg.showHeader`.
- Rows: `show = WidgetLayoutMath.rowsThatFit(h, cfg.showHeader, tier == LARGE, sp, cfg.maxRows, c.used)`. For each shown row `i`: divider visible when `i > 0`; title `sp+1`, `text` (or `muted` when `c.done[i]`; strike-through via `setInt(ROW_T[i], "setPaintFlags", Paint.STRIKE_THRU_TEXT_FLAG | Paint.ANTI_ALIAS_FLAG)` when done, `Paint.ANTI_ALIAS_FLAG` otherwise); on API ≥ 31 `setViewLayoutHeight(ROW[i], WidgetLayoutMath.rowDp(sp), TypedValue.COMPLEX_UNIT_DIP)`. Tasks: `level = c.level[i]`, `int levelText = level == 3 ? danger : level == 2 ? warning : muted;`, `int bgText = level == 3 ? dangerSoft : level == 2 ? warningSoft : lowSoft;` — LIST tier: dot visible with `setInt(ROW_DOT[i], "setColorFilter", levelText)`; LARGE: pill visible with text `WidgetLayoutMath.priorityLabel(level)`, `sp-1`, colour `levelText`, `setInt(ROW_PILL[i], "setBackgroundColor", bgText)`. Links: `widget_row{i}_m` visible with the kind text (`c.meta[i]`), `sp-1`, `muted`. Other kinds: no trailing view.
- Footer (LARGE): visible; `widget_updated` = `"Updated " + time` (existing `updatedAt`), `sp-1`, `muted`; `widget_more` = `WidgetLayoutMath.moreLabel(c.total, show)`, `sp-1`, `accent`, click → `tap(context, kind(), 8)`.

Add the id arrays `ROW_DIV`, `ROW_CHECK`, `ROW_DOT`, `ROW_PILL` next to `ROW_T`/`ROW_M`, and `import android.graphics.Paint; import android.os.Build;`.

Providers:
- Tasks: `c.total = open; c.label = "open tasks"; c.labelOne = "open task"; c.addButton = true; c.count = open + " open";` rows `c.add(t.optString("title"), t.optString("priority"), null, t.optString("id"), WidgetLayoutMath.priorityLevel(t.optString("priority")))` (no "• " prefix).
- Git: `c.total = prs; c.failed = failed; c.label = "open PRs"; c.labelOne = "open PR"; c.count = prs + " PRs";`.
- Notes: `c.total = items.length(); c.label = "recent notes"; c.labelOne = "recent note"; c.addButton = true; c.count = items.length() + " recent";`.
- Links: `c.total = links.length(); c.label = "pinned links"; c.labelOne = "pinned link"; c.count = links.length() + " pinned";` each row's meta stays `l.optString("kind")`, which Task 1 made `folder` / `file` / `document`, and is shown at every tier.

- [ ] **Step 7: Run the tests**

Run: `cd apps/app && npx vitest run src/widget-layout-math.test.js src/native-contract.test.js`
Expected: PASS (the compiled block runs here: the JDK is installed)

- [ ] **Step 8: Commit**

```bash
git add apps/app/android/app/src/main/res apps/app/android/app/src/main/java/com/knownexus/nexus apps/app/src/widget-layout-math.test.js apps/app/src/native-contract.test.js
git commit -m "feat(android): redesigned home-screen widgets: taller rows, status colours, header, footer, compact tiles"
```

---

### Task 3: Tick a task done on the widget

**Files:**
- Modify: `TasksWidgetProvider.java` (broadcast handling), `NexusWidgetProvider.java` (checkbox wiring, done state, counts), `HomeWidgetsPlugin.java` (`takeDoneTasks`, event)
- Create: `apps/app/android/app/src/main/java/com/knownexus/nexus/DoneTasks.java` (pure set logic over a string; no Android imports)
- Modify: `AndroidManifest.xml` (Tasks receiver also receives `com.knownexus.nexus.TASK_DONE`)
- Test: `apps/app/src/widget-layout-math.test.js` (DoneTasks, compiled), `apps/app/src/native-contract.test.js`

**Interfaces:**
- Produces: `DoneTasks.toggle(String stored, String id, boolean checked) → String` (comma-free JSON array text), `DoneTasks.ids(String stored) → java.util.List<String>`; prefs key `nexus_widgets` / `doneTasks`; broadcast action `com.knownexus.nexus.TASK_DONE` with extras `id` and `android.widget.extra.CHECKED`; plugin method `takeDoneTasks → { ids: string[] }`, event `widgetTaskDone { ids }`.

- [ ] **Step 1: Failing tests**

Append to `widget-layout-math.test.js` (reuse `run`, adding `DoneTasks.java` to its compile list — change `run` to copy and compile every file in `['WidgetLayoutMath.java', 'DoneTasks.java']` that exists):

```js
describe.runIf(haveJava)('DoneTasks (compiled)', () => {
  it('adds a ticked task once, and removes it when unticked before the app takes it', () => {
    expect(run('DoneTasks.toggle(null, "t1", true)')).toBe('["t1"]')
    expect(run('DoneTasks.toggle("[\\"t1\\"]", "t1", true)')).toBe('["t1"]')
    expect(run('DoneTasks.toggle("[\\"t1\\",\\"t2\\"]", "t1", false)')).toBe('["t2"]')
    expect(run('DoneTasks.ids("not json").size()')).toBe('0')
    expect(run('DoneTasks.ids("[\\"a\\",\\"b\\"]").size()')).toBe('2')
  })
})
```

Note `DoneTasks` uses `org.json`, which is part of Android but not the JDK. To keep it compilable here, implement it without `org.json` (a tiny parser for an array of plain strings written by itself: ids are snapshot ids, which never contain `"` or `\`; anything else is dropped).

In `native-contract.test.js` widget section add:

```js
  it('wires the task checkbox only where RemoteViews support it, and lets the app take the ticks', () => {
    const tasks = fs.readFileSync(path.join(javaDir, 'TasksWidgetProvider.java'), 'utf8')
    const plugin = fs.readFileSync(path.join(javaDir, 'HomeWidgetsPlugin.java'), 'utf8')
    expect(java).toMatch(/Build\.VERSION\.SDK_INT >= Build\.VERSION_CODES\.S[\s\S]{0,400}setCompoundButtonChecked/)
    expect(java).toMatch(/RemoteViews\.RemoteResponse\.fromPendingIntent/)
    expect(tasks).toMatch(/TASK_DONE/)
    expect(plugin).toMatch(/@PluginMethod[\s\S]{0,80}public void takeDoneTasks/)
    expect(plugin).toMatch(/notifyListeners\("widgetTaskDone"/)
    expect(manifest).toMatch(/com\.knownexus\.nexus\.TASK_DONE/)
  })
```

- [ ] **Step 2: Run to verify failure**

Run: `cd apps/app && npx vitest run src/widget-layout-math.test.js src/native-contract.test.js`
Expected: FAIL (DoneTasks missing; no checkbox wiring; no plugin method)

- [ ] **Step 3: `DoneTasks.java`**

```java
package com.knownexus.nexus;

import java.util.ArrayList;
import java.util.List;

/** The task ids ticked on the Tasks widget and not yet taken by the app, kept as a JSON array of plain strings. */
final class DoneTasks {
    private DoneTasks() { }

    static List<String> ids(String stored) {
        List<String> out = new ArrayList<>();
        if (stored == null) return out;
        String s = stored.trim();
        if (!s.startsWith("[") || !s.endsWith("]")) return out;
        for (String part : s.substring(1, s.length() - 1).split(",")) {
            String p = part.trim();
            if (p.length() >= 2 && p.startsWith("\"") && p.endsWith("\"")) {
                String id = p.substring(1, p.length() - 1);
                if (!id.isEmpty() && id.indexOf('"') < 0 && id.indexOf('\\') < 0 && !out.contains(id)) out.add(id);
            }
        }
        return out;
    }

    static String write(List<String> ids) {
        StringBuilder b = new StringBuilder("[");
        for (int i = 0; i < ids.size(); i++) b.append(i == 0 ? "" : ",").append('"').append(ids.get(i)).append('"');
        return b.append(']').toString();
    }

    static String toggle(String stored, String id, boolean checked) {
        List<String> list = ids(stored);
        if (id != null && !id.isEmpty() && id.indexOf('"') < 0 && id.indexOf('\\') < 0) {
            if (checked && !list.contains(id)) list.add(id);
            if (!checked) list.remove(id);
        }
        return write(list);
    }
}
```

- [ ] **Step 4: Provider, receiver, plugin, manifest**

`NexusWidgetProvider`: add `static final String KEY_DONE = "doneTasks"; static final String ACTION_TASK_DONE = "com.knownexus.nexus.TASK_DONE";`. In `buildViews`, for Tasks (`p.kind().equals("tasks")`) read `DoneTasks.ids(prefs.getString(KEY_DONE, null))`; mark `c.done[i]` for those ids; subtract the pending count from the open count shown (`c.total`, `c.big`, `c.count`). On API ≥ 31, for each shown Tasks row:

```java
            if (isTasks && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && c.ids[i] != null) {
                v.setViewVisibility(ROW_CHECK[i], View.VISIBLE);
                v.setCompoundButtonChecked(ROW_CHECK[i], c.done[i]);
                Intent fill = new Intent().putExtra("id", c.ids[i]);
                v.setOnCheckedChangeResponse(ROW_CHECK[i], RemoteViews.RemoteResponse.fromFillInIntent(fill));
            } else {
                v.setViewVisibility(ROW_CHECK[i], View.GONE);
            }
```

and once per Tasks widget on API ≥ 31 the template the fill-ins merge into:

```java
            Intent done = new Intent(context, TasksWidgetProvider.class).setAction(ACTION_TASK_DONE);
            PendingIntent template = PendingIntent.getBroadcast(context, 7, done, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE);
            v.setPendingIntentTemplate(R.id.widget_root, template);
```

`TasksWidgetProvider`:

```java
    @Override
    public void onReceive(Context context, Intent intent) {
        if (ACTION_TASK_DONE.equals(intent.getAction())) {
            String id = intent.getStringExtra("id");
            boolean checked = intent.getBooleanExtra("android.widget.extra.CHECKED", true);
            SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            prefs.edit().putString(KEY_DONE, DoneTasks.toggle(prefs.getString(KEY_DONE, null), id, checked)).apply();
            HomeWidgetsPlugin.taskDone(id, checked); // tells the app at once when it is running
            refreshAll(context);
            return;
        }
        super.onReceive(context, intent);
    }
```

`HomeWidgetsPlugin`:

```java
    private static HomeWidgetsPlugin running;

    @Override public void load() { running = this; }

    /** A task was ticked (or unticked) on the widget; the app, when open, hears it at once. */
    static void taskDone(String id, boolean checked) {
        HomeWidgetsPlugin p = running;
        if (p == null || !checked || id == null) return;
        JSObject e = new JSObject();
        e.put("ids", new JSArray(java.util.Collections.singletonList(id)));
        p.notifyListeners("widgetTaskDone", e);
    }

    /** The task ids ticked on the widget since the last call; they are forgotten once given. */
    @PluginMethod
    public void takeDoneTasks(PluginCall call) {
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences(NexusWidgetProvider.PREFS, Context.MODE_PRIVATE);
        java.util.List<String> ids = DoneTasks.ids(prefs.getString(NexusWidgetProvider.KEY_DONE, null));
        prefs.edit().remove(NexusWidgetProvider.KEY_DONE).apply();
        JSObject r = new JSObject();
        r.put("ids", new JSArray(ids));
        call.resolve(r);
    }
```

(Imports: `com.getcapacitor.JSArray`, `com.getcapacitor.JSObject`, `android.content.SharedPreferences`.) The event fires on tick; the take on start/resume covers a closed app; ids reaching the app twice are harmless (`applyDoneTasks` skips tasks already Done).

`AndroidManifest.xml`, in the `.TasksWidgetProvider` receiver's intent-filter add `<action android:name="com.knownexus.nexus.TASK_DONE" />`.

- [ ] **Step 5: Run the tests**

Run: `cd apps/app && npx vitest run src/widget-layout-math.test.js src/native-contract.test.js`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add apps/app/android/app/src/main apps/app/src/widget-layout-math.test.js apps/app/src/native-contract.test.js
git commit -m "feat(android): tick a task done on the Tasks widget (Android 12+); the app takes the ticks"
```

---

### Task 4: Full-screen widget settings with a live preview

**Files:**
- Create: `apps/app/android/app/src/main/res/layout/widget_config.xml`, `res/drawable/config_card.xml`, `config_segment_track.xml`, `config_segment_on.xml`, `config_button.xml`, `config_preview.xml`, `res/values/styles_widget_config.xml`
- Modify: `WidgetConfigActivity.java`, `AndroidManifest.xml` (activity theme)
- Test: `apps/app/src/native-contract.test.js`

**Interfaces:**
- Consumes: Task 2 `NexusWidgetProvider.buildViews(Context, NexusWidgetProvider, WidgetConfig, int w, int h)`.
- Produces: activity UI only.

- [ ] **Step 1: Failing test**

```js
  it('settings are a full-screen screen with a live preview built by the widget code', () => {
    const activity = fs.readFileSync(path.join(javaDir, 'WidgetConfigActivity.java'), 'utf8')
    const layout = read('android', 'app', 'src', 'main', 'res', 'layout', 'widget_config.xml')
    expect(manifest).not.toMatch(/WidgetConfigActivity"[^>]*Theme\.Material\.Light\.Dialog/)
    expect(activity).toMatch(/setContentView\(R\.layout\.widget_config\)/)
    expect(activity).toMatch(/NexusWidgetProvider\.buildViews\(/)
    expect(activity).toMatch(/\.apply\(this, preview\)/)
    for (const id of ['config_cancel', 'config_title', 'config_preview', 'config_theme', 'config_opacity', 'config_opacity_value', 'config_text', 'config_rows', 'config_header', 'config_save']) {
      expect(layout, id).toContain(`@+id/${id}"`)
    }
    for (const copy of ['Cancel', 'Appearance', 'Content', 'Title and count', 'Hide to fit one more row', 'PREVIEW · RESIZE ON HOME SCREEN FOR MORE ROWS']) {
      expect(layout + activity, copy).toContain(copy)
    }
  })
```

- [ ] **Step 2: Run to verify failure**

Run: `cd apps/app && npx vitest run src/native-contract.test.js`
Expected: FAIL (no layout; dialog theme still in the manifest)

- [ ] **Step 3: Resources**

`values/styles_widget_config.xml`:

```xml
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="WidgetConfigTheme" parent="@android:style/Theme.Material.Light.NoActionBar">
        <item name="android:windowBackground">@color/config_bg</item>
        <item name="android:statusBarColor">@color/config_bg</item>
        <item name="android:windowLightStatusBar">true</item>
        <item name="android:colorAccent">@color/config_accent</item>
    </style>
    <color name="config_bg">#FFF4F1E8</color>
    <color name="config_text">#FF2C2618</color>
    <color name="config_muted">#FF76705E</color>
    <color name="config_surface">#FFFBF8EE</color>
    <color name="config_border">#FFC9BD9C</color>
    <color name="config_track">#FFEBE5D4</color>
    <color name="config_accent">#FF9A7E22</color>
    <color name="config_accent_fg">#FFFBF8EE</color>
</resources>
```

`drawable/config_card.xml` (surface, 1dp border, 12dp radius); `config_segment_track.xml` (track `#EBE5D4`, 10dp radius); `config_segment_on.xml` (`#FBF8EE`, 8dp radius); `config_button.xml` (accent, 12dp radius); `config_preview.xml` (neutral `#FFD9D4C5`, 20dp radius) — each a `<shape>` with `<solid>`, `<corners>` and, for the card, `<stroke android:width="1dp" android:color="@color/config_border"/>`.

- [ ] **Step 4: `widget_config.xml`**

A vertical root: app bar (56dp; `Button` `config_cancel` "Cancel" 14sp medium muted, borderless; `TextView` `config_title` 15sp bold centred); `FrameLayout` `config_preview` (16dp side margins, 248dp tall, `@drawable/config_preview`) holding a centred `FrameLayout` `config_preview_host` (250×200dp) and a bottom-centre caption `TextView` 10sp monospace "PREVIEW · RESIZE ON HOME SCREEN FOR MORE ROWS"; a `ScrollView` (weight 1, padding 20/16/16dp) with:
- label `TextView` "APPEARANCE" (10.5sp bold, muted, letterSpacing 0.06, 4dp side inset, 8dp below), card (`@drawable/config_card`, 14dp padding) with three rows, each `[label 84dp wide, 13.5sp medium][control]`: "Theme" → `LinearLayout` `config_theme` (segment track, 3dp padding, holding three 34dp `TextView` segments "System"/"Light"/"Dark"); "Background" → `SeekBar` `config_opacity` (max 16, steps of 5 from 20) + `TextView` `config_opacity_value` (12sp monospace muted, 40dp wide); "Text size" → `LinearLayout` `config_text` with three segments "Aa" at 12/14/17sp (content descriptions Small/Medium/Large);
- label "CONTENT", card with "Rows" → `LinearLayout` `config_rows` segments "Fit"/"3"/"5"/"8", and a row `[column: "Title and count" 13.5sp medium + "Hide to fit one more row" 12sp muted][Switch config_header]` (min 40dp tall);
- bottom bar (1dp top border `#EBE5D4`, padding 12/16/24dp) with `Button` `config_save` (48dp, `@drawable/config_button`, `#FBF8EE` 15sp bold).

- [ ] **Step 5: `WidgetConfigActivity`**

Keep `widgetId`, `config`, the `RESULT_CANCELED` start and `finishWithResult()`. Replace the code-built UI:

```java
    private FrameLayout preview;
    private NexusWidgetProvider provider;
    private boolean reconfigure;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        setResult(RESULT_CANCELED);
        // (read widgetId as today; finish when invalid)
        config = WidgetConfig.load(this, widgetId);
        AppWidgetProviderInfo info = AppWidgetManager.getInstance(this).getAppWidgetInfo(widgetId);
        provider = providerFor(info);
        reconfigure = getSharedPreferences(WidgetConfig.PREFS, MODE_PRIVATE).contains(widgetId + ".theme");
        setContentView(R.layout.widget_config);
        preview = findViewById(R.id.config_preview_host);
        ((TextView) findViewById(R.id.config_title)).setText(provider.title(this) + " widget");
        findViewById(R.id.config_cancel).setOnClickListener(v -> finish());
        Button save = findViewById(R.id.config_save);
        save.setText(reconfigure ? "Save" : "Add widget");
        save.setOnClickListener(v -> finishWithResult());
        segments(R.id.config_theme, new Object[] { WidgetConfig.THEME_SYSTEM, WidgetConfig.THEME_LIGHT, WidgetConfig.THEME_DARK }, config.theme, v -> config.theme = (String) v);
        segments(R.id.config_text, new Object[] { WidgetConfig.TEXT_SMALL, WidgetConfig.TEXT_MEDIUM, WidgetConfig.TEXT_LARGE }, config.textSize, v -> config.textSize = (Integer) v);
        segments(R.id.config_rows, new Object[] { 0, 3, 5, 8 }, config.maxRows, v -> config.maxRows = (Integer) v);
        SeekBar opacity = findViewById(R.id.config_opacity);
        opacity.setMax(16);
        opacity.setProgress((config.opacity - 20) / 5);
        opacity.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override public void onProgressChanged(SeekBar s, int p, boolean fromUser) { config.opacity = 20 + p * 5; render(); }
            @Override public void onStartTrackingTouch(SeekBar s) { }
            @Override public void onStopTrackingTouch(SeekBar s) { }
        });
        Switch header = findViewById(R.id.config_header);
        header.setChecked(config.showHeader);
        header.setOnCheckedChangeListener((b, on) -> { config.showHeader = on; render(); });
        render();
    }

    /** Re-draws the widget, as the provider does, into the preview at the list size. */
    private void render() {
        ((TextView) findViewById(R.id.config_opacity_value)).setText(config.opacity + "%");
        RemoteViews views = NexusWidgetProvider.buildViews(this, provider, config, 250, 200);
        preview.removeAllViews();
        preview.addView(views.apply(this, preview));
    }

    private static NexusWidgetProvider providerFor(AppWidgetProviderInfo info) {
        String cls = info == null ? "" : info.provider.getClassName();
        if (cls.endsWith("NotesWidgetProvider")) return new NotesWidgetProvider();
        if (cls.endsWith("GitWidgetProvider")) return new GitWidgetProvider();
        if (cls.endsWith("LinksWidgetProvider")) return new LinksWidgetProvider();
        return new TasksWidgetProvider();
    }

    private interface Pick { void on(Object value); }

    /** A segmented control: the child TextViews of `group` in order, one per value; the chosen one is highlighted. */
    private void segments(int group, Object[] values, Object current, Pick pick) {
        LinearLayout g = findViewById(group);
        for (int i = 0; i < g.getChildCount() && i < values.length; i++) {
            TextView seg = (TextView) g.getChildAt(i);
            final Object value = values[i];
            seg.setOnClickListener(v -> { pick.on(value); highlight(g, values, value); render(); });
        }
        highlight(g, values, current);
    }

    private void highlight(LinearLayout g, Object[] values, Object chosen) {
        for (int i = 0; i < g.getChildCount() && i < values.length; i++) {
            TextView seg = (TextView) g.getChildAt(i);
            boolean on = values[i].equals(chosen);
            seg.setBackgroundResource(on ? R.drawable.config_segment_on : 0);
            seg.setTextColor(on ? 0xFF2C2618 : 0xFF76705E);
            seg.setTypeface(Typeface.create(Typeface.DEFAULT, on ? Typeface.BOLD : Typeface.NORMAL));
            seg.setElevation(on ? 2f : 0f);
        }
    }
```

(`title(Context)` is package-visible on the providers already.) Manifest: `.WidgetConfigActivity` theme → `@style/WidgetConfigTheme`.

- [ ] **Step 6: Run the tests**

Run: `cd apps/app && npx vitest run`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add apps/app/android/app/src/main apps/app/src/native-contract.test.js
git commit -m "feat(android): full-screen widget settings with a live preview"
```

---

### Task 5: Verify in CI and on a device

- [ ] **Step 1: All JS suites**

Run: `cd apps/app && npx vitest run`, `cd packages/core && npx vitest run`, `cd packages/ui && npx vitest run`, `cd apps/desktop && npx vitest run` (logging guard). Expected: PASS.

- [ ] **Step 2: Push the branch and open the PR, then watch "Android debug APK"**

The PR (when the user asks for it) runs the workflow `android-apk.yml`. Expected: the APK builds. A Java compile error there is fixed with the smallest change and, where the error is in logic, a test first.

- [ ] **Step 3: Device check (the user)**

Install the debug APK from the workflow's artifact: each widget at compact, list and large size, light and dark; tick a task on Android 12+ (count drops; the task is Done in the app); + on Tasks and Notes; the settings screen, its controls and the preview; Save / Add widget / Cancel.
