import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import { MissingReposNotice } from './missing-repos-notice.jsx'
import { getGitConfig, setGitConfig } from './git-config.js'

afterEach(cleanup)
beforeEach(() => localStorage.clear())

const adapter = (found = [], origins = {}) => ({
  resolve: vi.fn(async dir => ({ commonDir: `${dir}/.git` })),
  discover: vi.fn(async () => found),
  origins: vi.fn(async paths => paths.map(path => ({ path, remote: origins[path] ?? '' }))),
})

describe('MissingReposNotice', () => {
  it('shows nothing when every repository the group names is registered', () => {
    const { container } = render(<MissingReposNotice names={[]} adapter={adapter()} roots={['/r']} />)
    expect(container.innerHTML).toBe('')
  })

  it('registers a folder of the same name found in the search folders, under the group\'s name', async () => {
    setGitConfig({ repos: [{ name: 'Web', path: '/r/web' }] })
    const a = adapter([{ name: 'web', path: '/r/web', registeredAs: 'Web' }, { name: 'api', path: '/r/api', registeredAs: null }])
    const picker = { pickDirectory: vi.fn() }
    render(<MissingReposNotice names={['Api']} adapter={a} picker={picker} roots={['/r']} />)
    fireEvent.click(screen.getByRole('button', { name: 'Locate Api' }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Added Api from /r/api'))
    expect(getGitConfig().repos).toEqual([{ name: 'Web', path: '/r/web' }, { name: 'Api', path: '/r/api' }])
    expect(a.discover).toHaveBeenCalledWith(['/r'], [{ name: 'Web', path: '/r/web' }])
    expect(picker.pickDirectory).not.toHaveBeenCalled()
  })

  it('asks for the folder when the search folders have none of that name', async () => {
    const picker = { pickDirectory: vi.fn(async () => 'D:/elsewhere/api-server') }
    render(<MissingReposNotice names={['Api']} adapter={adapter([])} picker={picker} roots={['/r']} />)
    fireEvent.click(screen.getByRole('button', { name: 'Locate Api' }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Added Api from the folder you chose'))
    expect(getGitConfig().repos).toEqual([{ name: 'Api', path: 'D:/elsewhere/api-server' }])
  })

  it('changes nothing when the folder picker is cancelled', async () => {
    const picker = { pickDirectory: vi.fn(async () => null) }
    render(<MissingReposNotice names={['Api']} adapter={adapter([])} picker={picker} roots={[]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Locate Api' }))
    await waitFor(() => expect(picker.pickDirectory).toHaveBeenCalled())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Locate Api' }).disabled).toBe(false))
    expect(getGitConfig().repos).toEqual([])
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('reports a repository that is already registered under another name', async () => {
    setGitConfig({ repos: [{ name: 'api-old', path: '/r/api' }] })
    const picker = { pickDirectory: vi.fn(async () => '/r/api') }
    render(<MissingReposNotice names={['Api']} adapter={adapter([])} picker={picker} roots={['/r']} />)
    fireEvent.click(screen.getByRole('button', { name: 'Locate Api' }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('That repository is already registered as api-old'))
  })

  it('finds the repository by its recorded remote, whatever its folder is called here', async () => {
    const a = adapter([
      { name: 'Api', path: '/r/Api', registeredAs: null, remote: 'https://github.com/o/other.git' },
      { name: 'service', path: '/r/service', registeredAs: null, remote: 'git@github.com:o/api.git' },
    ])
    render(<MissingReposNotice names={['Api']} remotes={{ Api: 'github.com/o/api' }} adapter={a} picker={{ pickDirectory: vi.fn() }} roots={['/r']} />)
    fireEvent.click(screen.getByRole('button', { name: 'Locate Api' }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Added Api from /r/service'))
    expect(getGitConfig().repos).toEqual([{ name: 'Api', path: '/r/service' }])
  })

  it('refuses a chosen folder whose remote is a different repository', async () => {
    const picker = { pickDirectory: vi.fn(async () => '/x/api') }
    const a = adapter([], { '/x/api': 'https://github.com/o/fork.git' })
    render(<MissingReposNotice names={['Api']} remotes={{ Api: 'github.com/o/api' }} adapter={a} picker={picker} roots={['/r']} />)
    fireEvent.click(screen.getByRole('button', { name: 'Locate Api' }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe("That folder's remote is github.com/o/fork, not github.com/o/api."))
    expect(getGitConfig().repos).toEqual([])
  })

  it('accepts a chosen folder with the same remote over another protocol', async () => {
    const picker = { pickDirectory: vi.fn(async () => '/x/api') }
    const a = adapter([], { '/x/api': 'git@github.com:o/api.git' })
    render(<MissingReposNotice names={['Api']} remotes={{ Api: 'github.com/o/api' }} adapter={a} picker={picker} roots={['/r']} />)
    fireEvent.click(screen.getByRole('button', { name: 'Locate Api' }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Added Api from the folder you chose'))
  })
})
