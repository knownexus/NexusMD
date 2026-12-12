// db-manager-config.js — persists a list of named Database Manager connections.
//
// Non-secret metadata (name, type, host, port, ...) for the whole list is
// stored as one JSON blob under a profile-namespaced localStorage key.
// Anything that can carry a credential (the password, or a connection string —
// which may embed one, e.g. mssql://user:pass@host/db) is stored separately,
// per connection id, through the secureStorage adapter instead — same split
// used by the api-client module's secretStorageKey/setSecretVar (see
// packages/core/src/modules/api-client/var-resolve.js), just keyed by
// connection id instead of collection/env/var name.
import { upsertConnection, removeConnection, generateConnectionId, rendererLog, ignore } from '@nexusmd/core'
import { getProfileKey } from '@nexusmd/shell-sdk'

const log = rendererLog('database', 'config')

const LIST_KEY = () => getProfileKey('dbManager.connections')
// SQLite file paths, by connection id. They only mean something on this machine, so they are kept
// apart from the list (which syncs to every device) under a `.local` key, which account sync keeps
// per device. A SQLite connection saved on another device shows here with no file until one is chosen.
const LOCAL_KEY = () => getProfileKey('dbManager.local')

function readLocal() {
  try {
    const parsed = JSON.parse(localStorage.getItem(LOCAL_KEY()) || 'null')
    return parsed && typeof parsed === 'object' && parsed.filePaths && typeof parsed.filePaths === 'object' ? parsed.filePaths : {}
  } catch (err) {
    ignore(log, 'unreadable SQLite paths are treated as none; each connection asks for its file again', err, 'warn')
    return {}
  }
}
const secretKey = (id) => getProfileKey('dbManager.secret.' + id)

/**
 * All saved connections' metadata (no secrets), in save order.
 * @returns {{id: string, name: string, type: 'sqlserver'|'sqlite', inputMode: 'fields'|'connstr',
 *            host: string, port: string, database: string, filePath: string, user: string,
 *            encrypt: boolean, trustServerCertificate: boolean,
 *            authentication?: 'sql'|'azure-ad-interactive'}[]}
 */
export function listSavedConnections() {
  try {
    const raw = localStorage.getItem(LIST_KEY())
    const parsed = raw ? JSON.parse(raw) : []
    if (!Array.isArray(parsed)) return []
    // Paths come only from this device; one left in the synced list may be another machine's.
    const paths = readLocal()
    return parsed.map(c => (c && typeof c === 'object' && 'filePath' in c
      ? { ...c, filePath: typeof paths[c.id] === 'string' ? paths[c.id] : '' }
      : c))
  } catch {
    return []
  }
}

function writeList(list) {
  const filePaths = {}
  const shared = list.map(c => {
    if (!c || typeof c !== 'object' || !('filePath' in c)) return c
    if (c.filePath) filePaths[c.id] = c.filePath
    return { ...c, filePath: '' }
  })
  localStorage.setItem(LOCAL_KEY(), JSON.stringify({ filePaths }))
  localStorage.setItem(LIST_KEY(), JSON.stringify(shared))
}

/**
 * Insert or update a connection's metadata (by `meta.id`, if given) and, if
 * `secret` is non-empty, its password/connection string.
 * @returns {Promise<string>} the connection's id (generated if `meta.id` was absent).
 */
export async function saveConnection(secureStorage, meta, secret) {
  const id = meta.id || generateConnectionId()
  const next = upsertConnection(listSavedConnections(), { ...meta, id })
  writeList(next)
  if (secret) await secureStorage?.set?.(secretKey(id), secret)
  return id
}

/** Read a connection's saved secret (password or connection string), or '' if none. */
export async function getConnectionSecret(secureStorage, id) {
  return (await secureStorage?.get?.(secretKey(id))) ?? ''
}

/** Remove a connection's metadata and its secret. */
export async function deleteConnection(secureStorage, id) {
  writeList(removeConnection(listSavedConnections(), id))
  await secureStorage?.remove?.(secretKey(id))
}
