import { describe, it, expect, afterEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { focusQuickAdd, takeNavAction, WIDGET_ACTION_EVENT } from './home-screen-widgets.js'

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
  it('never types into another section\'s quick add (a new task must not become a meeting note)', async () => {
    document.body.innerHTML = '<div class="qa-bar"><input aria-label="Add to Meeting notes"></div>'
    expect(await focusQuickAdd(document, 3, 5)).toBe(false)
    expect(document.activeElement.getAttribute('aria-label')).toBe(null)
  })
})

describe('a widget action is used once', () => {
  afterEach(() => { window.NexusMDNav = undefined })
  it('takes the action when it is the one asked for, and clears it so it never fires again later', () => {
    window.NexusMDNav = { view: 'notes', action: 'new-note' }
    expect(takeNavAction('new-task')).toBe(false)
    expect(takeNavAction('new-note')).toBe(true)
    expect(window.NexusMDNav.action).toBe(null)
    expect(takeNavAction('new-note')).toBe(false)
  })
  it('is false with no navigation waiting', () => {
    expect(takeNavAction('new-note')).toBe(false)
  })
  it('Notes starts a note on mount and on the widget-action event (when Notes is already open), each through takeNavAction', () => {
    const notes = fs.readFileSync(path.resolve(import.meta.dirname, 'views/view-notes.jsx'), 'utf8')
    const app = fs.readFileSync(path.resolve(import.meta.dirname, 'app.jsx'), 'utf8')
    expect(notes).toMatch(/takeNavAction\('new-note'\)/)
    expect(notes).toMatch(/addEventListener\(WIDGET_ACTION_EVENT/)
    expect(app).toMatch(/dispatchEvent\(new CustomEvent\(WIDGET_ACTION_EVENT/)
  })
})
