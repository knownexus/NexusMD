import React from 'react'
import {
  Icon,
  VsRow, VsCard, VsFullRow, ThemeModeSettings,
  VsProfiles, BackupRestoreCard, CloudSyncCard, IntegrationsView, AccountCard, SyncStatusCard, RecoveredCopiesCard, SyncConflictsCard,
  PlToggle,
  toast, takePendingSettingsTab, OPEN_SETTINGS_EVENT, SettingsCollapseControls,
} from '@nexusmd/ui'
import { graphJSON, rendererLog, ignore, ignored } from '@nexusmd/core'
import { appPrefsAdapter } from './adapters/appPrefs.js'
import { updateAdapter } from './adapters/update.js'
import { useProfile } from './profile-context.jsx'
import { getProfileKey } from './profile-keys.js'
import { NavOrderEditor } from './nav-order-editor.jsx'
import { ZoomSlider } from './zoom-slider.jsx'
import { desktopFileIO } from './file-io.js'
import LogsCard from './logs-card.jsx'
import { SettingsFileCard } from './settings-file-card.jsx'
import { AppsCard } from './apps-card.jsx'
import { AppUpdatesCard } from './app-updates.jsx'
import { desktopCloudProviders, makeNativeGoogleBinding, makeNativeMicrosoftBinding, setManualMicrosoftToken, decodeJwtClaims } from './cloud-auth.js'
import { desktopSync } from './sync.js'
import { isLegacyCloudSyncOn, setLegacyCloudSyncOn } from './legacy-cloud-sync.js'
import { moduleSettingsCards, modulePanels } from './shell/modules.js'
import { useDisabledApps } from './shell/apps-disabled.js'
import { registry } from './shell/registry.js'
import { host } from './shell/host.js'
import { pickerAdapter } from './adapters/picker.js'
import { account } from './account.js'
import { useObserveOnSettingsChange } from './observe-sync.js'

const log = rendererLog('core', 'settings')

const settInputStyle = {
  width: '100%', padding: '7px 10px',
  border: '1px solid var(--border)', borderRadius: 6,
  background: 'var(--surface-2)', outline: 'none', fontSize: 13,
  color: 'var(--text)', boxSizing: 'border-box',
}

export function DesktopProfileCard() {
  const pk = k => { try { return getProfileKey(k) } catch { return k } }
  const readPref = (key, def) => { try { return localStorage.getItem(pk(key)) || def } catch { return def } }
  const savePref = (key, val) => { try { localStorage.setItem(pk(key), val) } catch (err) { ignore(log, 'a preference could not be saved (storage full or blocked)', err, 'warn', { key }) } }

  const [displayName, setDisplayName] = React.useState(() => readPref('nexusmd.profile.displayName', ''))
  const [role, setRole]               = React.useState(() => readPref('nexusmd.profile.role', 'Engineering Manager'))
  const [team, setTeam]               = React.useState(() => readPref('nexusmd.profile.team', ''))
  const [tz, setTz]                   = React.useState(() => readPref('nexusmd.profile.timeZone', (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone } catch { return 'UTC' } })()))

  const inp = { width: 200, padding: '6px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface-2)', font: 'inherit', fontSize: 13, color: 'var(--text)' }

  return (
    <VsCard title="Profile" icon="more">
      <VsRow title="Display name" desc="How your name appears in the app">
        <input value={displayName} style={inp}
          onChange={e => { setDisplayName(e.target.value); savePref('nexusmd.profile.displayName', e.target.value) }} />
      </VsRow>
      <VsRow title="Role" desc="Your role or job title">
        <input value={role} style={inp}
          onChange={e => { setRole(e.target.value); savePref('nexusmd.profile.role', e.target.value) }} />
      </VsRow>
      <VsRow title="Team" desc="Your team name">
        <input value={team} style={inp}
          onChange={e => { setTeam(e.target.value); savePref('nexusmd.profile.team', e.target.value) }} />
      </VsRow>
      <VsRow title="Timezone" desc="Used for calendar and scheduling">
        <input value={tz} style={inp}
          onChange={e => { setTz(e.target.value); savePref('nexusmd.profile.timeZone', e.target.value) }} />
      </VsRow>
    </VsCard>
  )
}

const UNINSTALL_DESC = {
  rpm: "Removes the NexusMD package. You'll be asked for your password.",
  appimage: 'Deletes this AppImage and its menu entry.',
  nsis: 'Opens the Windows uninstaller.',
  portable: 'Deletes this portable copy when NexusMD closes.',
}

// "Uninstall NexusMD…": shown only when this copy knows how it was installed (not in dev or on macOS).
function UninstallRow() {
  const [kind, setKind] = React.useState(null)
  const [asking, setAsking] = React.useState(false)
  const [deleteData, setDeleteData] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [note, setNote] = React.useState('')

  React.useEffect(() => {
    Promise.resolve(appPrefsAdapter.getUninstallKind()).then(k => setKind(k || null))
      .catch(ignored(log, 'could not tell how NexusMD was installed, so Uninstall is not offered', 'warn'))
  }, [])

  if (!kind) return null

  const run = async () => {
    // An uninstall that worked quits NexusMD, and unsaved edits would stop that quit and leave it running
    // uninstalled. Ask the same question closing the window asks (the editors' beforeunload guards) first.
    const unload = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(unload)
    if (unload.defaultPrevented) {
      setNote('You have unsaved changes. Save or discard them, then uninstall.')
      return
    }
    setBusy(true)
    setNote('')
    try {
      const r = await appPrefsAdapter.uninstall(deleteData)
      if (r?.ok) return // NexusMD quits, or the Windows uninstaller takes over
      setNote(r?.reason === 'cancelled' ? 'Uninstall cancelled. NexusMD is still installed.' : `Uninstall failed: ${r?.message || 'unknown error'}`)
    } catch (err) {
      log.warn('uninstall failed', err)
      setNote(`Uninstall failed: ${err?.message || err}`)
    }
    setBusy(false)
  }

  return (
    <>
      <VsRow title="Uninstall NexusMD" desc={UNINSTALL_DESC[kind]}>
        {!asking && <button className="btn sm ghost danger" onClick={() => { setAsking(true); setNote('') }}>Uninstall…</button>}
      </VsRow>
      {asking && (
        <VsFullRow>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input type="checkbox" checked={deleteData} disabled={busy} onChange={e => setDeleteData(e.target.checked)} />
              Also delete my settings and data
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn sm danger" disabled={busy} onClick={run}>{busy ? 'Uninstalling…' : 'Uninstall'}</button>
              <button className="btn sm ghost" disabled={busy} onClick={() => { setAsking(false); setDeleteData(false); setNote('') }}>Cancel</button>
            </div>
            {note && <div role="status">{note}</div>}
          </div>
        </VsFullRow>
      )}
    </>
  )
}

export function DesktopAppCard() {
  const [loginItem, setLoginItem] = React.useState(false)
  const [closeToTray, setCloseToTray] = React.useState(true)
  // False on a desktop with no tray icons (plain GNOME): closing the window quits there, whatever the setting.
  const [trayAvailable, setTrayAvailable] = React.useState(true)
  const [outputPath, setOutputPath] = React.useState(() => {
    try { return localStorage.getItem(getProfileKey('nexusmd.outputPath')) || '' } catch { return '' }
  })

  React.useEffect(() => {
    if (!appPrefsAdapter.isAvailable()) return
    Promise.resolve(appPrefsAdapter.getLoginItemEnabled()).then(v => { if (typeof v === 'boolean') setLoginItem(v) }).catch(ignored(log, 'could not read the launch-at-login setting, so the toggle shows its default', 'warn'))
    Promise.resolve(appPrefsAdapter.getCloseToTray()).then(v => { if (typeof v === 'boolean') setCloseToTray(v) }).catch(ignored(log, 'could not read the close-to-tray setting, so the toggle shows its default', 'warn'))
    Promise.resolve(appPrefsAdapter.getTrayAvailable()).then(v => { if (typeof v === 'boolean') setTrayAvailable(v) }).catch(ignored(log, 'could not tell whether this desktop has a tray, so close-to-tray stays available', 'warn'))
  }, [])

  if (!appPrefsAdapter.isAvailable()) return null

  const pickFolder = async () => {
    const picked = await appPrefsAdapter.pickOutputFolder()
    if (!picked) return
    setOutputPath(picked)
    try { localStorage.setItem(getProfileKey('nexusmd.outputPath'), picked) } catch (err) { ignore(log, 'the output folder could not be saved (storage full or blocked)', err, 'warn') }
  }

  const clearFolder = () => {
    setOutputPath('')
    try { localStorage.removeItem(getProfileKey('nexusmd.outputPath')) } catch (err) { ignore(log, 'the saved output folder could not be cleared', err, 'warn') }
  }

  return (
    <VsCard title="Desktop app" icon="dashboard">
      <VsRow title="Start NexusMD when I sign in" desc="Launch NexusMD automatically when you sign in">
        <PlToggle checked={loginItem} onChange={v => {
          setLoginItem(v)
          Promise.resolve(appPrefsAdapter.setLoginItemEnabled(v)).catch(ignored(log, 'the launch-at-login setting could not be applied', 'warn', { enabled: v }))
        }} />
      </VsRow>
      <VsRow title="Close to tray" desc={trayAvailable
        ? 'Minimise to the system tray instead of quitting when the window is closed'
        : 'Your desktop has no system tray, so closing the window quits NexusMD.'}>
        <PlToggle checked={closeToTray && trayAvailable} disabled={!trayAvailable} onChange={v => {
          setCloseToTray(v)
          Promise.resolve(appPrefsAdapter.setCloseToTray(v)).catch(ignored(log, 'the close-to-tray setting could not be applied', 'warn', { enabled: v }))
        }} />
      </VsRow>
      <VsRow title="Updates" desc="NexusMD checks when it starts and every 6 hours while it is open">
        <button className="btn sm ghost" onClick={() => updateAdapter.checkNow()}>Check now</button>
      </VsRow>
      <VsRow title="Output folder" desc={outputPath || 'Default download location'}>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn sm ghost" onClick={pickFolder}>Change…</button>
          {outputPath && (
            <button className="btn sm ghost danger" onClick={clearFolder}>Clear</button>
          )}
        </div>
      </VsRow>
      <UninstallRow />
    </VsCard>
  )
}

export function DesktopDataSyncCard() {
  useDisabledApps()
  const [kbUsed, setKbUsed] = React.useState(0)
  const [legacyOn, setLegacyOn] = React.useState(isLegacyCloudSyncOn)
  const toggleLegacy = (on) => {
    setLegacyCloudSyncOn(on)
    setLegacyOn(on)
    try { on ? desktopSync.startAuto?.() : desktopSync.stopAuto?.() } catch (err) { ignore(log, 'automatic cloud sync could not be started or stopped', err, 'warn', { on }) }
  }

  React.useEffect(() => {
    try {
      let bytes = 0
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i)
        bytes += (localStorage.getItem(k) || '').length * 2
      }
      setKbUsed(Math.round(bytes / 1024))
    } catch (err) { ignore(log, 'the size of the stored data could not be measured', err) }
  }, [])

  const clearLocal = () => {
    if (!window.confirm('Clear all local NexusMD data? This cannot be undone.')) return
    try {
      const toRemove = []
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i)
        if (k && k.startsWith('nexusmd.')) toRemove.push(k)
      }
      toRemove.forEach(k => localStorage.removeItem(k))
      window.location.reload()
    } catch (err) { ignore(log, 'clearing the stored data failed part-way', err, 'warn') }
  }

  return (
    <VsCard title="Local data" icon="dashboard">
      <VsRow title="Local storage used" desc="Approximate size of all NexusMD data in this profile">
        <span style={{ fontSize: 13, fontFamily: 'var(--mono)' }}>{kbUsed} KB</span>
      </VsRow>
      {/* Rows the installed apps add: Work's refresh interval and cache. */}
      {modulePanels('data-sync').map(({ id, Panel }) => <Panel key={id} host={host} />)}
      <VsRow title="Google Drive / OneDrive backup" desc="The older backup to your own Google Drive or OneDrive. Off by default; your NexusMD account keeps your profiles in sync.">
        <PlToggle checked={legacyOn} onChange={toggleLegacy} />
      </VsRow>
      <VsRow title="Clear local data" desc="Remove all locally stored NexusMD data and reload">
        <button className="btn sm ghost danger" onClick={clearLocal}>Clear data…</button>
      </VsRow>
    </VsCard>
  )
}

// Read-only presets exercising scopes the Microsoft connection already has
// (User.Read / Calendars.ReadWrite / Files.ReadWrite) — no new consent needed.
const GRAPH_TEST_PRESETS = [
  {
    id: 'me',
    label: 'My profile',
    help: 'Lowest-permission call — confirms the Microsoft connection works at all.',
    path: '/me',
  },
  {
    id: 'calendar',
    label: 'Calendar (next 7 days)',
    help: 'Same call the Outlook Calendar view uses.',
    path: () => {
      const start = new Date()
      const end = new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000)
      return [
        '/me/calendarView',
        `?startDateTime=${encodeURIComponent(start.toISOString())}`,
        `&endDateTime=${encodeURIComponent(end.toISOString())}`,
        '&$select=id,subject,start,end',
        '&$top=10',
      ].join('')
    },
  },
  {
    id: 'onedrive',
    label: 'OneDrive: NexusMD folder',
    help: 'Same call the OneDrive cloud-sync provider uses to list backups.',
    path: '/me/drive/root:/NexusMD:/children?$select=id,name,lastModifiedDateTime',
  },
]

// Maps each Graph scope the desktop app actually requests (see
// apps/desktop/electron/oauth/config.cjs) to the GRAPH_TEST_PRESETS entry
// that exercises it. offline_access is excluded — it isn't a resource scope
// and has no corresponding Graph call to probe.
const GRAPH_SCOPE_CHECKS = [
  { scope: 'User.Read', label: 'Sign-in / profile', presetId: 'me' },
  { scope: 'Calendars.ReadWrite', label: 'Calendar', presetId: 'calendar' },
  { scope: 'Files.ReadWrite', label: 'OneDrive', presetId: 'onedrive' },
]

// Cross-references the token's granted scopes (from decodeJwtClaims) against
// a live call to each resource, so a 403 can be attributed to "scope never
// granted" vs. "scope granted but still forbidden" (admin consent, licensing,
// conditional access, etc).
function GraphPermissionsCard() {
  const { getToken } = React.useMemo(() => makeNativeMicrosoftBinding(), [])
  const { results, run } = useGraphPresetRunner(getToken)
  const [grantedScopes, setGrantedScopes] = React.useState(null) // null = not checked yet
  const [refreshing, setRefreshing] = React.useState(false)

  const diagnose = React.useCallback(async () => {
    setRefreshing(true)
    try {
      try {
        const token = await getToken()
        const claims = token ? decodeJwtClaims(token) : null
        setGrantedScopes(claims?.scp ? claims.scp.split(' ') : [])
      } catch {
        setGrantedScopes([])
      }
      await Promise.all(GRAPH_TEST_PRESETS.map(p => run(p)))
    } finally {
      setRefreshing(false)
    }
  }, [getToken])

  React.useEffect(() => { diagnose() }, [diagnose])

  return (
    <VsCard title="Permissions" icon="lock">
      <VsRow title="Diagnosis" desc="Checks the granted token scopes against a live call to each resource">
        <button className="btn sm ghost" onClick={diagnose} disabled={refreshing}>
          {refreshing ? 'Checking…' : 'Refresh'}
        </button>
      </VsRow>
      {GRAPH_SCOPE_CHECKS.map(({ scope, label, presetId }) => {
        const granted = grantedScopes?.includes(scope)
        const live = results[presetId]
        const liveStatus = live?.loading ? 'Checking…' : live?.error ? 'Failed' : live?.data ? 'OK' : '—'
        return (
          <VsFullRow key={scope} title={label} desc={scope}>
            <div style={{ display: 'flex', gap: 16, fontSize: 12.5 }}>
              <span>Granted in token: <b style={{ color: granted ? 'var(--success)' : 'var(--danger)' }}>{grantedScopes === null ? '—' : granted ? 'Yes' : 'No'}</b></span>
              <span>Live check: <b style={{ color: liveStatus === 'OK' ? 'var(--success)' : liveStatus === 'Failed' ? 'var(--danger)' : 'var(--text-muted)' }}>{liveStatus}</b></span>
            </div>
            {live?.error && <div style={{ marginTop: 4, fontSize: 11.5, color: 'var(--danger)' }}>{live.error}</div>}
          </VsFullRow>
        )
      })}
    </VsCard>
  )
}

// Lets you paste a Microsoft Graph access token directly (e.g. from
// `az account get-access-token --resource https://graph.microsoft.com` or Graph
// Explorer) when the interactive Entra sign-in is blocked. The token is stored
// in the same slot the OAuth flow uses, so the Graph features below work with it.
function GraphManualTokenCard() {
  const [token, setToken] = React.useState('')

  const save = () => {
    if (!token.trim()) return
    setManualMicrosoftToken(token)
    setToken('')
    toast?.('Microsoft Graph token saved.', 'success')
  }

  return (
    <VsCard title="Paste Microsoft Graph token" icon="lock">
      <VsFullRow
        title="Access token"
        desc="Bypass Entra sign-in for testing. Get one via `az account get-access-token --resource https://graph.microsoft.com` or Graph Explorer. Expires when the token does; no auto-refresh."
      >
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
          <textarea
            value={token}
            onChange={e => setToken(e.target.value)}
            placeholder="eyJ0eXAiOiJKV1Qi…"
            rows={3}
            style={{ ...settInputStyle, fontFamily: 'var(--mono)', fontSize: 11.5, resize: 'vertical' }}
          />
          <button className="btn sm" onClick={save} disabled={!token.trim()}>Save</button>
        </div>
      </VsFullRow>
    </VsCard>
  )
}

function useGraphPresetRunner(getToken) {
  const [results, setResults] = React.useState({})
  const run = async (preset) => {
    setResults(r => ({ ...r, [preset.id]: { loading: true } }))
    try {
      const path = typeof preset.path === 'function' ? preset.path() : preset.path
      const data = await graphJSON(getToken, path)
      setResults(r => ({ ...r, [preset.id]: { data } }))
    } catch (e) {
      setResults(r => ({ ...r, [preset.id]: { error: e.message || 'Request failed' } }))
    }
  }
  return { results, run }
}

function GraphApiTestCard() {
  const { getToken } = React.useMemo(() => makeNativeMicrosoftBinding(), [])
  const { results, run } = useGraphPresetRunner(getToken)

  return (
    <VsCard title="Graph API Test" icon="build">
      {GRAPH_TEST_PRESETS.map(preset => {
        const result = results[preset.id]
        return (
          <VsFullRow key={preset.id} title={preset.label} desc={preset.help}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <button className="btn sm" onClick={() => run(preset)} disabled={result?.loading}>
                <Icon name="play" size={11} /> {result?.loading ? 'Running…' : 'Run'}
              </button>
            </div>
            {result && !result.loading && (
              <pre style={{
                marginTop: 8, padding: '8px 10px', borderRadius: 8,
                background: 'var(--surface-2)', border: '1px solid var(--border)',
                fontSize: 11.5, lineHeight: 1.5, overflowX: 'auto', maxHeight: 240,
                color: result.error ? 'var(--danger)' : 'var(--text)',
              }}>
                {result.error || JSON.stringify(result.data, null, 2)}
              </pre>
            )}
          </VsFullRow>
        )
      })}
    </VsCard>
  )
}

// GitHub is connected from the Work app's GitHub Connection card, not here.
export function IntegrationsPanel() {
  const oauthServices = React.useMemo(() => [
    {
      id: 'google',
      label: 'Google',
      icon: 'calendar',
      desc: 'Google Calendar, Gmail, and Drive',
      ...makeNativeGoogleBinding(),
    },
    {
      id: 'microsoft',
      label: 'Microsoft / Entra ID',
      icon: 'mail',
      desc: 'Sign in with Microsoft — OneDrive, Teams, Calendar',
      ...makeNativeMicrosoftBinding(),
    },
  ], [])

  return (
    <div style={{ padding: '24px 0' }}>
      <IntegrationsView services={oauthServices} />
      <GraphManualTokenCard />
      <GraphPermissionsCard />
      <GraphApiTestCard />
    </div>
  )
}

const SETTINGS_TABS = [
  { id: 'profile',      label: 'Profile',      icon: 'team'      },
  { id: 'appearance',   label: 'Appearance',   icon: 'sun'       },
  { id: 'planner',      label: 'Planner',      icon: 'planner'   },
  { id: 'cards',        label: 'Cards & Tables', icon: 'board'   },
  { id: 'profiles',     label: 'Profiles',     icon: 'more'      },
  { id: 'confidential', label: 'Confidential', icon: 'lock'      },
  { id: 'data',         label: 'Data & sync',  icon: 'inbox'     },
  { id: 'integrations', label: 'Integrations', icon: 'lock'      },
  { id: 'desktop',      label: 'Desktop',      icon: 'dashboard' },
]

// A tab shows only when it has something to hold: 'planner' needs the Planner or Work apps (its board
// columns are Work's), 'cards' is Work's, 'confidential' is the Planner's.
const TAB_NEEDS = { planner: ['planner', 'work'], cards: ['work'], confidential: ['planner'] }
export const visibleSettingsTabs = (reg = registry) =>
  SETTINGS_TABS.filter(t => !TAB_NEEDS[t.id] || TAB_NEEDS[t.id].some(id => reg.isInstalled(id)))

// The tab Settings was last left on, kept on this computer (not synced: it is where this window was, not a preference).
const LAST_TAB_KEY = 'nexusmd.settings.tab'
export function readLastSettingsTab(reg = registry) {
  try {
    const t = localStorage.getItem(LAST_TAB_KEY)
    return t && visibleSettingsTabs(reg).some(x => x.id === t) ? t : null
  } catch (err) { ignore(log, 'the last Settings tab could not be read, so Settings opens on Profile', err, 'debug'); return null }
}
function rememberSettingsTab(tab) {
  try { localStorage.setItem(LAST_TAB_KEY, tab) } catch (err) { ignore(log, 'the Settings tab could not be remembered', err, 'debug') }
}

// `active` is false while another screen is in front. The tab and the scrolling pane stay; the cards in it are built again each
// time Settings is shown, since many read what is saved only once and would write old values back over newer ones.
export function DesktopSettings({ tweaks, setTweak, nav, defaultNavOrder, active = true, visible = active }) {
  const [visit, setVisit] = React.useState({ visible, n: 0 })
  if (visit.visible !== visible) setVisit({ visible, n: visit.n + (visible ? 1 : 0) })
  useDisabledApps() // an app switched off drops its settings at once
  const profileApi = useProfile()
  const legacyCloudOn = isLegacyCloudSyncOn()
  // Opens on the tab that was asked for (openSettings), else where it was left, else Profile.
  const [tab, setTab] = React.useState(() => {
    const asked = takePendingSettingsTab()
    return asked && visibleSettingsTabs().some(t => t.id === asked) ? asked : (readLastSettingsTab() || 'profile')
  })
  React.useEffect(() => { rememberSettingsTab(tab) }, [tab])
  useObserveOnSettingsChange(tab, active)
  // "Open Settings on this tab" from elsewhere (a toast's Review button, the sidebar's sync badge).
  React.useEffect(() => {
    const onOpen = (e) => {
      const asked = takePendingSettingsTab() || e.detail?.tab
      if (asked && visibleSettingsTabs().some(t => t.id === asked)) setTab(asked)
    }
    window.addEventListener(OPEN_SETTINGS_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, onOpen)
  }, [])

  return (
    <div className="settings-layout" style={{ display: 'flex', height: '100%' }}>
      <nav style={{
        width: 160, flexShrink: 0,
        display: 'flex', flexDirection: 'column', gap: 2,
        padding: '16px 8px',
        borderRight: '1px solid var(--border)',
      }}>
        {visibleSettingsTabs().map(t => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            style={{
              display: 'flex', alignItems: 'center', gap: 8,
              padding: '8px 10px', borderRadius: 6, border: 'none',
              background: tab === t.id ? 'var(--accent-soft)' : 'transparent',
              color: tab === t.id ? 'var(--accent)' : 'var(--text)',
              cursor: 'pointer', fontSize: 13,
              fontWeight: tab === t.id ? 600 : 400,
              textAlign: 'left', width: '100%',
            }}
          >
            <Icon name={t.icon} size={14} />
            {t.label}
          </button>
        ))}
      </nav>

      <div data-settings-pane style={{ flex: 1, overflowY: 'auto', padding: '16px 24px' }}>
        <div key={visit.n} style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 720 }}>
          <SettingsCollapseControls />

          {tab === 'profile' && (
            <>
              <DesktopProfileCard />
              <VsCard title="Project areas" icon="work">
                <VsRow title="Manage areas" desc="Define project area categories used in triage and work-item classification">
                  <button className="btn sm ghost" onClick={() => window.dispatchEvent(new CustomEvent('nexusmd:openProjectAreas'))}>Open editor</button>
                </VsRow>
              </VsCard>
            </>
          )}

          {tab === 'appearance' && (
            <VsCard title="Appearance" icon="sun">
              <ThemeModeSettings tweaks={tweaks} setTweak={setTweak} />
              <VsRow title="Zoom" desc="Scale the entire app interface">
                <ZoomSlider />
              </VsRow>
              {nav && (
                <VsFullRow title="Sidebar" desc={'Drag to reorder the navigation sidebar; untick an entry to hide it. Use "Move to" to put a screen in the sidebar, More or the footer'}>
                  <NavOrderEditor nav={nav} order={tweaks.navOrder}
                    onChange={ids => setTweak('navOrder', ids)}
                    hidden={tweaks.navHidden || []} onHiddenChange={ids => setTweak('navHidden', ids)}
                    placement={tweaks.navPlacement || {}} onPlacementChange={p => setTweak('navPlacement', p)} />
                  <button className="btn sm ghost"
                    onClick={() => { setTweak('navOrder', defaultNavOrder); setTweak('navPlacement', {}); setTweak('navHidden', []) }}>Reset sidebar</button>
                </VsFullRow>
              )}
            </VsCard>
          )}

          {tab === 'planner' && (
            <>
              {modulePanels('planner').map(({ id, Panel }) => <Panel key={id} host={host} />)}
            </>
          )}

          {tab === 'cards' && modulePanels('cards').map(({ id, Panel }) => <Panel key={id} host={host} tweaks={tweaks} setTweak={setTweak} />)}

          {tab === 'profiles' && (
            <>
              <AccountCard account={account} />
              <VsProfiles profileApi={profileApi} />
              <BackupRestoreCard fileIO={desktopFileIO} cloudProviders={legacyCloudOn ? desktopCloudProviders : undefined} />
              {legacyCloudOn && <CloudSyncCard controller={desktopSync} providers={desktopCloudProviders} fileIO={desktopFileIO} />}
            </>
          )}

          {tab === 'confidential' && modulePanels('confidential').map(({ id, Panel }) => <Panel key={id} host={host} />)}

          {tab === 'data' && (
            <>
              <AccountCard account={account} />
              <SyncStatusCard />
              <RecoveredCopiesCard fileIO={desktopFileIO} />
              <SyncConflictsCard account={account} />
              <DesktopDataSyncCard />
              <SettingsFileCard />
              <LogsCard />
            </>
          )}

          {tab === 'integrations' && (
            <>
              {modulePanels('integrations').map(({ id, Panel }) => <Panel key={id} host={host} />)}
              <IntegrationsPanel />
            </>
          )}

          {tab === 'desktop' && (
            <>
              <DesktopAppCard />
              <AppsCard />
              <AppUpdatesCard />
              {moduleSettingsCards().map(({ id, Card }) => <Card key={id} picker={pickerAdapter} />)}
            </>
          )}

        </div>
      </div>
    </div>
  )
}
