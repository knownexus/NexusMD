import { describe, it, expect, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { buildWidgetSnapshot, pushWidgetSnapshot, routeWidgetLink, takeDoneTasks, markTasksDone, takeDoneNotes, saveDoneNotes, NOTES_CHANGED_EVENT } from './home-screen-widgets.js'

const link = { id: 'w1', type: 'link', config: { target: 'git', kind: 'file', path: '/README.md', repo: { provider: 'github', name: 'NexusMD', fullName: 'knownexus/NexusMD' } } }

describe('buildWidgetSnapshot', () => {
  it('counts open tasks and lists the first few', () => {
    const tasks = Array.from({ length: 12 }, (_, i) => ({ id: i, task: `t${i}`, priority: '3 - Medium', status: i === 0 ? 'Done' : 'To Do' }))
    const s = buildWidgetSnapshot({ tasks, now: 5 })
    expect(s.updatedAt).toBe(5)
    expect(s.tasks.open).toBe(11)
    expect(s.tasks.items).toHaveLength(8)
    expect(s.tasks.items[0].title).toBe('t1')
  })
  it('leaves confidential tasks out (a widget shows on a locked phone)', () => {
    const s = buildWidgetSnapshot({ tasks: [{ id: 'a', title: 'Secret', status: 'To Do', confidential: true }, { id: 'b', title: 'Open', status: 'To Do' }] })
    expect(s.tasks.items.map(t => t.title)).toEqual(['Open'])
    expect(s.tasks.open).toBe(1)
  })
  it('never exposes confidential notes', () => {
    const s = buildWidgetSnapshot({ notes: [{ id: 1, title: 'Secret', confidential: true }, { id: 2, title: '', body: '# Hello world' }] })
    expect(s.notes.items).toEqual([{ id: '2', title: 'Hello world', updatedAt: 0 }])
  })
  it('summarises active, non-draft PRs and failed builds', () => {
    const s = buildWidgetSnapshot({ prs: [{ id: 1, title: 'A', status: 'active' }, { id: 2, title: 'B', status: 'active', draft: true }, { id: 3, title: 'C', status: 'merged' }], builds: [{ status: 'failed' }, { status: 'success' }] })
    expect(s.git).toEqual({ openPrs: 1, failedBuilds: 1, items: [{ id: '1', title: 'A', state: '' }] })
  })
  it('lists only valid link widgets', () => {
    const s = buildWidgetSnapshot({ homeWidgets: [link, { id: 'x', type: 'link', config: {} }, { id: 'y', type: 'stats' }] })
    expect(s.links).toHaveLength(1)
    expect(s.links[0]).toMatchObject({ id: 'w1', kind: 'file' })
  })
  it('tolerates missing or malformed input', () => {
    expect(() => buildWidgetSnapshot({ tasks: null, notes: 'x', prs: undefined, homeWidgets: {} })).not.toThrow()
    expect(buildWidgetSnapshot().tasks.open).toBe(0)
  })
})

describe('pushWidgetSnapshot', () => {
  it('sends JSON to the plugin', async () => {
    const plugin = { setSnapshot: vi.fn().mockResolvedValue() }
    expect(await pushWidgetSnapshot({ v: 1 }, plugin)).toBe(true)
    expect(plugin.setSnapshot).toHaveBeenCalledWith({ json: '{"v":1}' })
  })
  it('is false without a plugin or when it fails', async () => {
    expect(await pushWidgetSnapshot({}, null)).toBe(false)
    expect(await pushWidgetSnapshot({}, { setSnapshot: () => Promise.reject(new Error('x')) })).toBe(false)
  })
})

describe('routeWidgetLink', () => {
  it('maps page widgets to views', () => {
    expect(routeWidgetLink('nexusmd://widget/tasks')).toEqual({ view: 'planner' })
    expect(routeWidgetLink('nexusmd://widget/notes')).toEqual({ view: 'notes' })
    expect(routeWidgetLink('nexusmd://widget/git')).toEqual({ view: 'pr' })
  })
  it('resolves a link widget to its target', () => {
    expect(routeWidgetLink('nexusmd://widget/link?id=w1', [link]).target).toMatchObject({ target: 'git', path: '/README.md' })
    expect(routeWidgetLink('nexusmd://widget/link?id=gone', [link]).target).toBeUndefined()
  })
  it('ignores other addresses', () => {
    expect(routeWidgetLink('nexusmd://oauth/google')).toBeNull()
    expect(routeWidgetLink('https://example.com/widget/tasks')).toBeNull()
    expect(routeWidgetLink('nonsense')).toBeNull()
  })
})

describe('widget actions', () => {
  it('routes the + buttons to a new task and a new note', () => {
    // filter 'tasks' makes the Planner switch to the group holding My tasks and scroll to it (its pendingFilter).
    expect(routeWidgetLink('nexusmd://widget/tasks/new')).toEqual({ view: 'planner', action: 'new-task', filter: 'tasks' })
    expect(routeWidgetLink('nexusmd://widget/notes/new')).toEqual({ view: 'notes', action: 'new-note' })
    expect(routeWidgetLink('nexusmd://widget/tasks')).toEqual({ view: 'planner' })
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

describe('ticks reach the tasks store', () => {
  it('marks the ticked tasks Done and counts the ones it changed', () => {
    const calls = []
    const store = { getTasks: () => [{ id: 't1', status: 'To Do' }, { id: 't2', status: 'Done' }], setStatus: (...a) => calls.push(a) }
    expect(markTasksDone(['t1', 't2', 'gone'], store)).toBe(1)
    expect(calls).toEqual([['t1', 'Done']])
  })
})

describe('the app takes the ticks', () => {
  const app = fs.readFileSync(path.resolve(import.meta.dirname, 'app.jsx'), 'utf8')
  it('treats the widget\'s event as a hint to take (and clear) the ticks, never applying the event\'s ids itself', () => {
    // Applying the event's ids would leave them pending, so the next take would apply them again (re-closing a task the
    // user reopened in between).
    expect(app).toMatch(/addListener\?\.\('widgetTaskDone', \(\) => take\(\)\)/)
  })
  it('gives the ticks to the tasks store', () => {
    expect(app).toMatch(/markTasksDone\(ids, tasksStore\)/)
  })
  it('adds a task from a note to the tasks store, in this week', () => {
    expect(app).toMatch(/tasksStore\.add\(\{ title, priority: '3 - Medium', week: weekKey\(new Date\(\)\) \}\)/)
  })
  it('counts the Planner badge from the tasks store', () => {
    expect(app).toMatch(/planner: openTaskCount\(allTasks, weekKey\(new Date\(\)\)\)/)
  })
})

describe('the app opens the + where it belongs', () => {
  const app = fs.readFileSync(path.resolve(import.meta.dirname, 'app.jsx'), 'utf8')
  it('passes the route\'s filter with the navigation', () => {
    expect(app).toMatch(/\.\.\.\(r\.filter \? \{ filter: r\.filter \} : \{\}\)/)
  })
})

describe('the snapshot for all four widgets', () => {
  it('lists open notes only, each with when it last changed (the Notes widget shows its age)', () => {
    const s = buildWidgetSnapshot({ notes: [
      { id: 'a', title: 'Open', status: 'open', updatedAt: '2026-12-01T10:00:00.000Z' },
      { id: 'b', title: 'Done', status: 'done', updatedAt: '2026-12-01T10:00:00.000Z' },
      { id: 'c', title: 'Old style, no status' },
    ] })
    expect(s.notes.items).toEqual([
      { id: 'a', title: 'Open', updatedAt: Date.parse('2026-12-01T10:00:00.000Z') },
      { id: 'c', title: 'Old style, no status', updatedAt: 0 },
    ])
  })

  it('gives each open PR its review state for me: needs me, changes asked, approved, or none', () => {
    // As the app holds them (ADO and GitHub mappers): ids in `reviewers`, votes in `reviewerDetails`.
    const pr = (id, title, votes) => ({ id, title, status: 'active', reviewers: votes.map((_, i) => `r${i}`),
      reviewerDetails: votes.map((vote, i) => ({ id: `r${i}`, name: `R ${i}`, vote })) })
    const prs = [
      pr(1, 'Mine to review', [0]),
      pr(2, 'Changes asked', [-10, 10]),
      pr(3, 'Waiting for author', [-5]),
      pr(4, 'Approved', [10, 5]),
      pr(5, 'Nothing yet', []),
    ]
    const s = buildWidgetSnapshot({ prs, needsMe: p => p.id === 1 })
    expect(s.git.items.map(i => i.state)).toEqual(['needs', 'changes', 'changes', 'approved', ''])
    expect(buildWidgetSnapshot({ prs }).git.items[0].state).toBe('')
  })
})

describe('notes ticked on the widget', () => {
  it('takes the pending note ticks from the plugin, and never throws', async () => {
    expect(await takeDoneNotes({ takeDoneNotes: async () => ({ ids: ['gn1', 2] }) })).toEqual(['gn1', '2'])
    expect(await takeDoneNotes({ takeDoneNotes: async () => { throw new Error('x') } })).toEqual([])
    expect(await takeDoneNotes(null)).toEqual([])
  })

  it('marks them done as the Notes screen does (status, this week, changed now), and saves once', () => {
    const saves = []
    const notes = [{ id: 'gn1', title: 'a', status: 'open' }, { id: 'gn2', title: 'b', status: 'open' }, { id: 'gn3', status: 'done', completedWeek: 'W40' }]
    const changed = saveDoneNotes(['gn1', 'gn3', 'gone'], { load: () => notes, save: n => saves.push(n), weekLabel: 'W49', now: () => '2026-12-02T09:00:00.000Z' })
    expect(changed).toBe(true)
    expect(saves).toEqual([[
      { id: 'gn1', title: 'a', status: 'done', completedWeek: 'W49', updatedAt: '2026-12-02T09:00:00.000Z' },
      { id: 'gn2', title: 'b', status: 'open' },
      { id: 'gn3', status: 'done', completedWeek: 'W40' },
    ]])
    expect(saveDoneNotes(['gone'], { load: () => notes, save: n => saves.push(n), weekLabel: 'W49' })).toBe(false)
    expect(saveDoneNotes([], { load: () => notes, save: n => saves.push(n), weekLabel: 'W49' })).toBe(false)
    expect(saves).toHaveLength(1)
  })

  it('the app takes note ticks with task ticks and tells an open Notes screen to reload', () => {
    const app = fs.readFileSync(path.resolve(import.meta.dirname, 'app.jsx'), 'utf8')
    const notesView = fs.readFileSync(path.resolve(import.meta.dirname, 'views/view-notes.jsx'), 'utf8')
    expect(app).toMatch(/takeDoneNotes\(\)/)
    expect(app).toMatch(/saveDoneNotes\(/)
    expect(app).toMatch(/dispatchEvent\(new CustomEvent\(NOTES_CHANGED_EVENT/)
    // the Planner keeps its own copy of the notes and reloads it on a notes sync: tell it too, or its next save undoes the tick
    expect(app).toMatch(/document\.dispatchEvent\(new CustomEvent\('nexusmd:sync-applied', \{ detail: \{ collId: 'notes' \} \}\)\)/)
    expect(notesView).toMatch(/addEventListener\(NOTES_CHANGED_EVENT/)
    expect(notesView).toMatch(/setNotesRaw\(loadGlobalNotes\(\)\)/)
  })
})

describe('the + on every widget', () => {
  it('Git opens the pull requests; Links opens Home on adding a shortcut', () => {
    expect(routeWidgetLink('nexusmd://widget/git/new')).toEqual({ view: 'pr' })
    expect(routeWidgetLink('nexusmd://widget/link/new')).toEqual({ view: 'dashboard', action: 'add-shortcut' })
  })
  it('Home opens its widget sheet on a shortcut for that action', () => {
    const home = fs.readFileSync(path.resolve(import.meta.dirname, 'views/view-dashboard.jsx'), 'utf8')
    expect(home).toMatch(/takeNavAction\('add-shortcut'\)/)
    expect(home).toMatch(/initialType=\{widgetSheet\?\.type/)
  })
})

describe('a Links row tapped while the app is open', () => {
  it('reopens the git browser on the new place, even when it is already showing (it reads its target as it opens)', () => {
    const app = fs.readFileSync(path.resolve(import.meta.dirname, 'app.jsx'), 'utf8')
    expect(app).toMatch(/if \(link\?\.target === 'git'\) setOpenedLinks\(n => n \+ 1\);/)
    expect(app).toMatch(/case 'git': return <GitView key=\{openedLinks\}/)
  })
})
