import { describe, it, expect } from 'vitest'
import { widgetIdOf, widgetContent, splitWidgets, applyWidget, applyPlacement } from '../src/modules/account/widget-sync.js'

const w = (id, type = 'pr', config = {}) => ({ id, type, config })

describe('widget sync helpers', () => {
  it('reads ids as strings and refuses widgets without one', () => {
    expect(widgetIdOf(w('a'))).toBe('a')
    expect(widgetIdOf({ id: 7, type: 'pr' })).toBe('7')
    expect(widgetIdOf({ id: '', type: 'pr' })).toBe(null)
    expect(widgetIdOf({ type: 'pr' })).toBe(null)
    expect(widgetIdOf(null)).toBe(null)
  })

  it('takes the width out of a widget, nothing else', () => {
    expect(widgetContent(w('a', 'pr', { filter: 'all', width: 'half' }))).toEqual(w('a', 'pr', { filter: 'all' }))
    expect(widgetContent({ id: 'a', type: 'notes' })).toEqual({ id: 'a', type: 'notes', config: {} })
  })

  it('splits a list into records and this device\'s placement', () => {
    const { records, placement } = splitWidgets([w('a', 'pr', { width: 'half' }), w('b', 'notes'), { type: 'x' }, w('a', 'tests')])
    expect([...records.keys()]).toEqual(['a', 'b'])
    expect(records.get('a')).toEqual(w('a', 'pr'))
    expect(placement).toEqual({ order: ['a', 'b'], widths: { a: 'half' } })
  })

  it('splits anything that is not a list into nothing', () => {
    expect(splitWidgets(undefined)).toEqual({ records: new Map(), placement: { order: [], widths: {} } })
  })

  it('updates a widget in place and keeps this device\'s width', () => {
    const list = [w('a', 'pr', { filter: 'all', width: 'half' }), w('b')]
    expect(applyWidget(list, 'a', w('a', 'pr', { filter: 'drafts' }))).toEqual([w('a', 'pr', { filter: 'drafts', width: 'half' }), w('b')])
  })

  it('appends a widget it does not have, at its default width', () => {
    expect(applyWidget([w('a')], 'c', w('c', 'notes', { width: 'full' }))).toEqual([w('a'), w('c', 'notes')])
  })

  it('removes a deleted widget and leaves widgets without ids alone', () => {
    const odd = { type: 'x' }
    expect(applyWidget([w('a'), odd, w('b')], 'a', null)).toEqual([odd, w('b')])
    expect(applyWidget([w('b')], 'zz', null)).toEqual([w('b')])
  })

  it('restores order and widths, keeping unplaced widgets after the placed ones', () => {
    const list = [w('a'), w('new'), w('b', 'pr', { width: 'half' })]
    const out = applyPlacement(list, { order: ['b', 'gone', 'a'], widths: { a: 'half' } })
    expect(out).toEqual([w('b'), w('a', 'pr', { width: 'half' }), w('new')])
  })

  it('treats a placement of the wrong shape as empty', () => {
    const list = [w('a'), w('b')]
    expect(applyPlacement(list, null)).toEqual(list)
  })
})
