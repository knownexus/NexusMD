import { describe, it, expect } from 'vitest'
import { platformInfo, isWindows, defaultReposFolder } from './platform-paths.js'

describe('platform paths', () => {
  it('uses C:/repos on Windows, and when the platform is unknown', () => {
    expect(defaultReposFolder(platformInfo({ platform: 'win32', homeDir: 'C:\\Users\\me' }))).toBe('C:/repos')
    expect(defaultReposFolder(platformInfo(null))).toBe('C:/repos')
    expect(isWindows(platformInfo(undefined))).toBe(true)
  })

  it('uses ~/repos on macOS and Linux', () => {
    expect(defaultReposFolder(platformInfo({ platform: 'darwin', homeDir: '/Users/me/' }))).toBe('/Users/me/repos')
    expect(defaultReposFolder(platformInfo({ platform: 'linux', homeDir: '/home/me' }))).toBe('/home/me/repos')
  })

  it('has no default off Windows when the home folder is unknown', () => {
    expect(defaultReposFolder(platformInfo({ platform: 'linux' }))).toBeNull()
  })
})
