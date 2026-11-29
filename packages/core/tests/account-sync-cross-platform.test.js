// Android (helm) and desktop (nexusmd) on one account and one profile: the shared tweaks and widgets meet, placement
// stays on its device, and a differing setting is asked about rather than overwritten.
import { describe, it, expect } from 'vitest'
import { generateContainerKey, encryptJson, opaqueId } from '../src/modules/account/crypto.js'
import { fakeServer, device } from './helpers/account-fakes.js'

const PROFILES = JSON.stringify([{ id: 'P1', name: 'Work' }])
const w = (id, type = 'pr', config = {}) => ({ id, type, config })
const tw = (d, ns) => JSON.parse(d.storage.getItem(`${ns}.p.P1.tweaks`) || '{}')

async function seed(srv, ck, id, value) {
  const wid = await opaqueId(id, ck)
  await srv.client.putItems([{ id: wid, ifMatch: 0, ciphertext: await encryptJson({ id, value, updatedAt: 1 }, ck, `nexusmd-item|${wid}`) }])
}

async function pair(phoneTweaks, deskTweaks) {
  const srv = fakeServer()
  const ck = await generateContainerKey()
  const phone = device({ srv, ck, ns: 'helm', deviceId: 'phone', getActiveProfileId: () => 'P1', init: {
    'helm.profiles': PROFILES, 'helm.activeProfileId': 'P1', 'helm.p.P1.tweaks': JSON.stringify(phoneTweaks),
  } })
  const desk = device({ srv, ck, ns: 'nexusmd', deviceId: 'desk', init: {
    'nexusmd.profiles': PROFILES, 'nexusmd.activeProfileId': 'P1', 'nexusmd.p.P1.tweaks': JSON.stringify(deskTweaks),
  } })
  return { srv, ck, phone, desk }
}

describe('cross-platform tweaks sync', () => {
  it('keeps the widgets of both apps, each in its own order and widths', async () => {
    const { phone, desk } = await pair(
      { homeWidgets: [w('p1', 'notes'), w('p2', 'pr', { width: 'half' })] },
      { homeWidgets: [w('d1', 'builds', { width: 'full' })], dashLayouts: { '1920x1080': { cols: 3 } } },
    )
    await phone.sync.syncNow()
    await desk.sync.syncNow()
    await phone.sync.syncNow()
    expect(tw(desk, 'nexusmd').homeWidgets).toEqual([w('d1', 'builds', { width: 'full' }), w('p1', 'notes'), w('p2', 'pr')])
    expect(tw(phone, 'helm').homeWidgets).toEqual([w('p1', 'notes'), w('p2', 'pr', { width: 'half' }), w('d1', 'builds')])
    expect(tw(phone, 'helm').dashLayouts).toBeUndefined()
  })

  it('moving a widget on one device leaves the other device\'s order alone', async () => {
    const { phone, desk } = await pair({ homeWidgets: [w('a'), w('b')] }, {})
    await phone.sync.syncNow()
    await desk.sync.syncNow()
    phone.storage.setItem('helm.p.P1.tweaks', JSON.stringify({ homeWidgets: [w('b'), w('a')] }))
    await phone.sync.syncNow()
    await desk.sync.syncNow()
    expect(tw(desk, 'nexusmd').homeWidgets.map((x) => x.id)).toEqual(['a', 'b'])
  })

  it('a widget deleted on one device disappears on the other', async () => {
    const { phone, desk } = await pair({ homeWidgets: [w('a'), w('b')] }, {})
    await phone.sync.syncNow()
    await desk.sync.syncNow()
    desk.storage.setItem('nexusmd.p.P1.tweaks', JSON.stringify({ homeWidgets: [w('b')] }))
    await desk.sync.syncNow()
    await phone.sync.syncNow()
    expect(tw(phone, 'helm').homeWidgets.map((x) => x.id)).toEqual(['b'])
  })

  it('a theme set on one app reaches the other', async () => {
    const { phone, desk } = await pair({ theme: 'dark', quickLinks: [{ label: 'X', url: 'https://x', color: 'red' }] }, {})
    await phone.sync.syncNow()
    await desk.sync.syncNow()
    expect(tw(desk, 'nexusmd')).toMatchObject({ theme: 'dark', quickLinks: [{ label: 'X', url: 'https://x', color: 'red' }] })
  })

  it('a different theme on both sides is asked about, on Android too', async () => {
    const { phone, desk } = await pair({ theme: 'dark' }, { theme: 'light' })
    await desk.sync.syncNow()
    await phone.sync.syncNow()
    expect(tw(phone, 'helm').theme).toBe('dark')
    const cs = phone.sync.conflicts()
    expect(cs.map((c) => c.id)).toEqual(['p.P1.tweaks#theme'])
    await phone.sync.resolve('p.P1.tweaks#theme', { take: 'remote' })
    expect(tw(phone, 'helm').theme).toBe('light')
  })

  it('ignores the old ids an older version still writes', async () => {
    const { srv, ck, desk } = await pair({}, { theme: 'light' })
    await seed(srv, ck, 'tweaks.account', { theme: 'dim' })          // Android before this change
    await seed(srv, ck, 'nexusmd:p.P1.tweaks#theme', '"dim"')        // desktop before this change
    await desk.sync.syncNow()
    expect(tw(desk, 'nexusmd').theme).toBe('light')
    expect(desk.sync.conflicts()).toEqual([])
  })
})
