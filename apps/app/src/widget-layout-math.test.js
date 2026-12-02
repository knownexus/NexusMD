// The widgets' layout arithmetic and pending-ticks list live in plain Java (no Android classes) so they can be run here:
// compiled with the JDK when there is one, otherwise only their source is checked.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const DIR = path.resolve(import.meta.dirname, '../android/app/src/main/java/com/knownexus/nexus')
const SRC = path.join(DIR, 'WidgetLayoutMath.java')
const PLAIN = ['WidgetLayoutMath.java', 'DoneTasks.java', 'TaskFilter.java']
const haveJava = (() => { try { execFileSync('javac', ['-version'], { stdio: 'ignore' }); return true } catch { return false } })()

function run(expr) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wlm-'))
  const pkg = path.join(dir, 'com', 'knownexus', 'nexus')
  fs.mkdirSync(pkg, { recursive: true })
  const files = PLAIN.filter(f => fs.existsSync(path.join(DIR, f)))
  for (const f of files) fs.copyFileSync(path.join(DIR, f), path.join(pkg, f))
  fs.writeFileSync(path.join(pkg, 'Probe.java'), `package com.knownexus.nexus;\npublic class Probe { public static void main(String[] a) { System.out.print(${expr}); } }\n`)
  execFileSync('javac', ['-d', dir, ...files.map(f => path.join(pkg, f)), path.join(pkg, 'Probe.java')])
  const out = execFileSync('java', ['-cp', dir, 'com.knownexus.nexus.Probe']).toString()
  fs.rmSync(dir, { recursive: true, force: true })
  return out
}

describe.runIf(haveJava)('WidgetLayoutMath (compiled)', () => {
  it('row heights follow the text size', () => {
    expect(run('WidgetLayoutMath.rowDp(11f) + "," + WidgetLayoutMath.rowDp(13f) + "," + WidgetLayoutMath.rowDp(16f)')).toBe('36,40,48')
  })
  it('fits rows (and the 1dp divider between them) into the height less padding, header and footer, capped by the setting and the items', () => {
    // list 250x200, header, 40dp rows: 200-24-40 = 136 → 3 rows (3*40 + 2 dividers = 122)
    expect(run('WidgetLayoutMath.rowsThatFit(200, true, false, 40, 0, 8)')).toBe('3')
    // large 330x320 with footer: 320-24-40-28 = 228 → 5 rows (5*40 + 4 = 204), capped by maxRows 3 and by 2 items
    expect(run('WidgetLayoutMath.rowsThatFit(320, true, true, 40, 0, 8)')).toBe('5')
    expect(run('WidgetLayoutMath.rowsThatFit(320, true, true, 40, 3, 8)')).toBe('3')
    expect(run('WidgetLayoutMath.rowsThatFit(320, true, true, 40, 0, 2)')).toBe('2')
    // no header: one more row
    expect(run('WidgetLayoutMath.rowsThatFit(200, false, false, 40, 0, 8)')).toBe('4')
    // unknown height (older launchers): 5
    expect(run('WidgetLayoutMath.rowsThatFit(0, true, false, 40, 0, 8)')).toBe('5')
    // the dividers count: 36dp rows into 228dp fit 6 (6*36 + 5 = 221), never 7 (7*36 + 6 = 258)
    expect(run('WidgetLayoutMath.rowsThatFit(320, true, true, 36, 0, 8)')).toBe('6')
    // 48dp rows into 228dp: 4 (4*48 + 3 = 195)
    expect(run('WidgetLayoutMath.rowsThatFit(320, true, true, 48, 0, 8)')).toBe('4')
  })
  it('maps planner priorities to three levels', () => {
    expect(run('WidgetLayoutMath.priorityLevel("1 - Critical") + "," + WidgetLayoutMath.priorityLevel("2 - High") + "," + WidgetLayoutMath.priorityLevel("3 - Medium") + "," + WidgetLayoutMath.priorityLevel("4 - Low") + "," + WidgetLayoutMath.priorityLevel("") + "," + WidgetLayoutMath.priorityLevel(null)')).toBe('3,3,2,1,0,0')
    expect(run('WidgetLayoutMath.priorityLabel(3) + "," + WidgetLayoutMath.priorityLabel(2) + "," + WidgetLayoutMath.priorityLabel(1) + "," + WidgetLayoutMath.priorityLabel(0)')).toBe('High,Medium,Low,')
  })
  it('hides the rest behind "+n more" from the total, not the items sent', () => {
    expect(run('WidgetLayoutMath.moreLabel(11, 3)')).toBe('+8 more')
    expect(run('WidgetLayoutMath.moreLabel(3, 3)')).toBe('Open ›')
  })
})

describe('WidgetLayoutMath (source)', () => {
  it('has no Android imports, so it can be compiled and tested off the device', () => {
    const src = fs.readFileSync(SRC, 'utf8')
    expect(src).not.toMatch(/^import android\./m)
  })
})

describe.runIf(haveJava)('DoneTasks (compiled)', () => {
  it('adds a ticked task once, and removes it when unticked before the app takes it', () => {
    expect(run('DoneTasks.toggle(null, "t1", true)')).toBe('["t1"]')
    expect(run('DoneTasks.toggle("[\\"t1\\"]", "t1", true)')).toBe('["t1"]')
    expect(run('DoneTasks.toggle("[\\"t1\\",\\"t2\\"]", "t1", false)')).toBe('["t2"]')
    expect(run('DoneTasks.toggle("[]", "a\\"b", true)')).toBe('[]')
    expect(run('DoneTasks.ids("not json").size()')).toBe('0')
    expect(run('DoneTasks.ids("[\\"a\\",\\"b\\"]").size()')).toBe('2')
  })
})

describe.runIf(haveJava)('labels for Notes and Git rows (compiled)', () => {
  const NOW = 1764590000000 // a fixed "now", in ms
  it('gives a note its age: now, minutes, hours, days, then weeks; nothing without a date', () => {
    const age = (ms) => `WidgetLayoutMath.ageLabel(${NOW}L, ${NOW}L - ${ms}L)`
    expect(run(`${age(30_000)} + "," + ${age(5 * 60_000)} + "," + ${age(3 * 3600_000)} + "," + ${age(2 * 86400_000)} + "," + ${age(23 * 86400_000)}`)).toBe('now,5m,3h,2d,3w')
    expect(run(`"[" + WidgetLayoutMath.ageLabel(${NOW}L, 0L) + "]"`)).toBe('[]')
    // a date in the future (another device's clock) reads as now, never negative
    expect(run(`WidgetLayoutMath.ageLabel(${NOW}L, ${NOW}L + 60000L)`)).toBe('now')
  })
  it('maps a PR review state to a pill: needs you (warning), changes (danger), approved (muted), none', () => {
    expect(run('WidgetLayoutMath.prLevel("needs") + "," + WidgetLayoutMath.prLevel("changes") + "," + WidgetLayoutMath.prLevel("approved") + "," + WidgetLayoutMath.prLevel("") + "," + WidgetLayoutMath.prLevel(null)')).toBe('2,3,1,0,0')
    expect(run('WidgetLayoutMath.prLabel("needs") + "," + WidgetLayoutMath.prLabel("changes") + "," + WidgetLayoutMath.prLabel("approved") + "," + WidgetLayoutMath.prLabel("x")')).toBe('Needs you,Changes,Approved,')
  })
})

describe.runIf(haveJava)('TaskFilter (compiled, the same rules as widget-task-filter.js)', () => {
  const ctx = '"2026-12-02", "2026-W49", "2026-11-30", "2026-12-06"'
  const keep = (f, due, week) => run(`TaskFilter.keep("${f}", "${due}", "${week}", ${ctx})`)
  it('today and overdue', () => expect([keep('today', '2026-12-02', ''), keep('today', '2026-11-20', ''), keep('today', '2026-12-03', ''), keep('today', '', '')].join()).toBe('true,true,false,false'))
  it('this week, by week or by due date', () => expect([keep('week', '', '2026-W49'), keep('week', '2026-12-04', '2026-W48'), keep('week', '', '2026-W48'), keep('week', '2026-12-07', '')].join()).toBe('true,true,false,false'))
  it('all open and the Inbox', () => expect([keep('open', '', ''), keep('inbox', '', ''), keep('inbox', '', '2026-W49')].join()).toBe('true,true,false'))
  it('labels', () => expect(run('TaskFilter.label("week") + "|" + TaskFilter.label("x")')).toBe('This week|Today + overdue'))
})
