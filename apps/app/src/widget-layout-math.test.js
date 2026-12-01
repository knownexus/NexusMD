// The widgets' layout arithmetic and pending-ticks list live in plain Java (no Android classes) so they can be run here:
// compiled with the JDK when there is one, otherwise only their source is checked.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const DIR = path.resolve(import.meta.dirname, '../android/app/src/main/java/com/knownexus/nexus')
const SRC = path.join(DIR, 'WidgetLayoutMath.java')
const PLAIN = ['WidgetLayoutMath.java', 'DoneTasks.java']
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
  it('fits rows into the height less padding, header and footer, capped by the setting and the items', () => {
    expect(run('WidgetLayoutMath.rowsThatFit(200, true, false, 13f, 0, 8)')).toBe('3')
    expect(run('WidgetLayoutMath.rowsThatFit(320, true, true, 13f, 0, 8)')).toBe('5')
    expect(run('WidgetLayoutMath.rowsThatFit(320, true, true, 13f, 3, 8)')).toBe('3')
    expect(run('WidgetLayoutMath.rowsThatFit(320, true, true, 13f, 0, 2)')).toBe('2')
    expect(run('WidgetLayoutMath.rowsThatFit(200, false, false, 13f, 0, 8)')).toBe('4')
    expect(run('WidgetLayoutMath.rowsThatFit(0, true, false, 13f, 0, 8)')).toBe('5')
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
