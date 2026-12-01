// @vitest-environment node
//
// The update check repeats while the app runs, and a version the user put off is not offered again.
import { describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { startPeriodicChecks, createOfferGate, CHECK_EVERY_MS } = require('./update-schedule.cjs')

describe('startPeriodicChecks', () => {
  it('checks every six hours, without keeping the app alive, until stopped', () => {
    const unref = vi.fn()
    let tick = null
    const setInterval = vi.fn((fn, ms) => { tick = fn; return { unref, ms } })
    const clearInterval = vi.fn()
    const check = vi.fn()
    const stop = startPeriodicChecks({ check, setInterval, clearInterval })
    expect(CHECK_EVERY_MS).toBe(6 * 60 * 60 * 1000)
    expect(setInterval.mock.calls[0][1]).toBe(CHECK_EVERY_MS)
    expect(unref).toHaveBeenCalled()
    tick(); tick()
    expect(check).toHaveBeenCalledTimes(2)
    stop()
    expect(clearInterval).toHaveBeenCalledWith(setInterval.mock.results[0].value)
  })

  it('a check that throws does not stop the next one', () => {
    let tick = null
    const check = vi.fn(() => { throw new Error('offline') })
    startPeriodicChecks({ check, setInterval: (fn) => { tick = fn; return {} }, clearInterval: () => {} })
    expect(() => tick()).not.toThrow()
    tick()
    expect(check).toHaveBeenCalledTimes(2)
  })
})

describe('createOfferGate', () => {
  it('offers each version until the user puts it off, then only a newer one', () => {
    const gate = createOfferGate()
    expect(gate.shouldOffer('1.2.53')).toBe(true)
    gate.decline('1.2.53')
    expect(gate.shouldOffer('1.2.53')).toBe(false)
    expect(gate.shouldOffer('1.2.54')).toBe(true)
  })

  it('a check the user asked for offers the put-off version again', () => {
    const gate = createOfferGate()
    gate.decline('1.2.53')
    gate.forget()
    expect(gate.shouldOffer('1.2.53')).toBe(true)
  })
})
