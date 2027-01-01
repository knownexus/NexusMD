import { describe, it, expect, afterEach } from 'vitest'
import { overlayOpen } from './overlay-open.js'

afterEach(() => { document.body.innerHTML = '' })
describe('overlayOpen', () => {
  it('a visible dialog counts as open', () => {
    document.body.innerHTML = '<section><div role="dialog">x</div></section>'
    expect(overlayOpen()).toBe(true)
  })
  it('a dialog inside a hidden screen does not', () => {
    document.body.innerHTML = '<section style="display:none"><div role="dialog">x</div></section>'
    expect(overlayOpen()).toBe(false)
  })
  it('a visible one still counts beside a hidden one', () => {
    document.body.innerHTML = '<section style="display:none"><div role="menu">x</div></section><div role="menu">y</div>'
    expect(overlayOpen()).toBe(true)
  })
  it('looks only for what it is asked about', () => {
    document.body.innerHTML = '<div role="menu">x</div>'
    expect(overlayOpen('[aria-modal="true"]')).toBe(false)
  })


  it('output docked beside the page is not in the way', () => {
    document.body.innerHTML = '<aside role="dialog" data-mode="docked"></aside>'
    expect(overlayOpen()).toBe(false)
    document.body.innerHTML = '<aside role="dialog" data-mode="expanded"></aside>'
    expect(overlayOpen()).toBe(true)
  })
})
