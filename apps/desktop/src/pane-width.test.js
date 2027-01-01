// A pane is narrower than the window, so every rule that follows the window's width needs a twin that follows the pane's.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = join(import.meta.dirname, '../../..')
const FILES = ['packages/ui/src/styles/planner-v2.css', 'packages/ui/src/styles/base.css', 'packages/editor-kit/src/devenv-git.css', 'apps/desktop/src/recording-tree.jsx']
// The quick-add bar for a thumb: a phone's layout, not a narrow one.
const PHONE_ONLY = ['.qa-bar .qa-add:disabled']

function blocks(css, start) {
  const out = []
  for (const m of css.matchAll(start)) {
    let depth = 1, i = m.index + m[0].length
    const from = i
    for (; depth; i++) depth += { '{': 1, '}': -1 }[css[i]] ?? 0
    out.push({ width: m[1], body: css.slice(from, i - 1).replace(/\s+/g, ' ').trim() })
  }
  return out
}

describe.each(FILES)('%s', file => {
  const css = readFileSync(join(ROOT, file), 'utf8')
  const media = blocks(css, /@media \(max-width: ?(\d+px)\) ?\{/g).filter(b => !PHONE_ONLY.some(p => b.body.includes(p)))
  it('has a pane rule for each window rule', () => {
    expect(media.length).toBeGreaterThan(0)
    expect(blocks(css, /@container nx-pane \(max-width: ?(\d+px)\) ?\{/g)).toEqual(media)
  })
})
