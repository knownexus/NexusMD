import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'

// jsdom applies no layout, so the rules that keep the page fitting a narrow window are read from the file.
const css = readFileSync(join(__dirname, '..', 'git-workspace.css'), 'utf8')
// The declarations of every one-line rule whose selector is exactly `sel`, outside container queries.
const rule = sel => css.split('\n').filter(l => l.startsWith(`${sel} {`)).map(l => l.slice(l.indexOf('{') + 1, l.lastIndexOf('}'))).join(';')

describe('the Git page in a narrow window', () => {
  it('keeps the file tree to 35% of the files box, with or without the details panel', () => {
    for (const sel of ['.nx-gw-fx', '.nx-gw-fx[data-rail]']) expect(rule(sel), sel).toMatch(/min\(var\(--gw-fx, 300px\), 35%\)/)
  })
  it('puts the Local button on the counts line, with room kept for it', () => {
    expect(rule('.nx-gw-gh-local')).toMatch(/bottom:\s*\d+px/)
    expect(rule('.nx-gw-gh-local')).not.toMatch(/\btop:/)
    expect(rule('.nx-gw-gh-repo[data-local] .nx-gw-row-meta')).toMatch(/padding-right:\s*\d+px/)
  })
  it('lets the header counts take their own width, so they move below the name instead of stacking', () => {
    expect(rule('.nx-gw-gh-head .nx-gw-dhead-meta')).toMatch(/flex:\s*1 1 auto/)
  })
  it('fills the window with the files box', () => {
    expect(rule('.nx-gw-gh-files .nx-gw-fx')).toMatch(/flex:\s*1 1 0/)
    expect(rule('.nx-gw-gh-files .nx-gw-fx')).not.toMatch(/70vh/)
    const view = rule('.nx-gw-gh-pane[data-view="files"] > .nx-gw-gh-view')
    expect(view).toMatch(/max-width:\s*none/)
    expect(view).toMatch(/padding:\s*10px 12px 12px/)
  })
  it('wraps the path bar, keeping its height as the minimum', () => {
    expect(rule('.nx-gw-pathbar')).toMatch(/flex-wrap:\s*wrap/)
    expect(rule('.nx-gw-pathbar')).toMatch(/min-height:\s*40px/)
  })
  it('keeps every column of the files box filled: hiding the tree divider put the preview in its 6px column', () => {
    expect(css).not.toMatch(/\.nx-gw-fx-resizer[^{}]*\{[^}]*display:\s*none/)
  })
  it('keeps the details panel to 30% of the files box, so the preview stays readable', () => {
    expect(rule('.nx-gw-fx[data-rail]')).toMatch(/min\(var\(--gw-rail, 290px\), 30%\)/)
  })
  it('gives the repository name its own width, and cuts the top bar note short before it wraps', () => {
    expect(rule('.nx-gw-gh-head .nx-gw-dhead-branch')).toMatch(/flex:\s*0 0 auto/)
    expect(rule('.nx-gw-gh-head .nx-gw-dhead-branch')).toMatch(/max-width:\s*100%/)
    expect(rule('.nx-gw-head-note')).toMatch(/text-overflow:\s*ellipsis/)
    expect(rule('.nx-gw-head-note')).toMatch(/min-width:\s*0/)
  })
  it('wraps the controls at the end of the path bar, so none is cut off in a narrow preview', () => {
    expect(rule('.nx-gw-pathbar-end')).toMatch(/flex-wrap:\s*wrap/)
    expect(rule('.nx-gw-pathbar-end')).toMatch(/min-width:\s*0/)
    expect(rule('.nx-gw-pathbar-end')).not.toMatch(/flex:\s*none/)
  })
  it('keeps the menu arrow beside the repository name: a negative margin made the button wrap', () => {
    expect(rule('.nx-gw-repo-pick')).not.toMatch(/margin[^;]*-\d/)
  })
  it('scrolls a long repository menu', () => {
    expect(rule('.nx-gw-repo-menu .nx-gw-menu')).toMatch(/max-height:[^;]+;\s*overflow:\s*auto/)
  })
})
