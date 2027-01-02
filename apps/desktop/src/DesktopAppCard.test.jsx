import React from 'react'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('./profile-keys.js', () => ({ getProfileKey: k => k }))
vi.mock('./profile-context.jsx', () => ({ useProfile: () => ({}) }))
vi.mock('./cloud-auth.js', () => ({
  desktopCloudProviders: [],
  makeDesktopOAuthService: () => ({ isConnected: false, connect: vi.fn(), disconnect: vi.fn() }),
}))
vi.mock('./sync.js', () => ({ desktopSync: {} }))
vi.mock('./file-io.js', () => ({ desktopFileIO: {} }))
vi.mock('./ado-client.js', () => ({
  getAdoConfig: () => ({ org: '', projects: [] }),
  saveAdoConfig: vi.fn(),
  createAdoHttpAdapter: () => ({}),
  isAdoConfigured: () => false,
}))
vi.mock('./logs-card.jsx', () => ({ default: () => <div>LogsCard</div> }))
vi.mock('@nexusmd/ui', () => ({
  linkedHtmlFile: { unsavedName: () => null },
  VsCard: ({ children }) => <div>{children}</div>,
  VsRow: ({ title, children }) => <div><span>{title}</span><div>{children}</div></div>,
  VsFullRow: ({ children }) => <div>{children}</div>,
  VsSeg: ({ options, onChange }) => (
    <div>{options.map(([v, l]) => <button key={v} onClick={() => onChange(v)}>{l}</button>)}</div>
  ),
  PlToggle: ({ checked, onChange }) => (
    <button role="switch" aria-checked={checked} onClick={() => onChange(!checked)}>{checked ? 'On' : 'Off'}</button>
  ),
  VsProfiles: () => <div>VsProfiles</div>,
  BackupRestoreCard: () => <div>BackupRestoreCard</div>,
  BundlePasswordModal: () => null,
  CloudSyncCard: () => <div>CloudSyncCard</div>,
  BoardColumnsCard: () => <div>BoardColumnsCard</div>,
  IntegrationsView: () => <div>IntegrationsView</div>,
  ThemeChipPicker: () => <div>ThemeChipPicker</div>,
  VsPasswordModal: () => null,
  loadConfidentialConfig: vi.fn(() => ({ sections: [], hash: null })),
  CardFrame: ({ children }) => <div>{children}</div>,
  Icon: () => null,
}))

let mockElectronAPI

beforeEach(() => {
  mockElectronAPI = {
    getLoginItemEnabled: vi.fn(() => Promise.resolve(false)),
    getCloseToTray: vi.fn(() => Promise.resolve(true)),
    setLoginItemEnabled: vi.fn(() => Promise.resolve()),
    setCloseToTray: vi.fn(() => Promise.resolve()),
    pickOutputFolder: vi.fn(() => Promise.resolve(null)),
  }
  vi.stubGlobal('electronAPI', mockElectronAPI)
})

afterEach(() => { cleanup(); localStorage.clear() })

import { DesktopAppCard } from './desktop-settings.jsx'

describe('DesktopAppCard', () => {
  it('calls getLoginItemEnabled and getCloseToTray on mount', async () => {
    render(<DesktopAppCard />)
    await waitFor(() => expect(mockElectronAPI.getLoginItemEnabled).toHaveBeenCalled())
    expect(mockElectronAPI.getCloseToTray).toHaveBeenCalled()
  })

  it('labels the start-on-login toggle without naming an operating system', () => {
    render(<DesktopAppCard />)
    expect(screen.getByText('Start NexusMD when I sign in')).toBeTruthy()
  })

  it('calls setLoginItemEnabled(true) when start-on-login toggle is clicked', async () => {
    render(<DesktopAppCard />)
    await waitFor(() => expect(mockElectronAPI.getLoginItemEnabled).toHaveBeenCalled())
    const toggles = screen.getAllByRole('switch')
    fireEvent.click(toggles[0])
    expect(mockElectronAPI.setLoginItemEnabled).toHaveBeenCalledWith(true)
  })

  it('calls setCloseToTray(false) when close-to-tray toggle is clicked', async () => {
    render(<DesktopAppCard />)
    await waitFor(() => expect(mockElectronAPI.getCloseToTray).toHaveBeenCalled())
    const toggles = screen.getAllByRole('switch')
    fireEvent.click(toggles[1])
    expect(mockElectronAPI.setCloseToTray).toHaveBeenCalledWith(false)
  })

  it('calls pickOutputFolder and saves path to localStorage', async () => {
    mockElectronAPI.pickOutputFolder = vi.fn(() => Promise.resolve('/home/user/output'))
    render(<DesktopAppCard />)
    fireEvent.click(screen.getByRole('button', { name: 'Change…' }))
    await waitFor(() => expect(mockElectronAPI.pickOutputFolder).toHaveBeenCalled())
    await waitFor(() => expect(localStorage.getItem('nexusmd.outputPath')).toBe('/home/user/output'))
  })

  it('renders null when electronAPI is not present', () => {
    vi.stubGlobal('electronAPI', undefined)
    const { container } = render(<DesktopAppCard />)
    expect(container.firstChild).toBeNull()
  })
})

describe('DesktopAppCard: Uninstall NexusMD', () => {
  const withKind = (kind, run = vi.fn(() => Promise.resolve({ ok: true }))) => {
    mockElectronAPI.getUninstallKind = vi.fn(() => Promise.resolve(kind))
    mockElectronAPI.uninstall = run
    return run
  }

  it('has no uninstall row when this copy cannot uninstall itself (dev, macOS)', async () => {
    withKind(null)
    render(<DesktopAppCard />)
    await waitFor(() => expect(mockElectronAPI.getUninstallKind).toHaveBeenCalled())
    expect(screen.queryByText('Uninstall NexusMD')).toBeNull()
  })

  it('asks first, keeping settings and data unless the box is ticked', async () => {
    const run = withKind('rpm')
    render(<DesktopAppCard />)
    fireEvent.click(await screen.findByRole('button', { name: 'Uninstall…' }))
    const box = screen.getByRole('checkbox', { name: 'Also delete my settings and data' })
    expect(box.checked).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Uninstall' }))
    await waitFor(() => expect(run).toHaveBeenCalledWith(false))
  })

  it('deletes settings and data too when the box is ticked', async () => {
    const run = withKind('appimage')
    render(<DesktopAppCard />)
    fireEvent.click(await screen.findByRole('button', { name: 'Uninstall…' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Also delete my settings and data' }))
    fireEvent.click(screen.getByRole('button', { name: 'Uninstall' }))
    await waitFor(() => expect(run).toHaveBeenCalledWith(true))
  })

  it('Cancel closes the question without uninstalling', async () => {
    const run = withKind('nsis')
    render(<DesktopAppCard />)
    fireEvent.click(await screen.findByRole('button', { name: 'Uninstall…' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('checkbox', { name: 'Also delete my settings and data' })).toBeNull()
    expect(run).not.toHaveBeenCalled()
  })

  it('says so when the password prompt was cancelled, and can be tried again', async () => {
    withKind('rpm', vi.fn(() => Promise.resolve({ ok: false, reason: 'cancelled' })))
    render(<DesktopAppCard />)
    fireEvent.click(await screen.findByRole('button', { name: 'Uninstall…' }))
    fireEvent.click(screen.getByRole('button', { name: 'Uninstall' }))
    expect(await screen.findByText('Uninstall cancelled. NexusMD is still installed.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Uninstall' }).disabled).toBe(false)
  })

  it('shows why it failed', async () => {
    withKind('rpm', vi.fn(() => Promise.resolve({ ok: false, reason: 'failed', message: 'Error: no package matched' })))
    render(<DesktopAppCard />)
    fireEvent.click(await screen.findByRole('button', { name: 'Uninstall…' }))
    fireEvent.click(screen.getByRole('button', { name: 'Uninstall' }))
    expect(await screen.findByText('Uninstall failed: Error: no package matched')).toBeTruthy()
  })

  it('does not uninstall while there are unsaved changes', async () => {
    const run = withKind('rpm')
    const guard = e => { e.preventDefault() }
    window.addEventListener('beforeunload', guard)
    try {
      render(<DesktopAppCard />)
      fireEvent.click(await screen.findByRole('button', { name: 'Uninstall…' }))
      fireEvent.click(screen.getByRole('button', { name: 'Uninstall' }))
      expect(await screen.findByText('You have unsaved changes. Save or discard them, then uninstall.')).toBeTruthy()
      expect(run).not.toHaveBeenCalled()
    } finally { window.removeEventListener('beforeunload', guard) }
  })

  it('shows it is working while it runs', async () => {
    let finish
    withKind('rpm', vi.fn(() => new Promise(r => { finish = r })))
    render(<DesktopAppCard />)
    fireEvent.click(await screen.findByRole('button', { name: 'Uninstall…' }))
    fireEvent.click(screen.getByRole('button', { name: 'Uninstall' }))
    const busy = await screen.findByRole('button', { name: 'Uninstalling…' })
    expect(busy.disabled).toBe(true)
    finish({ ok: true })
  })
})
