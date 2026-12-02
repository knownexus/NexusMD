import { describe, it, expect } from 'vitest'
import { mergeTaskRows } from '../src/modules/sync/merge.js'

const t = (id, updatedAt, o = {}) => ({ id, title: id, updatedAt, ...o })
const ids = (r) => r.merged.map(x => [x.id, x.title, !!x.deleted]).sort()

describe('mergeTaskRows (tasks sync: newest edit wins, never a conflict copy)', () => {
  it('with no base, the same task on both sides keeps the newer edit', () => {
    const local = [t('m-a', '2026-11-30T00:00:00.000Z', { title: 'stale' })]
    const remote = [t('m-a', '2026-12-02T10:00:00.000Z', { title: 'edited' })]
    const r = mergeTaskRows(null, local, remote)
    expect(ids(r)).toEqual([['m-a', 'edited', false]])
    expect(r.merged.some(x => String(x.id).includes('__conflict'))).toBe(false)
  })
  it('a newer deletion marker beats an older copy, so a deleted task stays deleted', () => {
    const local = [t('m-a', '2026-11-30T00:00:00.000Z')]
    const remote = [{ id: 'm-a', deleted: true, updatedAt: '2026-12-01T00:00:00.000Z' }]
    expect(ids(mergeTaskRows(null, local, remote))).toEqual([['m-a', undefined, true]])
  })
  it('both edited since the base: the newer one wins', () => {
    const base = [t('x', '1')], local = [t('x', '2026-12-02T09:00:00.000Z', { title: 'mine' })], remote = [t('x', '2026-12-02T10:00:00.000Z', { title: 'theirs' })]
    expect(ids(mergeTaskRows(base, local, remote))).toEqual([['x', 'theirs', false]])
  })
  it('adds and plain deletions still merge as rows do', () => {
    const base = [t('x', '1'), t('y', '1')]
    const r = mergeTaskRows(base, [t('x', '1'), t('n', '2')], [t('x', '1')])
    expect(ids(r)).toEqual([['n', 'n', false], ['x', 'x', false]])
  })
})
