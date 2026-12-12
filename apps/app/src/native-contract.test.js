// Things that stop the app launching or the native bridge working, and that no JavaScript test
// would otherwise notice: the Android project, the Capacitor config and the Java plugin have to
// agree with each other and with the web code that calls them.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const APP = path.resolve(import.meta.dirname, '..')
const ANDROID = path.join(APP, 'android')
const read = (...p) => fs.readFileSync(path.join(APP, ...p), 'utf8')
const pkg = JSON.parse(read('package.json'))

const manifest = read('android', 'app', 'src', 'main', 'AndroidManifest.xml')
const gradle = read('android', 'app', 'build.gradle')
const namespace = gradle.match(/namespace\s*=?\s*"([^"]+)"/)[1]
const javaDir = path.join(ANDROID, 'app', 'src', 'main', 'java', ...namespace.split('.'))
const pluginJava = fs.readFileSync(path.join(javaDir, 'SafFolderPlugin.java'), 'utf8')
const mainActivity = fs.readFileSync(path.join(javaDir, 'MainActivity.java'), 'utf8')

describe('Android project', () => {
  it('has the launcher activity in the app namespace', () => {
    // The manifest says ".MainActivity", which Android resolves against the namespace; a class in
    // any other package fails at launch with ClassNotFoundException.
    expect(manifest).toMatch(/android:name="\.MainActivity"/)
    expect(mainActivity).toMatch(new RegExp(`^package ${namespace.replace(/\./g, '\\.')};`, 'm'))
    expect(mainActivity).toMatch(/extends BridgeActivity/)
  })

  it('uses one application id everywhere', () => {
    expect(gradle).toMatch(new RegExp(`applicationId\\s*=?\\s*"${namespace.replace(/\./g, '\\.')}"`))
    expect(JSON.parse(read('capacitor.config.json')).appId).toBe(namespace)
  })

  it('declares the launcher intent, the network permission and the OAuth deep link', () => {
    expect(manifest).toContain('android.intent.action.MAIN')
    expect(manifest).toContain('android.intent.category.LAUNCHER')
    expect(manifest).toContain('android.permission.INTERNET')
    expect(manifest).toMatch(/android:scheme="nexusmd"[^>]*android:host="oauth"/)
    // Android 12+ refuses to install an app whose intent-filter activity does not say exported.
    expect(manifest).toMatch(/android:exported="true"/)
  })

  it('serves the web build Capacitor copies in', () => {
    const cfg = JSON.parse(read('capacitor.config.json'))
    const vite = read('vite.config.js')
    expect(vite).toContain(`outDir: '${cfg.webDir}'`)
  })

  it('only configures signing when keystore.properties exists', () => {
    // An unguarded file(keystoreProperties['storeFile']) throws while Gradle configures, which
    // breaks every build (debug and CI included) on a machine without the keystore.
    const signing = gradle.slice(gradle.indexOf('signingConfigs'), gradle.indexOf('buildTypes'))
    expect(signing).toContain('keystorePropertiesFile.exists()')
    const release = gradle.slice(gradle.indexOf('buildTypes'))
    expect(release).toMatch(/if \(keystorePropertiesFile\.exists\(\)\) \{\s*signingConfig signingConfigs\.release/)
  })

  it('has an executable Gradle wrapper in git', () => {
    // Without the executable bit, ./gradlew fails with "Permission denied" on Linux and macOS (CI).
    let line
    try {
      line = execFileSync('git', ['ls-files', '-s', 'android/gradlew'], { cwd: APP, encoding: 'utf8' }).trim()
    } catch { return } // not a git checkout (a source tarball)
    if (line) expect(line.startsWith('100755')).toBe(true)
  })
})

describe('Capacitor versions', () => {
  const major = v => Number(String(v).replace(/^[^\d]*/, '').split('.')[0])
  const all = { ...pkg.dependencies, ...pkg.devDependencies }

  it('uses one major for core, android and the CLI', () => {
    expect(new Set([all['@capacitor/core'], all['@capacitor/android'], all['@capacitor/cli']].map(major)).size).toBe(1)
  })

  it('uses plugins of that major', () => {
    const core = major(all['@capacitor/core'])
    for (const [name, v] of Object.entries(all)) if (name.startsWith('@capacitor/') && name !== '@capacitor/cli') expect([name, major(v)]).toEqual([name, core])
  })
})

describe('SafFolder plugin: Java and JavaScript agree', () => {
  const js = read('src', 'adapters', 'editor-saf.js')
  const javaName = pluginJava.match(/@CapacitorPlugin\(\s*name\s*=\s*"([^"]+)"/)[1]
  const javaMethods = [...pluginJava.matchAll(/@PluginMethod[^\n]*\n\s*public void (\w+)\(PluginCall/g)].map(m => m[1])

  it('registers under the name the JavaScript asks for', () => {
    expect(js).toContain(`registerPlugin('${javaName}')`)
  })

  it('implements every method the JavaScript calls', () => {
    const called = [...new Set([...js.matchAll(/\bplugin\.(\w+)\(/g)].map(m => m[1]))]
    expect(called.length).toBeGreaterThan(0)
    for (const m of called) expect(javaMethods).toContain(m)
  })

  it('is registered by the activity before the bridge starts', () => {
    const registerAt = mainActivity.indexOf('registerPlugin(SafFolderPlugin.class)')
    expect(registerAt).toBeGreaterThan(-1)
    // Local plugins have to be registered before super.onCreate builds the bridge.
    expect(registerAt).toBeLessThan(mainActivity.search(/^\s*super\.onCreate\(/m))
  })

  it('reads the keys the JavaScript sends', () => {
    for (const key of ['tree', 'path', 'text']) expect(pluginJava).toContain(`"${key}"`)
    for (const key of ['uri', 'name', 'cancelled']) expect(pluginJava).toContain(`"${key}"`)
  })
})

describe('ArtifactDownload plugin: Java and JavaScript agree', () => {
  const java = fs.readFileSync(path.join(javaDir, 'ArtifactDownloadPlugin.java'), 'utf8')
  const js = read('src', 'build-artifacts.js')
  const name = java.match(/@CapacitorPlugin\(\s*name\s*=\s*"([^"]+)"/)[1]
  const methods = [...java.matchAll(/@PluginMethod[^\n]*\n\s*public void (\w+)\(PluginCall/g)].map(m => m[1])

  it('registers under the name the JavaScript asks for and implements what it calls', () => {
    expect(js).toContain(`registerPlugin('${name}')`)
    for (const m of new Set([...js.matchAll(/\bplugin\.(\w+)\(/g)].map(x => x[1]))) expect(methods).toContain(m)
  })

  it('is registered by the activity before the bridge starts', () => {
    const at = mainActivity.indexOf('registerPlugin(ArtifactDownloadPlugin.class)')
    expect(at).toBeGreaterThan(-1)
    expect(at).toBeLessThan(mainActivity.search(/^\s*super\.onCreate\(/m))
  })

  it('reads the keys the JavaScript sends and only talks to the two API hosts', () => {
    for (const key of ['url', 'filename', 'headers', 'cancelled', 'bytes']) expect(java).toContain(`"${key}"`)
    expect(java).toContain('"dev.azure.com"')
    expect(java).toContain('"api.github.com"')
  })
})

describe('Google sign-in redirect', () => {
  const oauth = read('src', 'google-oauth.js')
  const scheme = oauth.match(/REDIRECT_SCHEME = '([^']+)'/)[1]

  it('uses the app id as the redirect scheme and the manifest opens the app for it', () => {
    // Google requires an Android client's custom scheme to be the package name.
    expect(scheme).toBe(namespace)
    expect(manifest).toContain(`<data android:scheme="${scheme}" />`)
  })
})

describe('Opening text files with the app', () => {
  const java = fs.readFileSync(path.join(javaDir, 'OpenedFilePlugin.java'), 'utf8')
  const js = read('src', 'opened-file.js')
  const name = java.match(/@CapacitorPlugin\(\s*name\s*=\s*"([^"]+)"/)[1]
  const methods = [...java.matchAll(/@PluginMethod[^\n]*\n\s*public void (\w+)\(PluginCall/g)].map(m => m[1])
  const activity = manifest.slice(manifest.indexOf('<activity'), manifest.indexOf('</activity>'))
  const filters = [...activity.matchAll(/<intent-filter>([\s\S]*?)<\/intent-filter>/g)].map(m => m[1])
  const forFiles = filters.filter(f => /android:mimeType=/.test(f) || /pathPattern/.test(f))

  it('is offered for any text type, when opened (View) and when shared (Send)', () => {
    const text = forFiles.filter(f => /android:mimeType="text\/\*"/.test(f))
    expect(text.some(f => f.includes('android.intent.action.VIEW'))).toBe(true)
    expect(text.some(f => f.includes('android.intent.action.SEND'))).toBe(true)
  })

  it('is offered for the data formats that are text but not text/*', () => {
    const all = forFiles.join('')
    for (const type of ['application/json', 'application/xml', 'application/javascript', 'application/x-yaml', 'application/x-sh', 'application/sql']) expect(all).toContain('android:mimeType="' + type + '"')
  })

  it('is offered for a text file a file manager calls a generic file, by its name', () => {
    const generic = forFiles.filter(f => /application\/octet-stream/.test(f))
    expect(generic.length).toBeGreaterThan(0)
    // Android reads the escape before the pattern does, so the XML doubles it: two backslashes then md is the pattern for a literal dot then md.
    for (const ext of ['md', 'markdown', 'txt', 'log', 'json', 'csv', 'yml', 'yaml', 'xml', 'ini', 'toml', 'conf',
      'cs', 'csx', 'js', 'mjs', 'jsx', 'ts', 'tsx', 'html', 'htm', 'css', 'scss', 'less', 'py', 'java', 'c', 'h', 'cpp', 'hpp', 'go', 'rs', 'php', 'rb', 'sh', 'sql', 'ps1', 'cfg', 'properties']) {
      expect(generic.join('')).toContain('android:pathPattern=".*\\\\.' + ext + '"')
    }
  })

  it('every file filter can be picked from a chooser, and only takes content:// addresses', () => {
    for (const f of forFiles) {
      expect(f).toContain('android.intent.category.DEFAULT')
      expect(f).not.toContain('android.intent.category.BROWSABLE') // a web page cannot start it
      if (f.includes('android.intent.action.VIEW')) expect(f).toMatch(/android:scheme="content"/)
      expect(f).not.toMatch(/android:scheme="file"/)
    }
  })

  it('leaves the sign-in redirects as they were', () => {
    expect(activity).toMatch(/android:scheme="nexusmd"[^>]*android:host="oauth"/)
    expect(activity).toMatch(/android:scheme="com\.knownexus\.nexus"/)
  })

  it('registers under the name the JavaScript asks for and implements what it calls', () => {
    expect(js).toContain(`registerPlugin('${name}')`)
    const called = [...new Set([...js.matchAll(/\bplugin\.(\w+)\(/g)].map(x => x[1]))]
    for (const m of called.filter(c => c !== 'addListener')) expect(methods).toContain(m)
  })

  it('tells the page with the event the JavaScript listens for', () => {
    expect(js).toContain("'fileOpened'")
    expect(java).toContain('"fileOpened"')
    for (const key of ['name', 'text', 'error']) expect(java).toContain(`"${key}"`)
  })

  it('is registered by the activity before the bridge starts', () => {
    const at = mainActivity.indexOf('registerPlugin(OpenedFilePlugin.class)')
    expect(at).toBeGreaterThan(-1)
    expect(at).toBeLessThan(mainActivity.search(/^\s*super\.onCreate\(/m))
  })

  it('reads only content:// addresses, never the app\'s own file provider, and caps the size', () => {
    expect(java).toContain('SCHEME_CONTENT')
    expect(java).not.toMatch(/SCHEME_FILE/)
    expect(java).toContain('resolveContentProvider')
    expect(java).toMatch(/MAX_BYTES\s*=\s*2 \* 1024 \* 1024/)
  })
})

describe('Opening files cannot be turned on the app\'s own files', () => {
  const java = fs.readFileSync(path.join(javaDir, 'OpenedFilePlugin.java'), 'utf8')
  const paths = read('android', 'app', 'src', 'main', 'res', 'xml', 'file_paths.xml')
  const updater = fs.readFileSync(path.join(javaDir, 'AppUpdatePlugin.java'), 'utf8')

  it('works out which app owns a content address instead of trusting its text', () => {
    // content://10@com.knownexus.nexus.fileprovider/... names our own provider but is not equal to its authority.
    expect(java).toContain('resolveContentProvider')
    expect(java).toMatch(/getAuthority\(\)[\s\S]{0,200}contains\("@"\)|contains\("@"\)[\s\S]{0,200}getAuthority\(\)/)
    expect(java).toMatch(/\.packageName\.equals\(getContext\(\)\.getPackageName\(\)\)/)
  })

  it('shares only the folder the updater puts its download in', () => {
    const folder = updater.match(/new File\(ctx\.getCacheDir\(\), "([^"]+)"\)/)[1]
    expect(paths).toMatch(new RegExp(`<cache-path[^>]*path="${folder}/?"`))
    expect(paths).not.toMatch(/path="\.?"/)          // not the whole cache
    expect(paths).not.toContain('<external-path')    // not shared storage
    expect(paths).not.toContain('<files-path')
  })
})

describe('Opening text files: only text is taken, and its type is passed on', () => {
  const java = fs.readFileSync(path.join(javaDir, 'OpenedFilePlugin.java'), 'utf8')
  const js = read('src', 'opened-file.js')

  it('refuses a file with a zero byte or that is not UTF-8, rather than showing garbage', () => {
    expect(java).toMatch(/b == 0/)
    expect(java).toContain('CodingErrorAction.REPORT')
    expect(java).toContain('"Only text files can be opened."')
  })

  it('sends the type the JavaScript uses to tell Markdown from the rest', () => {
    expect(java).toContain('put("type"')
    expect(js).toContain('isMarkdownFile(file)')
  })
})

describe('Home-screen widgets can be read', () => {
  const java = fs.readFileSync(path.join(javaDir, 'NexusWidgetProvider.java'), 'utf8')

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
    expect(used.filter(c => !names.includes(c) && !/^(levelText|titleColor)$/.test(c))).toEqual([])
  })

  it('declares every view id the provider sets, in the layouts', () => {
    const list = read('android', 'app', 'src', 'main', 'res', 'layout', 'widget_list.xml')
    const compact = read('android', 'app', 'src', 'main', 'res', 'layout', 'widget_compact.xml')
    const v31 = read('android', 'app', 'src', 'main', 'res', 'layout-v31', 'widget_list.xml')
    const ids = new Set([...java.matchAll(/R\.id\.(widget_[a-z0-9_]+)/g)].map(m => m[1]))
    for (let i = 0; i < 8; i++) for (const s of ['', '_div', '_check', '_t', '_dot', '_pill', '_m']) ids.add(`widget_row${i}${s}`)
    for (const id of ids) expect(list.includes(`@+id/${id}"`) || compact.includes(`@+id/${id}"`) || v31.includes(`@+id/${id}"`), id).toBe(true)
    // The Android 12+ list has every id the base list has.
    for (const id of [...list.matchAll(/@\+id\/([a-z0-9_]+)"/g)].map(m => m[1])) expect(v31, id).toContain(`@+id/${id}"`)
    expect(read('android', 'app', 'src', 'main', 'res', 'drawable', 'widget_bg.xml')).toMatch(/android:radius="22dp"/)
  })

  it('wires the task checkbox only where RemoteViews support it, and lets the app take the ticks', () => {
    const tick = fs.readFileSync(path.join(javaDir, 'TaskTickReceiver.java'), 'utf8')
    const plugin = fs.readFileSync(path.join(javaDir, 'HomeWidgetsPlugin.java'), 'utf8')
    expect(java).toMatch(/Build\.VERSION\.SDK_INT >= Build\.VERSION_CODES\.S[\s\S]{0,2000}setCompoundButtonChecked/)
    expect(java).toMatch(/RemoteViews\.RemoteResponse\.fromPendingIntent/)
    expect(java).toMatch(/FLAG_MUTABLE/)
    expect(tick).toMatch(/ACTION_TASK_DONE\.equals\(intent\.getAction\(\)\)/)
    expect(tick).toMatch(/EXTRA_CHECKED/)
    // Ticks go to a receiver no other app can reach (the widget provider itself has to be exported).
    expect(java).toMatch(/new Intent\(context, TaskTickReceiver\.class\)/)
    expect(manifest).toMatch(/android:name="\.TaskTickReceiver" android:exported="false"/)
    expect(plugin).toMatch(/@PluginMethod\s+public void takeDoneTasks/)
    expect(plugin).toMatch(/notifyListeners\("widgetTaskDone"/)
    expect(manifest).not.toMatch(/com\.knownexus\.nexus\.TASK_DONE/)
  })

  it('queues what the Tasks widget changes and lets the app take it, ticks included', () => {
    const plugin = fs.readFileSync(path.join(javaDir, 'HomeWidgetsPlugin.java'), 'utf8')
    const queue = fs.readFileSync(path.join(javaDir, 'TaskActions.java'), 'utf8')
    expect(plugin).toMatch(/@PluginMethod\s+public void takeTaskActions/)
    expect(plugin).toMatch(/TaskActions\.take\(/)
    expect(plugin).toMatch(/@PluginMethod\s+public void takeDoneTasks/) // kept one release for an older page
    expect(queue).toMatch(/KEY_TASK_ACTIONS/)
    for (const op of ['"status"', '"add"', '"tempId"']) expect(queue).toContain(op)
  })

  it('filters the Tasks widget per widget, with the same filters and labels as the page side', async () => {
    const { TASK_FILTERS } = await import('./widget-task-filter.js')
    const filter = fs.readFileSync(path.join(javaDir, 'TaskFilter.java'), 'utf8')
    const config = fs.readFileSync(path.join(javaDir, 'WidgetConfig.java'), 'utf8')
    const activity = fs.readFileSync(path.join(javaDir, 'WidgetConfigActivity.java'), 'utf8')
    const provider = fs.readFileSync(path.join(javaDir, 'TasksWidgetProvider.java'), 'utf8')
    const layout = read('android', 'app', 'src', 'main', 'res', 'layout', 'widget_config.xml')
    for (const { id, label } of TASK_FILTERS) { expect(filter).toContain(`"${id}"`); expect(filter).toContain(`"${label}"`) }
    expect(config).toMatch(/id \+ "\.taskFilter"/)
    expect(layout).toMatch(/@\+id\/config_filter_row/)
    expect(activity).toMatch(/R\.id\.config_filter/)
    expect(provider).toMatch(/TaskFilter\.keep\(/)
    // The count drops by ticked tasks under the filter, also those past the rows drawn.
    expect(provider).toMatch(/c\.counted\.add\(/)
    expect(java).toMatch(/c\.counted\.contains\(/)
  })

  it('keeps the quick sheet above the keyboard (Android 15+ draws edge to edge, so adjustResize no longer moves it)', () => {
    const sheet = fs.readFileSync(path.join(javaDir, 'TaskSheetActivity.java'), 'utf8')
    expect(sheet).toMatch(/setOnApplyWindowInsetsListener/)
    expect(sheet).toMatch(/WindowInsets\.Type\.ime\(\)/)
    expect(sheet).toMatch(/WindowInsets\.Type\.navigationBars\(\)/)
  })

  it('opens a quick sheet over the home screen from a task row and from +', () => {
    const sheet = fs.readFileSync(path.join(javaDir, 'TaskSheetActivity.java'), 'utf8')
    const layout = read('android', 'app', 'src', 'main', 'res', 'layout', 'task_sheet.xml')
    // Not exported (only the widget's own PendingIntents open it), off the Recents list, translucent over the launcher.
    expect(manifest).toMatch(/android:name="\.TaskSheetActivity"[^>]*android:exported="false"/)
    expect(manifest).toMatch(/android:name="\.TaskSheetActivity"[^>]*android:excludeFromRecents="true"/)
    expect(manifest).toMatch(/android:name="\.TaskSheetActivity"[^>]*android:theme="@style\/TaskSheetTheme"/)
    expect(java).toMatch(/new Intent\(context, TaskSheetActivity\.class\)/)
    expect(java).toMatch(/TaskSheetActivity\.MODE_STATUS/)
    expect(java).toMatch(/TaskSheetActivity\.MODE_ADD/)
    // Extras are not part of a PendingIntent's identity: the task in the data keeps two widgets' rows apart.
    expect(java).toMatch(/intent\.setData\(Uri\.parse\("nexusmd:\/\/sheet\/" \+ mode/)
    // Changes go through the queue (and the snapshot), never straight into the page's data.
    expect(sheet).toMatch(/TaskActions\.addStatus\(/)
    expect(sheet).toMatch(/TaskActions\.addTask\(/)
    expect(sheet).toContain('nexusmd://widget/tasks/open?id=')
    expect(sheet).toContain('nexusmd://widget/tasks/new')
    for (const s of ['To Do', 'In Progress', 'Blocked', 'Deferred']) expect(sheet).toContain(`"${s}"`)
    for (const p of ['1 - Critical', '2 - High', '3 - Medium', '4 - Low']) expect(sheet).toContain(`"${p}"`)
    for (const text of ['New task', 'Add task', 'This week', 'Inbox', 'Today', 'Tomorrow', 'Pick date…', 'Open in NexusMD ›', 'More options in NexusMD ›', '✓ Done'])
      expect(layout + sheet).toContain(text)
  })

  it('lists every Capacitor plugin the app uses in the committed Gradle files (a build without cap sync still has them)', () => {
    const pkg = JSON.parse(read('package.json'))
    const settings = read('android', 'capacitor.settings.gradle')
    const build = read('android', 'app', 'capacitor.build.gradle')
    const plugins = Object.keys(pkg.dependencies || {}).filter(n => n.startsWith('@capacitor/') && !['@capacitor/core', '@capacitor/android', '@capacitor/cli'].includes(n))
    for (const name of plugins) {
      const id = ':capacitor-' + name.slice('@capacitor/'.length)
      expect(settings, name).toContain(`include '${id}'`)
      expect(build, name).toContain(`implementation project('${id}')`)
    }
  })

  it('settings are a full-screen screen with a live preview built by the widget code', () => {
    const activity = fs.readFileSync(path.join(javaDir, 'WidgetConfigActivity.java'), 'utf8')
    const layout = read('android', 'app', 'src', 'main', 'res', 'layout', 'widget_config.xml')
    expect(manifest).not.toMatch(/WidgetConfigActivity"[^>]*Theme\.Material\.Light\.Dialog/)
    expect(manifest).toMatch(/WidgetConfigActivity"[^>]*@style\/WidgetConfigTheme/)
    expect(activity).toMatch(/setContentView\(R\.layout\.widget_config\)/)
    expect(activity).toMatch(/NexusWidgetProvider\.buildViews\(/)
    expect(activity).toMatch(/\.apply\(this, preview\)/)
    for (const id of ['config_cancel', 'config_title', 'config_preview', 'config_preview_host', 'config_theme', 'config_opacity', 'config_opacity_value', 'config_text', 'config_rows', 'config_header', 'config_save']) {
      expect(layout, id).toContain(`@+id/${id}"`)
    }
    for (const copy of ['Cancel', 'APPEARANCE', 'CONTENT', 'Title and count', 'Hide to fit one more row', 'PREVIEW · RESIZE ON HOME SCREEN FOR MORE ROWS', 'Add widget']) {
      expect(layout + activity, copy).toContain(copy)
    }
  })

  it('uses only views a home-screen widget may contain (anything else shows "Can\'t load widget")', () => {
    // RemoteViews inflate through a filter that admits only classes marked @RemoteView; plain <View> never is, and the
    // compound buttons only from Android 12 (API 31), so those live in layout-v31 alone.
    const ALWAYS = ['FrameLayout', 'LinearLayout', 'RelativeLayout', 'GridLayout', 'TextView', 'ImageView', 'Button', 'ImageButton', 'ProgressBar', 'Chronometer', 'ViewFlipper', 'ListView', 'GridView', 'StackView', 'AdapterViewFlipper']
    const FROM_31 = ['CheckBox', 'Switch', 'RadioButton', 'RadioGroup']
    const tags = (xml) => [...xml.matchAll(/<([A-Za-z][A-Za-z.]*)[\s>/]/g)].map(m => m[1]).filter(t => t !== 'xml')
    for (const name of ['widget_list.xml', 'widget_compact.xml']) {
      const base = read('android', 'app', 'src', 'main', 'res', 'layout', name)
      expect(tags(base).filter(t => !ALWAYS.includes(t)), name).toEqual([])
    }
    const v31 = read('android', 'app', 'src', 'main', 'res', 'layout-v31', 'widget_list.xml')
    expect(tags(v31).filter(t => !ALWAYS.includes(t) && !FROM_31.includes(t))).toEqual([])
    expect(tags(v31)).toContain('CheckBox')
  })

  it('draws the task checkbox as the handoff\'s circle, in the widget\'s own theme', () => {
    expect(java).toMatch(/setInt\(ROW_CHECK\[i\], "setButtonDrawable", night \? R\.drawable\.widget_check_dark : R\.drawable\.widget_check_light\)/)
    for (const theme of ['light', 'dark']) {
      const d = read('android', 'app', 'src', 'main', 'res', 'drawable', `widget_check_${theme}.xml`)
      expect(d).toMatch(/android:state_checked="true"/)
      expect(d).toMatch(/android:shape="oval"/)
    }
  })

  it('fits rows at the height they really get: sized from code on Android 12+, 40dp from the layout before', () => {
    expect(java).toMatch(/int rowDp = Build\.VERSION\.SDK_INT >= Build\.VERSION_CODES\.S \? WidgetLayoutMath\.rowDp\(sp\) : 40;/)
    expect(java).toMatch(/WidgetLayoutMath\.rowsThatFit\(h, cfg\.showHeader, large, rowDp, cfg\.maxRows, c\.used\)/)
  })

  it('the settings preview only shows the widget: a tap on it opens nothing and ticks nothing', () => {
    const frame = fs.readFileSync(path.join(javaDir, 'PreviewFrame.java'), 'utf8')
    const layout = read('android', 'app', 'src', 'main', 'res', 'layout', 'widget_config.xml')
    expect(frame).toMatch(/public boolean onInterceptTouchEvent\(MotionEvent e\) \{\s*return true;/)
    expect(frame).toMatch(/public boolean onTouchEvent\(MotionEvent e\) \{\s*return true;/)
    expect(layout).toMatch(/<com\.knownexus\.nexus\.PreviewFrame android:id="@\+id\/config_preview_host"/)
  })

  it('shows a press on every row, the compact tile and the footer link (a ripple), so a tap visibly lands', () => {
    const ripple = read('android', 'app', 'src', 'main', 'res', 'drawable', 'widget_ripple.xml')
    expect(ripple).toMatch(/<ripple/)
    for (const dir of ['layout', 'layout-v31']) {
      const list = read('android', 'app', 'src', 'main', 'res', dir, 'widget_list.xml')
      for (let i = 0; i < 8; i++) expect(list, `${dir} row ${i}`).toMatch(new RegExp(`android:id="@\\+id/widget_row${i}"[^>]*android:background="@drawable/widget_ripple"`))
      expect(list).toMatch(/android:id="@\+id\/widget_more"[^>]*android:background="@drawable\/widget_ripple"/)
    }
    const compact = read('android', 'app', 'src', 'main', 'res', 'layout', 'widget_compact.xml')
    expect(compact).toMatch(/android:id="@\+id\/widget_tile"[^>]*android:background="@drawable\/widget_ripple"/)
  })

  it('gives all four widgets their features: + everywhere, ticks on Tasks and Notes, status on Git, age on Notes', () => {
    const tick = fs.readFileSync(path.join(javaDir, 'TaskTickReceiver.java'), 'utf8')
    const plugin = fs.readFileSync(path.join(javaDir, 'HomeWidgetsPlugin.java'), 'utf8')
    const providers = Object.fromEntries(['Tasks', 'Notes', 'Git', 'Links'].map(k => [k, fs.readFileSync(path.join(javaDir, `${k}WidgetProvider.java`), 'utf8')]))
    for (const [k, src] of Object.entries(providers)) expect(src, k).toMatch(/c\.addButton = true;/)
    // Notes rows tick done as Tasks rows do, with their own pending list; the tick says which kind it is.
    expect(java).toMatch(/boolean checkable = \(isTasks \|\| isNotes\) && Build\.VERSION\.SDK_INT >= Build\.VERSION_CODES\.S;/)
    expect(java).toMatch(/putExtra\("kind", p\.kind\(\)\)/)
    expect(tick).toMatch(/"notes"\.equals\(kind\) \? NexusWidgetProvider\.KEY_DONE_NOTES : NexusWidgetProvider\.KEY_DONE/)
    expect(plugin).toMatch(/@PluginMethod\s+public void takeDoneNotes/)
    // Git rows carry their review state as a pill; Notes rows their age.
    expect(providers.Git).toMatch(/WidgetLayoutMath\.prLevel\(state\)/)
    expect(providers.Notes).toMatch(/WidgetLayoutMath\.ageLabel\(/)
  })

  it('hands the launch link over once: cleared once taken, and never for a relaunch from Recents', () => {
    const plugin = fs.readFileSync(path.join(javaDir, 'HomeWidgetsPlugin.java'), 'utf8')
    expect(plugin).toMatch(/@PluginMethod\s+public void takeLaunchLink/)
    expect(plugin).toMatch(/FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY/)
    expect(plugin).toMatch(/setIntent\(new Intent\(intent\)\.setData\(null\)\)/)
  })

  it('shows each widget in the widget picker as it looks (a sample layout on Android 12+, a picture before)', () => {
    const ALWAYS = ['FrameLayout', 'LinearLayout', 'TextView', 'ImageView']
    const tags = (xml) => [...xml.matchAll(/<([A-Za-z][A-Za-z.]*)[\s>/]/g)].map(m => m[1]).filter(t => t !== 'xml')
    for (const kind of ['tasks', 'notes', 'git', 'link']) {
      const info = read('android', 'app', 'src', 'main', 'res', 'xml', `widget_info_${kind}.xml`)
      expect(info, kind).toContain(`android:previewLayout="@layout/widget_preview_${kind}"`)
      expect(info, kind).toContain(`android:previewImage="@drawable/widget_preview_${kind}"`)
      const layout = read('android', 'app', 'src', 'main', 'res', 'layout', `widget_preview_${kind}.xml`)
      expect(tags(layout).filter(t => !ALWAYS.includes(t)), kind).toEqual([])
      const png = path.join(ANDROID, 'app', 'src', 'main', 'res', 'drawable-nodpi', `widget_preview_${kind}.png`)
      expect(fs.existsSync(png), `${kind} png`).toBe(true)
      expect(fs.readFileSync(png).subarray(1, 4).toString(), `${kind} png`).toBe('PNG')
    }
  })

  it('makes the background see-through with the image alpha, not with the colour filter', () => {
    // The filter is blended over the opaque shape: an alpha there mixes the two colours and leaves the widget solid.
    expect(java).toMatch(/setInt\(R\.id\.widget_bg, "setColorFilter", Color\.rgb\(/)
    expect(java).toMatch(/setInt\(R\.id\.widget_bg, "setImageAlpha", alpha\)/)
  })
})
