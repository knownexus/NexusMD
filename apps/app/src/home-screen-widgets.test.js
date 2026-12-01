import { describe, it, expect, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { buildWidgetSnapshot, pushWidgetSnapshot, routeWidgetLink, applyDoneTasks, takeDoneTasks, saveDoneTasksToWeek } from './home-screen-widgets.js'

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
  it('never exposes confidential notes', () => {
    const s = buildWidgetSnapshot({ notes: [{ id: 1, title: 'Secret', confidential: true }, { id: 2, title: '', body: '# Hello world' }] })
    expect(s.notes.items).toEqual([{ id: '2', title: 'Hello world' }])
  })
  it('summarises active, non-draft PRs and failed builds', () => {
    const s = buildWidgetSnapshot({ prs: [{ id: 1, title: 'A', status: 'active' }, { id: 2, title: 'B', status: 'active', draft: true }, { id: 3, title: 'C', status: 'merged' }], builds: [{ status: 'failed' }, { status: 'success' }] })
    expect(s.git).toEqual({ openPrs: 1, failedBuilds: 1, items: [{ id: '1', title: 'A' }] })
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

describe('ticks reach the stored week', () => {
  const week = (tasks, themes = { t: 1 }) => ({ data: { tasks, notes: ['n'] }, themes })
  it('marks the ticked tasks Done in this week\'s stored planner (what the Planner reads when it opens), keeping its themes', () => {
    const saves = []
    const changed = saveDoneTasksToWeek(['t1'], { yearWeek: { year: 2026, week: 49 }, load: () => week([{ id: 't1' }, { id: 't2' }]), save: (...a) => saves.push(a) })
    expect(changed).toBe(true)
    expect(saves).toEqual([[2026, 49, { tasks: [{ id: 't1', status: 'Done' }, { id: 't2' }], notes: ['n'] }, { t: 1 }]])
  })
  it('saves nothing when no stored task matches, there is no stored week, or no ids', () => {
    const saves = []
    const save = (...a) => saves.push(a)
    expect(saveDoneTasksToWeek(['gone'], { yearWeek: { year: 2026, week: 49 }, load: () => week([{ id: 't1' }]), save })).toBe(false)
    expect(saveDoneTasksToWeek(['t1'], { yearWeek: { year: 2026, week: 49 }, load: () => null, save })).toBe(false)
    expect(saveDoneTasksToWeek([], { yearWeek: { year: 2026, week: 49 }, load: () => week([{ id: 't1' }]), save })).toBe(false)
    expect(saves).toEqual([])
  })
})

describe('the app takes the ticks', () => {
  const app = fs.readFileSync(path.resolve(import.meta.dirname, 'app.jsx'), 'utf8')
  it('treats the widget\'s event as a hint to take (and clear) the ticks, never applying the event\'s ids itself', () => {
    // Applying the event's ids would leave them pending, so the next take would apply them again (re-closing a task the
    // user reopened in between).
    expect(app).toMatch(/addListener\?\.\('widgetTaskDone', \(\) => take\(\)\)/)
  })
  it('saves the ticks to this week\'s stored planner as well as the planner in memory', () => {
    expect(app).toMatch(/saveDoneTasksToWeek\(ids, \{ yearWeek: getYearWeekForOffset\(0\), load: loadWeekPlanner, save: saveWeekPlanner \}\)/)
  })
})

describe('the app opens the + where it belongs', () => {
  const app = fs.readFileSync(path.resolve(import.meta.dirname, 'app.jsx'), 'utf8')
  it('passes the route\'s filter with the navigation', () => {
    expect(app).toMatch(/\.\.\.\(r\.filter \? \{ filter: r\.filter \} : \{\}\)/)
  })
})
