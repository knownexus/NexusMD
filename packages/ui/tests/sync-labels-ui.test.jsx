import { describe, it, expect } from 'vitest'
import { appliedAction } from '../src/applied-policy.js'
import { syncItemLabel } from '../src/account-gate.jsx'

describe('sync item names and live apply for shared tweaks', () => {
  it('names sync items instead of printing their ids', () => {
    expect(syncItemLabel('p.P1.tweaks#theme')).toBe('Theme')
    expect(syncItemLabel('nexusmd:p.P1.md_documents#a1', JSON.stringify({ id: 'a1', title: 'Notes' }))).toBe('Document: Notes')
  })

  it('re-reads tweaks live when only shared tweaks or widgets of the active profile changed', () => {
    const items = [{ id: 'p.P1.tweaks#theme', profileId: 'P1' }, { id: 'p.P1.widgets#w1', profileId: 'P1' }, { id: 'nexusmd:p.P1.widgetPlacement', profileId: 'P1' }]
    const isLiveSafe = () => true
    expect(appliedAction({ applied: 3, items }, { active: 'P1', isLiveSafe })).toEqual({ type: 'live', collIds: ['tweaks'] })
  })
})
