import React from 'react'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'

vi.mock('@capacitor/core', () => ({ CapacitorHttp: undefined }))

const fake = vi.hoisted(() => {
  const dirs = {
    '/': [{ name: 'src', path: '/src', isFolder: true }, { name: 'a.txt', path: '/a.txt', isFolder: false }],
    '/src': [{ name: 'deep', path: '/src/deep', isFolder: true }, { name: 'b.js', path: '/src/b.js', isFolder: false }],
    '/src/deep': [{ name: 'c.js', path: '/src/deep/c.js', isFolder: false }],
  }
  return {
    backend: {
      listRepos: async () => ({ repos: [{ id: 'r1', name: 'alpha', project: 'P', provider: 'ado' }], errors: [] }),
      listBranches: async () => [{ name: 'main', isDefault: true }, { name: 'dev', isDefault: false }],
      listItems: async (_r, _b, path) => dirs[path] || [],
      getFile: async (_r, _b, path) => `contents of ${path}`,
      listCommits: async () => [{ id: 'c1', shortId: 'c1', message: 'First change', author: 'me', date: '2026-11-01T10:00:00Z' }],
    },
  }
})
vi.mock('./git-backend.js', async orig => ({ ...(await orig()), makeGitBackend: () => fake.backend }))

import { GitView, forgetOpenFiles } from './git-view.jsx'

beforeEach(() => { localStorage.clear(); forgetOpenFiles(); window.history.replaceState(null, '', '/git') })
afterEach(cleanup)

const wait = ms => new Promise(r => setTimeout(r, ms))
// The system back gesture: history moves, and the page hears popstate.
const swipeBack = async () => { window.history.back(); await wait(30) }
const click = async text => { fireEvent.click(await screen.findByText(text)) }
const repoList = () => document.querySelector('input[type=search]')
const openFileB = async () => {
  await click('alpha'); await click('src'); await click('b.js')
  await screen.findByText('contents of /src/b.js')
}

describe('GitView and the back gesture', () => {
  it('goes back one layer at a time: file, folder, repo root, repo list', async () => {
    render(<GitView />)
    await openFileB()
    await swipeBack()
    // The folder the file was opened from.
    expect(await screen.findByText('deep')).toBeTruthy()
    expect(screen.queryByText('contents of /src/b.js')).toBeNull()
    await swipeBack()
    expect(await screen.findByText('a.txt')).toBeTruthy()
    expect(screen.queryByText('deep')).toBeNull()
    await swipeBack()
    await waitFor(() => expect(repoList()).toBeTruthy())
  })

  it('the Back buttons take the same path, so the history matches what is on screen', async () => {
    render(<GitView />)
    await openFileB()
    fireEvent.click(screen.getByLabelText('Back'))
    expect(await screen.findByText('deep')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Back to repositories'))
    await waitFor(() => expect(repoList()).toBeTruthy())
    expect(screen.queryByText('a.txt')).toBeNull()
    expect(window.history.state?.git ?? null).toBeNull()
  })

  it('Back to repositories climbs out of a deep folder in one step', async () => {
    render(<GitView />)
    await click('alpha'); await click('src'); await click('deep')
    await screen.findByText('c.js')
    fireEvent.click(screen.getByLabelText('Back to repositories'))
    await waitFor(() => expect(repoList()).toBeTruthy())
    expect(window.history.state?.git ?? null).toBeNull()
  })

  it('a sheet closes with the gesture and leaves the repo open', async () => {
    render(<GitView />)
    await click('alpha')
    fireEvent.click(await screen.findByText('main'))
    expect(await screen.findByText('Switch branch')).toBeTruthy()
    await swipeBack()
    await waitFor(() => expect(screen.queryByText('Switch branch')).toBeNull())
    expect(screen.getByText('a.txt')).toBeTruthy()
  })

  it('picking a branch leaves no sheet behind to come back to', async () => {
    render(<GitView />)
    await click('alpha')
    fireEvent.click(await screen.findByText('main'))
    fireEvent.click(await screen.findByText('dev'))
    await waitFor(() => expect(screen.queryByText('Switch branch')).toBeNull())
    // The repo shows the new branch, and one swipe leaves it for the list.
    expect(screen.getByText('dev')).toBeTruthy()
    await swipeBack()
    await waitFor(() => expect(repoList()).toBeTruthy())
    expect(screen.queryByText('Switch branch')).toBeNull()
  })

  it('switching between Files and Commits is not a place to go back to', async () => {
    render(<GitView />)
    await click('alpha')
    fireEvent.click(await screen.findByText('Commits'))
    expect(await screen.findByText('First change')).toBeTruthy()
    await swipeBack()
    await waitFor(() => expect(repoList()).toBeTruthy())
  })

  it('a commit sheet closes with the gesture, on the Commits tab', async () => {
    render(<GitView />)
    await click('alpha')
    fireEvent.click(await screen.findByText('Commits'))
    fireEvent.click(await screen.findByText('First change'))
    expect(await screen.findByText('Author: me')).toBeTruthy()
    await swipeBack()
    await waitFor(() => expect(screen.queryByText('Author: me')).toBeNull())
    expect(screen.getByText('First change')).toBeTruthy()
  })

  it('finds its place again after another tab was visited and the gesture came back', async () => {
    const first = render(<GitView />)
    await openFileB()
    first.unmount()
    // Another tab: its own history entry, then back to the one the file was opened in.
    window.history.pushState(null, '', '/work')
    await swipeBack()
    render(<GitView />)
    expect(await screen.findByText('contents of /src/b.js')).toBeTruthy()
    await swipeBack()
    expect(await screen.findByText('deep')).toBeTruthy()
  })
})

describe('GitView opened from a Home shortcut', () => {
  const link = (over = {}) => ({
    target: 'git', kind: 'file', path: '/src/b.js', repo: { provider: 'ado', name: 'alpha', project: 'P' }, ...over,
  })
  afterEach(() => { window.NexusMDNav = null })

  it('opens the file in the repo the shortcut names, found by identity rather than id', async () => {
    window.NexusMDNav = { view: 'git', target: link({ repo: { provider: 'local', name: 'alpha' } }) }
    render(<GitView />)
    expect(await screen.findByText('contents of /src/b.js')).toBeTruthy()
    expect(window.NexusMDNav.target).toBeNull() // taken once
  })

  it('going back from the file lands in its folder, then the repo root', async () => {
    window.NexusMDNav = { view: 'git', target: link() }
    render(<GitView />)
    await screen.findByText('contents of /src/b.js')
    fireEvent.click(screen.getByLabelText('Back'))
    expect(await screen.findByText('deep')).toBeTruthy()
    expect(screen.queryByText('contents of /src/b.js')).toBeNull()
  })

  it('opens a folder shortcut at that folder', async () => {
    window.NexusMDNav = { view: 'git', target: link({ kind: 'folder', path: '/src/deep' }) }
    render(<GitView />)
    expect(await screen.findByText('c.js')).toBeTruthy()
  })

  it('uses the branch the shortcut names', async () => {
    const listItems = vi.spyOn(fake.backend, 'listItems')
    window.NexusMDNav = { view: 'git', target: link({ kind: 'folder', path: '/src', branch: 'dev' }) }
    render(<GitView />)
    await screen.findByText('b.js')
    expect(listItems.mock.calls.some(c => c[1] === 'dev')).toBe(true)
    expect(listItems.mock.calls.some(c => c[1] === 'main')).toBe(false)
    listItems.mockRestore()
  })

  it('says so, and shows the repo list, when its repository is not on this device', async () => {
    const onFlash = vi.fn()
    window.NexusMDNav = { view: 'git', target: link({ repo: { provider: 'github', name: 'zed', fullName: 'x/zed' } }) }
    render(<GitView onFlash={onFlash} />)
    await waitFor(() => expect(repoList()).toBeTruthy())
    expect(onFlash).toHaveBeenCalledWith('That repository is not available on this device')
  })

  it('ignores a target meant for another screen and leaves it for that screen', async () => {
    window.NexusMDNav = { view: 'git', target: { target: 'doc', tool: 'json', docId: 'd' } }
    render(<GitView />)
    await waitFor(() => expect(repoList()).toBeTruthy())
    expect(window.NexusMDNav.target).toEqual({ target: 'doc', tool: 'json', docId: 'd' })
  })
})

describe('GitView: Pin to Home', () => {
  const pinned = []
  const onPin = e => pinned.push(e.detail)
  beforeEach(() => { pinned.length = 0; window.addEventListener('nexusmd:pin-shortcut', onPin) })
  afterEach(() => window.removeEventListener('nexusmd:pin-shortcut', onPin))

  it('pins an open file, naming the repository by who owns it', async () => {
    render(<GitView />)
    await openFileB()
    fireEvent.click(screen.getByLabelText('Pin to Home'))
    expect(pinned).toEqual([{ target: 'git', kind: 'file', path: '/src/b.js', repo: { provider: 'ado', name: 'alpha', project: 'P' } }])
  })

  it('pins the folder being browsed', async () => {
    render(<GitView />)
    await click('alpha'); await click('src'); await screen.findByText('b.js')
    fireEvent.click(screen.getByLabelText('Pin this folder to Home'))
    expect(pinned).toEqual([{ target: 'git', kind: 'folder', path: '/src', repo: { provider: 'ado', name: 'alpha', project: 'P' } }])
  })

  it('pins the root as the whole repository', async () => {
    render(<GitView />)
    await click('alpha'); await screen.findByText('a.txt')
    fireEvent.click(screen.getByLabelText('Pin this folder to Home'))
    expect(pinned.at(-1)).toMatchObject({ kind: 'folder', path: '/' })
  })

  it('leaves the branch out on the default branch, and names it on any other', async () => {
    render(<GitView />)
    await click('alpha'); await screen.findByText('a.txt')
    fireEvent.click(screen.getByLabelText('Pin this folder to Home'))
    expect(pinned.at(-1)).not.toHaveProperty('branch')
    fireEvent.click(screen.getByRole('button', { name: /main/ }))
    fireEvent.click(await screen.findByText('dev'))
    await screen.findByRole('button', { name: /dev/ })
    fireEvent.click(screen.getByLabelText('Pin this folder to Home'))
    expect(pinned.at(-1).branch).toBe('dev')
  })

  it('offers no pin on the repository list or the Commits tab', async () => {
    render(<GitView />)
    await screen.findByText('alpha')
    expect(screen.queryByLabelText('Pin this folder to Home')).toBeNull()
    await click('alpha'); await screen.findByText('a.txt')
    fireEvent.click(screen.getByText('Commits'))
    await screen.findByText('First change')
    expect(screen.queryByLabelText('Pin this folder to Home')).toBeNull()
  })
})

describe('GitView open files', () => {
  const chips = () => [...document.querySelectorAll('[aria-label="Open files"] [role="tab"]')].map(t => t.textContent.replace('×', '').trim())
  const chip = name => [...document.querySelectorAll('[aria-label="Open files"] [role="tab"]')].find(t => t.textContent.includes(name))
  const openC = async () => { await click('deep'); await click('c.js'); await screen.findByText('contents of /src/deep/c.js') }

  it('opening a second file adds a chip; tapping a chip switches without fetching again', async () => {
    const get = vi.spyOn(fake.backend, 'getFile')
    render(<GitView />)
    await openFileB()
    fireEvent.click(screen.getByLabelText('Back'))
    await openC()
    expect(chips()).toEqual(['b.js', 'c.js'])
    const calls = get.mock.calls.length
    fireEvent.click(chip('b.js'))
    expect(await screen.findByText('contents of /src/b.js')).toBeTruthy()
    expect(get.mock.calls.length).toBe(calls)
    get.mockRestore()
  })

  it('an open file reopens its chip rather than adding one', async () => {
    render(<GitView />)
    await openFileB()
    fireEvent.click(screen.getByLabelText('Back'))
    await click('b.js')
    await screen.findByText('contents of /src/b.js')
    expect(chips()).toEqual(['b.js'])
  })

  it('closing a chip shows the neighbour', async () => {
    render(<GitView />)
    await openFileB()
    fireEvent.click(screen.getByLabelText('Back'))
    await openC()
    fireEvent.click(screen.getByRole('button', { name: 'Close c.js' }))
    expect(await screen.findByText('contents of /src/b.js')).toBeTruthy()
    expect(chips()).toEqual(['b.js'])
  })

  it('Back keeps the open files and the folder offers them again', async () => {
    render(<GitView />)
    await openFileB()
    fireEvent.click(screen.getByLabelText('Back'))
    await openC()
    fireEvent.click(screen.getByLabelText('Back'))
    await click('Open files (2)')
    expect(await screen.findByText('contents of /src/deep/c.js')).toBeTruthy()
  })

  it('each chip keeps its wrap', async () => {
    render(<GitView />)
    await openFileB()
    fireEvent.click(screen.getByTitle('Wrap lines'))
    fireEvent.click(screen.getByLabelText('Back'))
    await openC()
    expect(document.querySelector('.m-code.wrap')).toBeNull()
    fireEvent.click(chip('b.js'))
    await screen.findByText('contents of /src/b.js')
    expect(document.querySelector('.m-code.wrap')).toBeTruthy()
  })

  it('the repo, back on the same branch, offers its open files again', async () => {
    render(<GitView />)
    await openFileB()
    fireEvent.click(screen.getByLabelText('Back'))
    fireEvent.click(await screen.findByLabelText('Back to repositories'))
    await waitFor(() => expect(repoList()).toBeTruthy())
    fireEvent.click((await screen.findAllByText('alpha'))[0])
    expect(await screen.findByText('Open files (1)')).toBeTruthy()
  })

  it('the open files survive leaving the Repos screen and coming back', async () => {
    const first = render(<GitView />)
    await openFileB()
    first.unmount()
    window.history.replaceState(null, '', '/git')
    render(<GitView />)
    fireEvent.click((await screen.findAllByText('alpha'))[0])
    expect(await screen.findByText('Open files (1)')).toBeTruthy()
  })

  it('eight chips at most', async () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ name: `f${i}.txt`, path: `/f${i}.txt`, isFolder: false }))
    const list = vi.spyOn(fake.backend, 'listItems').mockImplementation(async () => many)
    render(<GitView />)
    await click('alpha')
    for (let i = 0; i < 10; i++) {
      await click(`f${i}.txt`)
      await screen.findByText(`contents of /f${i}.txt`)
      fireEvent.click(screen.getByLabelText('Back'))
      await screen.findByText('f0.txt')
    }
    expect(screen.getByText('Open files (8)')).toBeTruthy()
    list.mockRestore()
  })
})

describe('GitView open files and the back gesture', () => {
  const chip = name => [...document.querySelectorAll('[aria-label="Open files"] [role="tab"]')].find(t => t.textContent.includes(name))

  it('back after switching chips goes to the folder', async () => {
    render(<GitView />)
    await openFileB()
    fireEvent.click(screen.getByLabelText('Back'))
    await click('deep'); await click('c.js'); await screen.findByText('contents of /src/deep/c.js')
    const depth = window.history.length
    fireEvent.click(chip('b.js'))
    await screen.findByText('contents of /src/b.js')
    fireEvent.click(chip('c.js'))
    await screen.findByText('contents of /src/deep/c.js')
    expect(window.history.length).toBe(depth)
    await swipeBack()
    expect(await screen.findByText('c.js')).toBeTruthy()
    expect(screen.queryByText('contents of /src/deep/c.js')).toBeNull()
  })

  it('closing the last chip goes back', async () => {
    render(<GitView />)
    await openFileB()
    fireEvent.click(screen.getByRole('button', { name: 'Close b.js' }))
    expect(await screen.findByText('deep')).toBeTruthy()
    expect(screen.queryByText('contents of /src/b.js')).toBeNull()
  })

  it('closing the current chip shows its neighbour, and Back does not bring the closed file back', async () => {
    render(<GitView />)
    await openFileB()
    fireEvent.click(screen.getByLabelText('Back'))
    await click('deep'); await click('c.js'); await screen.findByText('contents of /src/deep/c.js')
    fireEvent.click(screen.getByRole('button', { name: 'Close c.js' }))
    await screen.findByText('contents of /src/b.js')
    await swipeBack()
    // b.js's own folder, /src (Back goes to the folder of the file showing), and never c.js again.
    expect(await screen.findByText('deep')).toBeTruthy()
    expect(screen.queryByText('contents of /src/deep/c.js')).toBeNull()
  })

})

describe('GitView open files: review fixes', () => {
  const chip = name => [...document.querySelectorAll('[aria-label="Open files"] [role="tab"]')].find(t => t.textContent.includes(name))

  it('Back after switching to a file in another folder lands in that file\'s folder', async () => {
    render(<GitView />)
    await openFileB()
    fireEvent.click(screen.getByLabelText('Back'))
    await click('deep'); await click('c.js'); await screen.findByText('contents of /src/deep/c.js')
    fireEvent.click(chip('b.js'))
    await screen.findByText('contents of /src/b.js')
    await swipeBack()
    // /src: its own folder, which lists deep and b.js (not /src/deep, which lists c.js).
    expect(await screen.findByText('deep')).toBeTruthy()
    expect(screen.queryByText('c.js')).toBeNull()
  })

  it('scrolling a file does not redraw the screen', async () => {
    let commits = 0
    render(<React.Profiler id="g" onRender={() => { commits++ }}><GitView /></React.Profiler>)
    await openFileB()
    const screenEl = document.querySelector('.m-screen')
    await wait(20)
    const before = commits
    for (let i = 1; i <= 5; i++) { screenEl.scrollTop = i * 40; fireEvent.scroll(screenEl) }
    await wait(20)
    expect(commits).toBe(before)
  })

  it('a file tapped in its folder is read afresh; only a chip switch uses what was read', async () => {
    const get = vi.spyOn(fake.backend, 'getFile')
    render(<GitView />)
    await openFileB()
    fireEvent.click(screen.getByLabelText('Back'))
    await click('b.js')
    await screen.findByText('contents of /src/b.js')
    expect(get.mock.calls.filter(c => c[2] === '/src/b.js')).toHaveLength(2)
    get.mockRestore()
  })
})
