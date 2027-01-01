// Two screens side by side, in the whole shell.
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


const split = (panes, current, over = {}) => save({ open: ['dashboard', 'markdown', 'team'], current, panes, ratio: 0.5, ...over })
const pane = id => frame(id)?.dataset.pane
const shows = () => frames().filter(id => frame(id).style.display !== 'none')
const saved = () => JSON.parse(localStorage.getItem(KEY))
const typeIn = () => frame('markdown').querySelector('textarea')
const press = (key, over) => doing(() => fireEvent.keyDown(document.activeElement || document.body, { key, ctrlKey: true, ...over }))

describe('two screens side by side', () => {
  it('shows both saved panes and mounts only those', async () => {
    split(['markdown', 'team'], 'team', { ratio: 0.3 })
    await load()
    expect([frames().sort(), shows().sort(), pane('team'), pane('markdown')]).toEqual([['markdown', 'team'], ['markdown', 'team'], 'current', 'other'])
    expect([frame('markdown').style.order, frame('team').style.order]).toEqual(['1', '3'])
    expect(current()).toBe('Team')
    expect(saved()).toMatchObject({ panes: ['markdown', 'team'], ratio: 0.3 })
  })

  it('closing a pane keeps its tab, what is typed, and the other pane', async () => {
    split(['markdown', 'team'], 'team')
    await load()
    const editor = typeIn(), team = frame('team').firstElementChild
    await doing(() => fireEvent.change(editor, { target: { value: 'my words' } }))
    await doing(() => fireEvent.click(within(root).getByRole('button', { name: 'Close the left pane' })))
    expect([labels(), current(), shows(), pane('team')]).toEqual([['Dashboard', 'Documents', 'Team'], 'Team', ['team'], undefined])
    expect([typeIn(), typeIn().value, frame('team').firstElementChild]).toEqual([editor, 'my words', team])
    expect(saved().panes).toBeNull()
  })

  it('a click or focus inside a pane puts it in use', async () => {
    split(['markdown', 'team'], 'team')
    await load()
    await doing(() => fireEvent.pointerDown(frame('markdown')))
    expect([current(), pane('markdown'), pane('team')]).toEqual(['Documents', 'current', 'other'])
    await doing(() => frame('team').focus())
    expect(current()).toBe('Team')
  })

  it('a picked screen takes the pane in use; one on show only takes over', async () => {
    split(['markdown', 'team'], 'team')
    await load()
    await doing(() => fireEvent.click(tab('Dashboard')))
    expect(saved()).toMatchObject({ panes: ['markdown', 'dashboard'], current: 'dashboard' })
    await go('markdown')
    expect(saved()).toMatchObject({ panes: ['markdown', 'dashboard'], current: 'markdown' })
    await go('notes')
    expect(saved()).toMatchObject({ panes: ['notes', 'dashboard'], current: 'notes' })
  })

  it('typing follows the pane in use, and focus in the strip stays there', async () => {
    split(['markdown', 'team'], 'markdown')
    await load()
    await doing(() => typeIn().focus())
    await press('PageDown')
    expect(current()).toBe('Team')
    expect(frame('team').contains(document.activeElement)).toBe(true)
    await doing(() => tab('Team').focus())
    await press('PageUp')
    expect([current(), document.activeElement]).toEqual(['Documents', tab('Team')])
  })

  it('a narrow window shows the pane in use, and both again when it widens, without remounting', async () => {
    let width = 1200
    const observed = new Set()
    vi.stubGlobal('ResizeObserver', class { constructor(cb) { this.cb = cb } observe(el) { observed.add([el, this.cb]) } disconnect() {} })
    const real = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth')
    Object.defineProperty(Element.prototype, 'clientWidth', { configurable: true, get() { return width } })
    const resize = w => doing(() => { width = w; for (const [el, cb] of observed) if (el.isConnected) cb([{ target: el, contentRect: { width: w } }]) })
    try {
      split(['markdown', 'team'], 'team')
      await load()
      expect([shows().length, frame('markdown').style.flex]).toEqual([2, '0 0 597px'])
      const editor = typeIn()
      await resize(805)
      expect([shows(), pane('team')]).toEqual([['team'], undefined])
      expect(root.querySelector('[role="separator"][aria-label="Resize panes"]')).toBeNull()
      await resize(806)
      expect([shows().length, typeIn()]).toEqual([2, editor])
    } finally { Object.defineProperty(Element.prototype, 'clientWidth', real); vi.unstubAllGlobals() }
  })

  it('switching an app off ends its split', async () => {
    split(['markdown', 'team'], 'markdown')
    await load()
    const { setDisabledApps } = await import('./shell/apps-disabled.js')
    await doing(() => setDisabledApps(['documents']))
    expect([labels(), current(), shows(), saved().panes]).toEqual([['Dashboard', 'Team'], 'Team', ['team'], null])
  })

  it('tells each screen whether it is in use and whether it is on show', async () => {
    const got = {}
    vi.doMock('./shell/modules.js', async importOriginal => {
      const real = await importOriginal()
      return { ...real, moduleView: id => ({ active, visible, paneWidth }) => { got[id] = { active, visible, paneWidth }; return null } }
    })
    try {
      split(['markdown', 'team'], 'team')
      await load()
      await go('notes')
      await doing(() => fireEvent.click(tab('Documents')))
      expect(got).toEqual({ markdown: { active: true, visible: true }, notes: { active: false, visible: true }, team: { active: false, visible: false } })
    } finally { vi.doUnmock('./shell/modules.js') }
  })

  it('the refresh countdown shows once, in the left header', async () => {
    split(['team', 'markdown'], 'markdown')
    await load()
    const pauses = [...root.querySelectorAll('button[title$="auto-refresh"]')]
    expect(pauses).toHaveLength(1)
    expect(pauses[0].closest('.pane-head').textContent).toContain('Team')
  })

  const menu = () => document.querySelector('[role="menu"]')
  const items = () => [...menu().querySelectorAll('[role="menuitem"]')].map(i => [i.textContent, i.disabled])
  const openMenu = name => doing(() => fireEvent.contextMenu(tab(name), { clientX: 30, clientY: 12 }))
  const pick = name => doing(() => fireEvent.click(within(menu()).getByRole('menuitem', { name })))

  it('a tab\'s menu opens it beside the one in use, and closes the split', async () => {
    save({ open: ['dashboard', 'markdown', 'team'], current: 'markdown' })
    await load()
    await openMenu('Team')
    expect(items()).toEqual([['Open beside', false], ['Close', false]])
    expect(document.activeElement.textContent).toBe('Open beside')
    await pick('Open beside')
    expect(menu()).toBeNull()
    expect(saved()).toMatchObject({ panes: ['markdown', 'team'], current: 'team' })
    await openMenu('Documents')
    expect(items()[0]).toEqual(['Close split', false])
    await pick('Close split')
    expect(saved()).toMatchObject({ panes: null, current: 'team' })
    await openMenu('Dashboard')
    await pick('Close')
    expect(labels()).toEqual(['Documents', 'Team'])
  })

  it('the menu moves with the arrows, closes on Escape and gives the focus back; a single tab has nothing to open beside', async () => {
    await load()
    await openMenu('Dashboard')
    expect(items()).toEqual([['Open beside', true], ['Close', true]])
    await doing(() => fireEvent.keyDown(menu(), { key: 'Escape' }))
    await go('markdown')
    await openMenu('Documents')
    await doing(() => fireEvent.keyDown(document.activeElement, { key: 'ArrowDown' }))
    expect(document.activeElement.textContent).toBe('Close')
    await doing(() => fireEvent.keyDown(document.activeElement, { key: 'ArrowDown' }))
    expect(document.activeElement.textContent).toBe('Open beside')
    await doing(() => fireEvent.keyDown(document.activeElement, { key: 'Escape' }))
    expect([menu(), document.activeElement]).toEqual([null, tab('Documents')])
    await openMenu('Documents')
    await doing(() => fireEvent.pointerDown(document.body))
    expect(menu()).toBeNull()
  })

  it('a tab dropped on the right opens beside; the place for it is there only while a tab is dragged', async () => {
    const dataTransfer = { setData() {}, types: [] }
    const zone = () => root.querySelector('.split-drop')
    await load()
    await doing(() => fireEvent.dragStart(tab('Dashboard'), { dataTransfer }))
    expect(zone()).toBeNull() // the only tab
    await doing(() => fireEvent.dragEnd(tab('Dashboard'), { dataTransfer }))
    await go('markdown')
    expect(zone()).toBeNull()
    await doing(() => fireEvent.dragStart(tab('Dashboard'), { dataTransfer }))
    expect(fireEvent.dragOver(zone(), { dataTransfer })).toBe(false)
    await doing(() => fireEvent.drop(zone(), { dataTransfer }))
    await doing(() => fireEvent.dragEnd(tab('Dashboard'), { dataTransfer }))
    expect([saved().panes, zone()]).toEqual([['markdown', 'dashboard'], null])
    await doing(() => fireEvent.dragStart(tab('Documents'), { dataTransfer }))
    await doing(() => fireEvent.dragEnd(tab('Documents'), { dataTransfer })) // let go elsewhere, or Escape
    expect([saved().panes, zone()]).toEqual([['markdown', 'dashboard'], null])
  })

  it('Ctrl+\\ toggles the split and keeps you where you are, but not under a dialog', async () => {
    await load()
    await press('\\')
    expect(saved().panes).toBeNull()
    await go('team')
    await go('markdown')
    await press('\\')
    expect(saved()).toMatchObject({ panes: ['markdown', 'team'], current: 'markdown' })
    await press('\\')
    expect(saved()).toMatchObject({ panes: null, current: 'markdown' })
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    document.body.appendChild(dialog)
    await press('\\')
    dialog.remove()
    const taken = e => e.preventDefault()
    document.body.addEventListener('keydown', taken)
    await doing(() => fireEvent.keyDown(document.body, { key: '\\', ctrlKey: true }))
    document.body.removeEventListener('keydown', taken)
    expect(saved().panes).toBeNull()
  })

  it('splitting without the room says so', async () => {
    const real = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth')
    Object.defineProperty(Element.prototype, 'clientWidth', { configurable: true, get: () => 700 })
    try {
      await load()
      await go('markdown')
      await press('\\')
      expect(shows()).toEqual(['markdown'])
      expect(document.body.textContent).toContain('Widen the window to see both screens')
    } finally { Object.defineProperty(Element.prototype, 'clientWidth', real) }
  })
})
