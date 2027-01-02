import React from 'react'
import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, cleanup, act } from '@testing-library/react'
import { TweaksPanel } from './tweaks-panel.jsx'

afterEach(cleanup)
const ask = source => act(() => { window.dispatchEvent(new MessageEvent('message', { data: { type: '__activate_edit_mode' }, source })) })

describe('opening the tweaks panel by message', () => {
  it('is for the host, not for a page shown in the app', () => {
    render(<><iframe title="page"/><TweaksPanel title="Tweaks"><p>inside</p></TweaksPanel></>)
    ask(screen.getByTitle('page').contentWindow)
    expect(screen.queryByText('inside')).toBeNull()
    ask(window.parent)
    expect(screen.getByText('inside')).toBeTruthy()
  })
})
