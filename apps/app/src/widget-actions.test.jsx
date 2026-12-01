import { describe, it, expect, afterEach } from 'vitest'
import { focusQuickAdd } from './home-screen-widgets.js'

afterEach(() => { document.body.innerHTML = '' })

describe('focusQuickAdd', () => {
  it('focuses the tasks quick-add field once it is shown', async () => {
    setTimeout(() => { document.body.innerHTML = '<div class="qa-bar"><input aria-label="Add to My tasks"></div>' }, 30)
    expect(await focusQuickAdd(document, 10, 20)).toBe(true)
    expect(document.activeElement.getAttribute('aria-label')).toBe('Add to My tasks')
  })
  it('gives up quietly when the planner has no quick-add field (drawer or inline style)', async () => {
    expect(await focusQuickAdd(document, 3, 5)).toBe(false)
  })
})
