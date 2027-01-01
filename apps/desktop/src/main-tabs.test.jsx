// The open screens as tabs, in the whole shell.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { act } from 'react'
import { fireEvent, within } from '@testing-library/react'

const tick = (ms = 80) => new Promise(r => setTimeout(r, ms))
const KEY = 'nexusmd.p.P1.tabs'
const go = async (detail) => { await act(async () => { window.dispatchEvent(new CustomEvent('nexusmd:navigate', { detail })); await tick() }) }
const doing = async (fn) => { await act(async () => { fn(); await tick() }) }
let root
// Each load is a new start of the app: the one before it is taken down, as a reload would, or both would answer the keys.
const roots = vi.hoisted(() => [])
vi.mock('react-dom/client', async importOriginal => {
  const real = (await importOriginal()).default
  const createRoot = (...a) => { const r = real.createRoot(...a); roots.push(r); return r }
  return { default: { ...real, createRoot }, createRoot }
})
const stop = () => act(async () => { roots.splice(0).forEach(r => r.unmount()); await tick(0) })
const load = async () => {
  await stop()
  vi.resetModules()
  document.body.innerHTML = '<div id="root"></div>'
  root = document.getElementById('root')
  await act(async () => { await import('./main.jsx'); await tick() })
}
const strip = () => root.querySelector('[role="tablist"][aria-label="Open screens"]')
const tabs = () => [...strip().querySelectorAll('[role="tab"]')]
const labels = () => tabs().map(t => t.textContent)
const current = () => tabs().find(t => t.getAttribute('aria-selected') === 'true').textContent
const tab = name => tabs().find(t => t.textContent === name)
const close = name => doing(() => fireEvent.click(within(strip()).getByRole('button', { name: `Close ${name}` })))
const frames = () => [...root.querySelectorAll('[data-screen]')].map(f => f.dataset.screen)
const frame = id => root.querySelector(`[data-screen="${id}"]`)
const save = (value, profile = 'P1') => localStorage.setItem(`nexusmd.p.${profile}.tabs`, typeof value === 'string' ? value : JSON.stringify(value))

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear()
  window.NexusMDNav = null
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
  const p = (id, name) => ({ id, name, initials: id, color: '#9a7e22', type: 'ado', createdAt: 1 })
  localStorage.setItem('nexusmd.profiles', JSON.stringify([p('P1', 'Work'), p('P2', 'Home')]))
  localStorage.setItem('nexusmd.activeProfileId', 'P1')
  localStorage.setItem('nexusmd.account.optOut', '1')
})
afterEach(async () => { await stop(); vi.restoreAllMocks(); vi.doUnmock('./shell/registry.js') })

describe('tabs for open screens', () => {
  it('opening a screen adds a tab, and coming back keeps what was typed', async () => {
    await load()
    expect(labels()).toEqual(['Dashboard'])
    expect(within(strip()).queryByRole('button', { name: 'Close Dashboard' })).toBeNull()
    await go('markdown')
    const editor = frame('markdown').querySelector('textarea')
    await doing(() => fireEvent.change(editor, { target: { value: 'my words' } }))
    await go('team')
    expect(labels()).toEqual(['Dashboard', 'Documents', 'Team'])
    expect(frame('markdown').style.display).toBe('none')
    await doing(() => fireEvent.click(tab('Documents')))
    expect(current()).toBe('Documents')
    expect(frame('markdown').querySelector('textarea')).toBe(editor)
    expect(editor.value).toBe('my words')
  })

  it('reordering tabs does not remount a screen', async () => {
    await load()
    await go('markdown')
    const before = [frame('dashboard').firstElementChild, frame('markdown').firstElementChild]
    const dataTransfer = { setData: () => {}, types: [] }
    await doing(() => { fireEvent.dragStart(tab('Documents'), { dataTransfer }) })
    await doing(() => { fireEvent.drop(tab('Dashboard'), { dataTransfer }) })
    expect(labels()).toEqual(['Documents', 'Dashboard'])
    expect([frame('dashboard').firstElementChild, frame('markdown').firstElementChild]).toEqual(before)
    expect(frames()).toEqual(['dashboard', 'markdown'])
  })

  it('closing a tab shows its neighbour and unmounts the screen; closing the last opens the first screen', async () => {
    await load()
    await go('team')
    await close('Dashboard')
    expect([labels(), frames()]).toEqual([['Team'], ['team']])
    await close('Team')
    expect([labels(), frames()]).toEqual([['Dashboard'], ['dashboard']])
  })

  it('asks before closing when the app has a warning, and stays open on Cancel', async () => {
    await load()
    const { openedFiles } = await import('../../../modules/documents/src/renderer/opened.js')
    await go('markdown')
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await doing(() => openedFiles.add({ path: '/x/data.json', name: 'data.json', text: '{"a":1}', stamp: 'v1' }))
    await doing(() => fireEvent.change(frame('markdown').querySelector('textarea'), { target: { value: '{"a":2}' } }))
    await close('Documents')
    expect(confirm).toHaveBeenCalledWith('Close Documents? Unsaved changes to data.json will be lost.')
    expect(labels()).toContain('Documents')
    confirm.mockReturnValue(true)
    await close('Documents')
    expect(labels()).toEqual(['Dashboard'])
    confirm.mockClear()
    await go('team')
    await close('Team')
    expect(confirm).not.toHaveBeenCalled()
  })

  it('restarts on the saved tabs and mounts only the current one', async () => {
    await load()
    await go('markdown')
    await go('team')
    await doing(() => fireEvent.click(tab('Documents')))
    await load()
    expect([labels(), current(), frames()]).toEqual([['Dashboard', 'Documents', 'Team'], 'Documents', ['markdown']])
    await doing(() => fireEvent.click(tab('Team')))
    expect(frames()).toEqual(['markdown', 'team'])
  })

  it('damaged saved tabs, and screens no installed app owns, start on the first screen', async () => {
    save('{not json')
    await load()
    expect(labels()).toEqual(['Dashboard'])
    save({ open: ['no-such-app', 5], current: 'no-such-app' })
    await load()
    expect(labels()).toEqual(['Dashboard'])
  })

  it('each profile has its own tabs', async () => {
    save({ open: ['team'], current: 'team' }, 'P2')
    await load()
    expect(labels()).toEqual(['Dashboard'])
    await go('markdown')
    expect(JSON.parse(localStorage.getItem(KEY))).toEqual({ open: ['dashboard', 'markdown'], current: 'markdown', panes: null, ratio: 0.5 })
    localStorage.setItem('nexusmd.activeProfileId', 'P2')
    await load()
    expect(labels()).toEqual(['Team'])
  })

  it('Ctrl+PageDown and Ctrl+PageUp move between tabs, and do nothing under an open dialog', async () => {
    await load()
    await go('markdown')
    await go('team')
    const press = (key, over) => doing(() => fireEvent.keyDown(document.body, { key, ctrlKey: true, ...over }))
    await press('PageDown'); expect(current()).toBe('Dashboard')
    await press('PageUp'); expect(current()).toBe('Team')
    await press('PageUp'); expect(current()).toBe('Documents')
    await press('PageUp', { shiftKey: true }); expect(current()).toBe('Documents')
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    document.body.appendChild(dialog)
    await press('PageUp'); expect(current()).toBe('Documents')
    dialog.dataset.mode = 'docked' // the output drawer beside a page: not in the way
    await press('PageDown'); expect(current()).toBe('Team')
    await press('PageUp'); expect(current()).toBe('Documents')
    delete dialog.dataset.mode
    dialog.style.display = 'none' // one left open in a hidden screen
    await press('PageUp'); expect(current()).toBe('Dashboard')
  })

  it('switching an app off removes its tab', async () => {
    await load()
    const { setDisabledApps } = await import('./shell/apps-disabled.js')
    await go('markdown')
    await go('team')
    await doing(() => setDisabledApps(['documents']))
    expect([labels(), current()]).toEqual([['Dashboard', 'Team'], 'Team'])
    expect(frame('markdown')).toBeNull()
  })

  it('a link into an open Planner is taken once', async () => {
    await load()
    await go('planner')
    await go('team')
    await go({ view: 'planner', filter: 'habits' })
    expect(current()).toBe('Planner')
    expect(window.NexusMDNav).toBeNull()
  })

  it('the sidebar, number keys and openSettings open tabs', async () => {
    await load()
    await doing(() => fireEvent.click([...root.querySelectorAll('aside button')].find(b => b.textContent.startsWith('Documents'))))
    expect(labels()).toEqual(['Dashboard', 'Documents'])
    await doing(() => fireEvent.keyDown(document.body, { key: '1' }))
    expect(current()).toBe('Dashboard')
    const { OPEN_SETTINGS_EVENT } = await import('@nexusmd/ui')
    await doing(() => window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT, { detail: {} })))
    expect([labels().length, current()]).toEqual([3, 'Settings'])
  })

  it('a one-screen install has no strip, keeps its window buttons, and saves no tabs', async () => {
    vi.resetModules()
    const real = await vi.importActual('./shell/registry.js')
    vi.doMock('./shell/registry.js', () => ({ ...real, registry: real.buildRegistry(['notes']) }))
    await load()
    expect(strip()).toBeNull()
    expect(root.querySelector('header .wc-btn')).toBeTruthy()
    expect(root.querySelector('h1').textContent).toBe('Notes')
    expect(Object.keys(localStorage).filter(k => k.endsWith('tabs'))).toEqual([])
  })
})
