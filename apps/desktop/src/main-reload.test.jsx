// Reloading the window (Ctrl+R, View > Reload) keeps the screen it was on instead of starting over
// on the first one.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { act } from 'react'

const tick = (ms = 80) => new Promise(r => setTimeout(r, ms))
const headings = () => [...document.querySelectorAll('h1,h2')].map(h => h.textContent.trim())
const go = async (view) => {
  await act(async () => { window.dispatchEvent(new CustomEvent('nexusmd:navigate', { detail: view })); await tick() })
}
// A reload: the page and its modules start again; the saved tabs survive.
const load = async () => {
  vi.resetModules()
  document.body.innerHTML = '<div id="root"></div>'
  await act(async () => { await import('./main.jsx'); await tick() })
}

describe('reloading the main window', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.sessionStorage.clear()
    window.localStorage.setItem('nexusmd.profiles', JSON.stringify([{ id: 'P1', name: 'Work', initials: 'WK', color: '#9a7e22', type: 'ado', createdAt: 1 }]))
    window.localStorage.setItem('nexusmd.activeProfileId', 'P1')
    window.localStorage.setItem('nexusmd.account.optOut', '1')
  })

  it('stays on the screen it was on', async () => {
    await load()
    await go('markdown')
    expect(headings()).toContain('Documents')

    await load()
    expect(headings()).toContain('Documents')
    expect(headings()).not.toContain('Dashboard')
  })

  it('ignores a remembered screen no installed app owns', async () => {
    window.localStorage.setItem('nexusmd.p.P1.tabs', JSON.stringify({ open: ['no-such-app'], current: 'no-such-app' }))
    await load()
    expect(headings()).toContain('Dashboard')
  })
})
