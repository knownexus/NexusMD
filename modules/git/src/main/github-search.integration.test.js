// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { execFileSync } from 'child_process'
import { register } from './git.cjs'
import { createGithubSearch } from './github-search.cjs'

let root, bare, cache, shaA, shaB, realGit
const saved = { global: process.env.GIT_CONFIG_GLOBAL, nosystem: process.env.GIT_CONFIG_NOSYSTEM }
const run = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim()
const quiet = { logger: { scope: () => ({ error: () => {}, info: () => {}, warn: () => {} }) } }

beforeAll(() => {
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'nexusmd-ghs-')))
  const globalConfig = path.join(root, 'gitconfig')
  fs.writeFileSync(globalConfig, '[user]\n\tname = Test\n\temail = test@example.invalid\n[core]\n\tautocrlf = false\n')
  process.env.GIT_CONFIG_GLOBAL = globalConfig
  process.env.GIT_CONFIG_NOSYSTEM = '1'
  const work = path.join(root, 'work')
  fs.mkdirSync(path.join(work, 'src'), { recursive: true })
  run(work, 'init', '-b', 'main')
  fs.writeFileSync(path.join(work, 'src/a.cs'), 'one\nfoo bar\n')
  run(work, 'add', '.'); run(work, 'commit', '-m', 'A')
  shaA = run(work, 'rev-parse', 'HEAD')
  fs.writeFileSync(path.join(work, 'src/b.cs'), 'second foo\n')
  run(work, 'add', '.'); run(work, 'commit', '-m', 'B')
  shaB = run(work, 'rev-parse', 'HEAD')
  bare = path.join(root, 'remote.git')
  run(root, 'clone', '--bare', '-q', work, bare)
  run(bare, 'config', 'uploadpack.allowReachableSHA1InWant', 'true')
  cache = path.join(root, 'cache')
  realGit = register({ handle: () => {} }, quiet).git
})

afterAll(() => {
  if (saved.global === undefined) delete process.env.GIT_CONFIG_GLOBAL; else process.env.GIT_CONFIG_GLOBAL = saved.global
  if (saved.nosystem === undefined) delete process.env.GIT_CONFIG_NOSYSTEM; else process.env.GIT_CONFIG_NOSYSTEM = saved.nosystem
  fs.rmSync(root, { recursive: true, force: true })
})

const searcher = (remote = `file://${bare}`) => {
  const calls = []
  const git = (cwd, args, opts = {}) => { calls.push({ cwd, args, env: opts.env || null }); return realGit(cwd, args, opts) }
  const s = createGithubSearch({ git, cacheDir: cache, remoteFor: () => remote })
  return { s, calls }
}
const missing = () => `file://${path.join(root, 'missing.git')}`
const paths = r => r.results.map(x => x.path).sort()

describe('github search clone', () => {
  it('fetches the asked commit on the first search and finds its lines', async () => {
    const { s } = searcher()
    expect(paths(await s.grep('acme/web', shaA, null, 'foo', {}))).toEqual(['src/a.cs'])
    expect(fs.existsSync(path.join(cache, 'acme__web', '.git'))).toBe(true)
  })

  it('fetches nothing when the clone is already at that commit', async () => {
    const { s, calls } = searcher()
    await s.grep('acme/web', shaA, null, 'foo', {})
    expect(calls.some(c => c.args[0] === 'fetch')).toBe(false)
  })

  it('moves to another commit when asked, and searches that one', async () => {
    const { s } = searcher()
    expect(paths(await s.grep('acme/web', shaB, null, 'foo', {}))).toEqual(['src/a.cs', 'src/b.cs'])
    expect(paths(await s.grep('acme/web', shaA, null, 'foo', {}))).toEqual(['src/a.cs'])
  })

  it('hands the token to git through the environment only', async () => {
    const { s, calls } = searcher()
    await s.grep('acme/tok', shaA, 'SECRET-T', 'foo', {})
    const fetch = calls.find(c => c.args[0] === 'fetch')
    // Scoped to github.com, so a mirror set up with url.<x>.insteadOf never receives it.
    expect(fetch.env).toMatchObject({ GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.https://github.com/.extraHeader', GIT_CONFIG_VALUE_0: 'Authorization: Bearer SECRET-T' })
    expect(calls.flatMap(c => c.args).join(' ')).not.toContain('SECRET-T')
    expect(fs.readFileSync(path.join(cache, 'acme__tok', '.git', 'config'), 'utf8')).not.toContain('SECRET-T')
  })

  it('leaves no folder behind when the first fetch fails, and keeps a clone that had a commit', async () => {
    const bad = searcher(missing()).s
    const err = await bad.grep('acme/gone', shaA, 'SECRET-T', 'foo', {}).then(() => null, e => e)
    expect(err.message).toBe("Couldn't download acme/gone to search it.")
    expect(err.message).not.toContain('SECRET-T')
    expect(fs.existsSync(path.join(cache, 'acme__gone'))).toBe(false)
    await searcher().s.grep('acme/kept', shaA, null, 'foo', {})
    await expect(searcher(missing()).s.grep('acme/kept', shaB, null, 'foo', {})).rejects.toThrow("Couldn't download acme/kept to search it.")
    expect(fs.existsSync(path.join(cache, 'acme__kept', '.git'))).toBe(true)
  })

  it('refuses odd repo names and shas before running git', async () => {
    const { s, calls } = searcher()
    for (const [name, sha] of [['../x/y', shaA], ['acme/a b', shaA], ['acme', shaA], ['acme/web', '--upload-pack=x'], ['acme/..', shaA]]) {
      await expect(s.grep(name, sha, null, 'foo', {})).rejects.toThrow(/not a GitHub repository|not a commit/)
    }
    expect(calls).toEqual([])
    expect(fs.readdirSync(root).sort()).toEqual(['cache', 'gitconfig', 'remote.git', 'work'])
  })

  it('runs two searches on the same repo one after the other', async () => {
    const { s } = searcher()
    const [a, b] = await Promise.all([s.grep('acme/web', shaB, null, 'second', {}), s.grep('acme/web', shaA, null, 'foo', {})])
    expect(paths(a)).toEqual(['src/b.cs'])
    expect(paths(b)).toEqual(['src/a.cs'])
  })

  it('prunes clones not used for 30 days, and only those', async () => {
    const { s } = searcher()
    await s.grep('acme/old', shaA, null, 'foo', {})
    await s.grep('acme/new', shaA, null, 'foo', {})
    const past = new Date(Date.now() - 31 * 24 * 3600 * 1000)
    fs.utimesSync(path.join(cache, 'acme__old'), past, past)
    expect(await s.prune({ olderThanDays: 30 })).toContain('acme__old')
    expect(fs.existsSync(path.join(cache, 'acme__old'))).toBe(false)
    expect(fs.existsSync(path.join(cache, 'acme__new'))).toBe(true)
  })

  // The runner rejects (rather than answering with a code) on a timeout or when git cannot start.
  const throwing = (when) => (cwd, args, opts) => (when(args) ? Promise.reject(new Error(`git ${args[0]} timed out after 30s`)) : realGit(cwd, args, opts))

  it('a timed-out checkout on a fresh clone leaves no folder and says it could not download', async () => {
    const s = createGithubSearch({ git: throwing(a => a[0] === 'checkout'), cacheDir: cache, remoteFor: () => `file://${bare}` })
    await expect(s.grep('acme/slow', shaA, null, 'foo', {})).rejects.toThrow("Couldn't download acme/slow to search it.")
    expect(fs.existsSync(path.join(cache, 'acme__slow'))).toBe(false)
  })

  it('a timed-out fetch keeps a clone that had a commit; a failed checkout there removes it rather than leave it half-changed', async () => {
    await searcher().s.grep('acme/half', shaA, null, 'foo', {})
    const offline = createGithubSearch({ git: throwing(a => a[0] === 'fetch'), cacheDir: cache, remoteFor: () => `file://${bare}` })
    await expect(offline.grep('acme/half', shaB, null, 'foo', {})).rejects.toThrow("Couldn't download acme/half to search it.")
    expect(fs.existsSync(path.join(cache, 'acme__half', '.git'))).toBe(true)
    const stuck = createGithubSearch({ git: throwing(a => a[0] === 'checkout'), cacheDir: cache, remoteFor: () => `file://${bare}` })
    await expect(stuck.grep('acme/half', shaB, null, 'foo', {})).rejects.toThrow("Couldn't download acme/half to search it.")
    expect(fs.existsSync(path.join(cache, 'acme__half'))).toBe(false)
  })

  it('runs none of the user\'s own hooks or templates on the downloaded tree, and skips LFS downloads', async () => {
    const hooks = path.join(root, 'user-hooks')
    const marker = path.join(root, 'hook-ran')
    fs.mkdirSync(path.join(hooks, 'hooks'), { recursive: true })
    for (const f of [path.join(hooks, 'post-checkout'), path.join(hooks, 'hooks', 'post-checkout')]) {
      fs.writeFileSync(f, `#!/bin/sh\ntouch "${marker}"\n`, { mode: 0o755 })
    }
    const cfg = path.join(root, 'gitconfig-hooks')
    fs.writeFileSync(cfg, fs.readFileSync(process.env.GIT_CONFIG_GLOBAL, 'utf8') + `[core]\n\thooksPath = ${hooks}\n[init]\n\ttemplateDir = ${hooks}\n`)
    const before = process.env.GIT_CONFIG_GLOBAL
    process.env.GIT_CONFIG_GLOBAL = cfg
    try {
      const { s, calls } = searcher()
      await s.grep('acme/hooked', shaA, null, 'foo', {})
      expect(fs.existsSync(marker)).toBe(false)
      expect(calls.find(c => c.args[0] === 'checkout' || c.args.includes('checkout')).env).toMatchObject({ GIT_LFS_SKIP_SMUDGE: '1' })
    } finally {
      process.env.GIT_CONFIG_GLOBAL = before
    }
  })
})
