import { describe, it, expect } from 'vitest'
import { describeSyncItem } from '../src/modules/account/sync-labels.js'

describe('describeSyncItem', () => {
  it.each([
    ['p.P1.tweaks#theme', undefined, 'Theme'],
    ['p.P1.tweaks#quickLinks', undefined, 'Quick links'],
    ['p.P1.tweaks#showMarkdown', undefined, 'Documents in the phone\'s bar'],
    ['p.P1.widgets#w1', JSON.stringify({ id: 'w1', type: 'pr', config: { filter: 'drafts' } }), 'Widget: Draft PRs'],
    ['p.P1.widgets#w1', JSON.stringify({ id: 'w1', type: 'builds', config: {} }), 'Widget: Builds'],
    ['p.P1.widgets#w1', undefined, 'Widget'],
    ['nexusmd:p.P1.widgetPlacement', undefined, 'Widget positions on this device'],
    ['nexusmd:p.P1.md_documents#a1', JSON.stringify({ id: 'a1', title: 'Meeting notes' }), 'Document: Meeting notes'],
    ['nexusmd:p.P1.calendar.events#e1', JSON.stringify({ id: 'e1', title: 'Standup' }), 'Calendar event: Standup'],
    ['nexusmd:p.P1.dbManager.savedQueries#q', JSON.stringify({ id: 'q', name: 'All patients' }), 'Saved query: All patients'],
    ['nexusmd:p.P1.lists#l1', undefined, 'List'],
    ['nexusmd:p.P1.tasks#t1', JSON.stringify({ id: 't1', title: 'Fix login' }), 'Task: Fix login'],
    ['p.P1.tasks#t1', JSON.stringify({ id: 't1', title: 'Fix login' }), 'Task: Fix login'],
    ['p.P1.lists#l1', JSON.stringify({ id: 'l1', name: 'Groceries' }), 'List: Groceries'],
    ['p.P1.planner.globalNotes#n1', undefined, 'Note'],
    ['p.P1.planner.week.2026-W50', undefined, 'Planner week 50, 2026'],
    ['p.P1.ado.org', undefined, 'Azure DevOps organisation'],
    ['p.P1.github.repos', undefined, 'GitHub repositories'],
    ['p.P1.jira.apiToken', undefined, 'Jira API token'],
    ['profiles', undefined, 'Profiles'],
    ['nexusmd:p.P1.tweaks#navOrder', undefined, 'Desktop setting: navOrder'],
    ['helm:p.P1.tweaks#widgetOrder', undefined, 'Android setting: widgetOrder'],
    ['nexusmd:p.P1.planner.weeks', undefined, 'Desktop: planner.weeks'],
    ['sec:nexusmd:nexusmd.p.P1.google.auth', undefined, 'Saved sign-in (desktop)'],
  ])('%s → %s', (id, value, label) => {
    expect(describeSyncItem(id, value)).toBe(label)
  })

  it('takes an already-parsed value and never throws on junk', () => {
    expect(describeSyncItem('nexusmd:p.P1.md_documents#a1', { id: 'a1', title: 'X' })).toBe('Document: X')
    expect(describeSyncItem('nexusmd:p.P1.html_documents#a1', { id: 'a1', name: 'Guide' })).toBe('HTML document: Guide')
    expect(describeSyncItem('nexusmd:p.P1.md_documents#a1', '{bad')).toBe('Document')
    expect(describeSyncItem(undefined)).toBe('Unknown item')
  })
})
