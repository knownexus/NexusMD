import React from 'react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, cleanup, act } from '@testing-library/react'

// What the Database screen reports is tested with it (ViewDbManager.test.jsx); here, what the shell is told.
let report
vi.mock('@nexusmd/ui', async importOriginal => ({ ...(await importOriginal()), ViewDbManager: ({ onBusyChange }) => { report = onBusyChange; return null } }))
import database from './index.js'
import { DatabaseApp } from './database-app.jsx'

const warning = () => database.closeWarning('db-manager')
afterEach(cleanup)

describe('closing Database', () => {
  it('asks about a running query, then typed ones, else nothing', () => {
    render(<DatabaseApp adapters={{}} host={{ adapters: {} }}/>)
    expect(warning()).toBeNull()
    act(() => report({ running: true, typed: true }))
    expect(warning()).toBe('A query is still running. Its result will be lost.')
    act(() => report({ running: false, typed: true }))
    expect(warning()).toBe('The queries you typed will be lost.')
    act(() => report({ running: false, typed: false }))
    expect(warning()).toBeNull()
  })
})
