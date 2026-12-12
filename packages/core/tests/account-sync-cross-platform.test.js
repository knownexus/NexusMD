// Android (helm) and desktop (nexusmd) on one account and one profile: the shared tweaks and widgets meet, placement
// stays on its device, and a differing setting is asked about rather than overwritten.
import { describe, it, expect } from 'vitest'
import { generateContainerKey, encryptJson, opaqueId } from '../src/modules/account/crypto.js'
import { fakeServer, device, decryptAll } from './helpers/account-fakes.js'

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

  it('after an upgrade, a different theme on both sides is asked about, on Android too', async () => {
    const { phone, desk } = await pair({}, {})
    await desk.sync.syncNow() // both devices synced before (the old version)
    await phone.sync.syncNow()
    phone.storage.setItem('helm.p.P1.tweaks', JSON.stringify({ theme: 'dark' }))
    desk.storage.setItem('nexusmd.p.P1.tweaks', JSON.stringify({ theme: 'light' }))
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

  it('a widget that arrives while the tweaks key does not parse waits, and is never deleted once the key is mended', async () => {
    const { phone, desk } = await pair({}, { homeWidgets: [w('d1', 'builds')] })
    await phone.sync.syncNow()
    phone.storage.setItem('helm.p.P1.tweaks', '{broken')
    await desk.sync.syncNow()
    await phone.sync.syncNow()
    expect(phone.storage.getItem('helm.p.P1.tweaks')).toBe('{broken')
    phone.storage.setItem('helm.p.P1.tweaks', JSON.stringify({ theme: 'light' })) // the app writes the key again
    await phone.sync.syncNow()
    await desk.sync.syncNow()
    expect(tw(desk, 'nexusmd').homeWidgets.map((x) => x.id)).toEqual(['d1'])
    expect(tw(phone, 'helm').homeWidgets.map((x) => x.id)).toEqual(['d1'])
  })

  it('purging a profile deletes its shared tweaks and widgets on the server', async () => {
    const { srv, ck, desk } = await pair({}, { theme: 'dark', homeWidgets: [w('a')] })
    await desk.sync.syncNow()
    expect(await desk.sync.purgeProfile('P1')).toEqual({})
    const items = await decryptAll(srv, ck)
    expect(items['p.P1.tweaks#theme'].deleted).toBe(true)
    expect(items['p.P1.widgets#a'].deleted).toBe(true)
  })

  it('a new device that never synced takes the account\'s shared settings instead of asking', async () => {
    const { phone, desk } = await pair({ theme: 'system', density: 'balanced' }, { theme: 'dark', density: 'compact' })
    await desk.sync.syncNow()
    await phone.sync.syncNow()
    expect(phone.sync.conflicts()).toEqual([])
    expect(tw(phone, 'helm')).toMatchObject({ theme: 'dark', density: 'compact' })
  })

  it('a device that synced on an older version picks up the shared items it skipped, once it updates', async () => {
    const srv = fakeServer()
    const ck = await generateContainerKey()
    const init = (o) => ({ 'nexusmd.profiles': PROFILES, 'nexusmd.activeProfileId': 'P1', 'nexusmd.p.P1.tweaks': JSON.stringify(o) })
    const a = device({ srv, ck, deviceId: 'a', init: init({ theme: 'dark', homeWidgets: [w('a1')] }) })
    const b = device({ srv, ck, deviceId: 'b', init: init({ theme: 'dark' }) })
    // B on the old version: it does not know the shared ids, so its pulls pass over them.
    const { resolveShared, routeField, syncVersion } = b.registry
    Object.assign(b.registry, { resolveShared: undefined, routeField: undefined, syncVersion: undefined })
    await b.sync.syncNow()
    await a.sync.syncNow()
    await b.sync.pull()
    Object.assign(b.registry, { resolveShared, routeField, syncVersion }) // B updates
    const r = await b.sync.push({ profileId: 'P1' })
    expect(r.conflicts).toBe(0)
    expect(b.sync.conflicts()).toEqual([])
    await b.sync.syncNow()
    expect(tw(b, 'nexusmd').homeWidgets.map((x) => x.id)).toEqual(['a1'])
  })
})

describe('cross-platform lists, planner and tasks', () => {
  const lists = (...ls) => JSON.stringify({ lists: ls })
  const read = (d, key) => JSON.parse(d.storage.getItem(key) || 'null')

  async function both(phoneInit = {}, deskInit = {}) {
    const srv = fakeServer()
    const ck = await generateContainerKey()
    const phone = device({ srv, ck, ns: 'helm', deviceId: 'phone', getActiveProfileId: () => 'P1', init: { 'helm.profiles': PROFILES, 'helm.activeProfileId': 'P1', ...phoneInit } })
    const desk = device({ srv, ck, ns: 'nexusmd', deviceId: 'desk', init: { 'nexusmd.profiles': PROFILES, 'nexusmd.activeProfileId': 'P1', ...deskInit } })
    return { srv, ck, phone, desk }
  }

  it('a list made on either app reaches the other, and both keep both lists', async () => {
    const { phone, desk } = await both(
      { 'helm.p.P1.lists': lists({ id: 'phone-list', name: 'Groceries', items: [] }) },
      { 'nexusmd.p.P1.lists': lists({ id: 'desk-list', name: 'Release', items: [] }) },
    )
    await phone.sync.syncNow()
    await desk.sync.syncNow()
    await phone.sync.syncNow()
    expect(read(desk, 'nexusmd.p.P1.lists').lists.map((l) => l.id)).toEqual(['desk-list', 'phone-list'])
    expect(read(phone, 'helm.p.P1.lists').lists.map((l) => l.id)).toEqual(['phone-list', 'desk-list'])
    expect(desk.sync.conflicts()).toEqual([])
    expect(phone.sync.conflicts()).toEqual([])
  })

  it('tasks, planner notes and weeks cross over into the other app\'s own keys', async () => {
    const week = JSON.stringify({ focus: 'Ship sync', items: [{ id: 'i1', text: 'PR review' }] })
    const { phone, desk } = await both({}, {
      'nexusmd.p.P1.tasks': JSON.stringify([{ id: 't1', title: 'Write tests' }]),
      'nexusmd.p.P1.planner.globalNotes': JSON.stringify([{ id: 'n1', text: 'Remember' }]),
      'nexusmd.p.P1.planner.week.2026-W50': week,
    })
    await desk.sync.syncNow()
    await phone.sync.syncNow()
    expect(read(phone, 'helm.p.P1.tasks')).toEqual([{ id: 't1', title: 'Write tests' }])
    expect(read(phone, 'helm.p.P1.planner.globalNotes')).toEqual([{ id: 'n1', text: 'Remember' }])
    expect(phone.storage.getItem('helm.p.P1.planner.week.2026-W50')).toBe(week)
    // A task ticked on the phone goes back to the desktop.
    phone.storage.setItem('helm.p.P1.tasks', JSON.stringify([{ id: 't1', title: 'Write tests', done: true }]))
    await phone.sync.syncNow()
    await desk.sync.syncNow()
    expect(read(desk, 'nexusmd.p.P1.tasks')).toEqual([{ id: 't1', title: 'Write tests', done: true }])
  })

  it('the same record changed differently on both apps is asked about on Android too', async () => {
    const { phone, desk } = await both(
      { 'helm.p.P1.tasks': JSON.stringify([{ id: 't1', title: 'Phone title' }]) },
      { 'nexusmd.p.P1.tasks': JSON.stringify([{ id: 't1', title: 'Desk title' }]) },
    )
    await desk.sync.syncNow()
    await phone.sync.syncNow()
    expect(read(phone, 'helm.p.P1.tasks')).toEqual([{ id: 't1', title: 'Phone title' }])
    expect(phone.sync.conflicts().map((c) => c.id)).toEqual(['p.P1.tasks#t1'])
  })

  it('a desktop that synced lists under the old desktop-only ids sends them again under the shared ones, deleting nothing', async () => {
    const srv = fakeServer()
    const ck = await generateContainerKey()
    // What an older desktop left on the server.
    await seed(srv, ck, 'nexusmd:p.P1.lists#old', { id: 'old', name: 'From before', items: [] })
    const desk = device({ srv, ck, ns: 'nexusmd', deviceId: 'desk', init: {
      'nexusmd.profiles': PROFILES, 'nexusmd.activeProfileId': 'P1', 'nexusmd.p.P1.lists': lists({ id: 'mine', name: 'Mine', items: [] }),
    } })
    await desk.sync.syncNow()
    const phone = device({ srv, ck, ns: 'helm', deviceId: 'phone', getActiveProfileId: () => 'P1', init: { 'helm.profiles': PROFILES, 'helm.activeProfileId': 'P1' } })
    await phone.sync.syncNow()
    expect(read(phone, 'helm.p.P1.lists').lists.map((l) => l.id)).toEqual(['mine'])
    expect(read(desk, 'nexusmd.p.P1.lists').lists.map((l) => l.id)).toEqual(['mine'])
    const onServer = await decryptAll(srv, ck)
    expect(Object.values(onServer).filter((i) => i.deleted).map((i) => i.id)).toEqual([])
    // The old item is left alone; the list is on the server under its shared id.
    expect(onServer['nexusmd:p.P1.lists#old'].deleted).toBeFalsy()
    expect(JSON.parse(onServer['p.P1.lists#mine'].value)).toMatchObject({ name: 'Mine' })
  })

  it('calendar events and time entries cross over both ways, each into the other app\'s own key', async () => {
    const { phone, desk } = await both(
      { 'helm.p.P1.calendar.events': JSON.stringify([{ id: 'e-phone', title: 'Dentist', start: '2026-12-14T09:00', end: '2026-12-14T10:00' }]) },
      { 'nexusmd.p.P1.timelog.v1': JSON.stringify({ entries: [{ id: 't-desk', start: 1, end: 2, note: 'Review' }] }) },
    )
    await phone.sync.syncNow()
    await desk.sync.syncNow()
    await phone.sync.syncNow()
    expect(read(desk, 'nexusmd.p.P1.calendar.events').map((e) => e.id)).toEqual(['e-phone'])
    expect(read(phone, 'helm.p.P1.timelog.v1').entries.map((e) => e.id)).toEqual(['t-desk'])
    expect(desk.sync.conflicts()).toEqual([])
    expect(phone.sync.conflicts()).toEqual([])
  })
})
