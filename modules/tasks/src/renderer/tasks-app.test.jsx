import React from 'react'
import { it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'

const got = vi.hoisted(() => [])
vi.mock('@nexusmd/ui', () => ({ TasksView: (p) => { got.push(p.narrow); return null } }))
import { TasksApp } from './tasks-app.jsx'

it('is narrow in a pane under 900px, and by the window alone when not beside another screen', () => {
  const { rerender } = render(<TasksApp paneWidth={899}/>)
  rerender(<TasksApp paneWidth={900}/>)
  rerender(<TasksApp/>)
  expect(got).toEqual([true, false, false])
})
