import { describe, it, expect, beforeEach } from 'vitest'
import { migrateTimeLogKeys, joinTimeLogs } from './time-log-key.js'

beforeEach(() => localStorage.clear())

describe('time log key', () => {
  it('moves each profile\'s log from the old name to timelog.v1, the name the desktop uses', () => {
    localStorage.setItem('helm.p.A.nexusmd.timelog.v1', JSON.stringify({ entries: [{ id: 'a1' }] }))
    localStorage.setItem('helm.p.B.nexusmd.timelog.v1', JSON.stringify({ entries: [{ id: 'b1' }] }))
    migrateTimeLogKeys()
    expect(JSON.parse(localStorage.getItem('helm.p.A.timelog.v1'))).toEqual({ entries: [{ id: 'a1' }] })
    expect(JSON.parse(localStorage.getItem('helm.p.B.timelog.v1'))).toEqual({ entries: [{ id: 'b1' }] })
    expect(localStorage.getItem('helm.p.A.nexusmd.timelog.v1')).toBeNull()
    migrateTimeLogKeys() // nothing left to move
    expect(JSON.parse(localStorage.getItem('helm.p.A.timelog.v1')).entries).toHaveLength(1)
  })

  it('joins with a log a sync already brought in, keeping every entry', () => {
    localStorage.setItem('helm.p.A.nexusmd.timelog.v1', JSON.stringify({ entries: [{ id: 'x', note: 'old' }, { id: 'phone' }] }))
    localStorage.setItem('helm.p.A.timelog.v1', JSON.stringify({ entries: [{ id: 'x', note: 'synced' }, { id: 'desk' }] }))
    migrateTimeLogKeys()
    expect(JSON.parse(localStorage.getItem('helm.p.A.timelog.v1')).entries).toEqual([{ id: 'x', note: 'synced' }, { id: 'desk' }, { id: 'phone' }])
    expect(localStorage.getItem('helm.p.A.nexusmd.timelog.v1')).toBeNull()
  })

  it('leaves an unreadable log where it is, and never overwrites one that does not parse', () => {
    localStorage.setItem('helm.p.A.nexusmd.timelog.v1', '{broken')
    localStorage.setItem('helm.p.B.nexusmd.timelog.v1', JSON.stringify({ entries: [{ id: 'b' }] }))
    localStorage.setItem('helm.p.B.timelog.v1', '{also broken')
    migrateTimeLogKeys()
    expect(localStorage.getItem('helm.p.A.nexusmd.timelog.v1')).toBe('{broken')
    expect(localStorage.getItem('helm.p.B.timelog.v1')).toBe('{also broken')
    expect(localStorage.getItem('helm.p.B.nexusmd.timelog.v1')).not.toBeNull()
  })

  it("joinTimeLogs keeps entries without ids and the kept log's other fields", () => {
    expect(joinTimeLogs({ entries: [{ id: 1 }], v: 2 }, { entries: [{ id: 1 }, { note: 'no id' }], v: 1 })).toEqual({ entries: [{ id: 1 }, { note: 'no id' }], v: 2 })
  })
})
