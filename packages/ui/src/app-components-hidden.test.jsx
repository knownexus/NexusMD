// Panels left open in a screen kept behind another one: Escape is for the screen in front.
import React from 'react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, fireEvent, cleanup } from '@testing-library/react'
import { Sheet, Drawer } from './app-components.jsx'
import { PlModal } from './planner-chips.jsx'
import { NexusDataProvider } from './data-context.jsx'

afterEach(cleanup)
const value = { storage: window.localStorage, getProfileKey: k => k, pushPref: () => {}, data: {} }

describe.each([['Sheet', Sheet], ['Drawer', Drawer], ['PlModal', PlModal]])('%s', (_, Panel) => {
  it('Escape closes it, but not inside a hidden screen', () => {
    const onClose = vi.fn()
    const ui = (display) => <NexusDataProvider value={value}><div style={{ display }}><Panel open onClose={onClose} title="T">body</Panel></div></NexusDataProvider>
    const { rerender } = render(ui('none'))
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()
    rerender(ui('block'))
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
