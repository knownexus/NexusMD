import { describe, it, expect } from 'vitest'
import { isSvgPath, svgDataUrl } from './index.js'

const PREFIX = 'data:image/svg+xml;charset=utf-8,'

describe('svg', () => {
  it('knows an SVG by its extension, any case', () => {
    for (const p of ['a.svg', 'dir/B.SVG', '/x/y.svg']) expect(isSvgPath(p)).toBe(true)
    for (const p of ['a.svg.txt', 'svg', 'a.png', '', null, undefined]) expect(isSvgPath(p)).toBe(false)
  })

  it('makes a data URL that carries the text exactly, including #, % and non-ASCII', () => {
    const text = '<svg fill="#f00" width="50%"><text>é 漢 😀</text></svg>'
    const url = svgDataUrl(text)
    expect(url.startsWith(PREFIX)).toBe(true)
    expect(url).not.toContain('#')
    expect(decodeURIComponent(url.slice(PREFIX.length))).toBe(text)
  })

  it('does not throw on text with a broken character', () => {
    expect(decodeURIComponent(svgDataUrl('<svg>\ud800</svg>').slice(PREFIX.length))).toBe('<svg>\ufffd</svg>')
  })
})
