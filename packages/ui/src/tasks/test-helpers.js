// Test-only helpers for the tasks tests.

/** A Storage-like map with key()/length, as getWeeksWithData and the damaged-copy keeper need. */
export function memStorage(init = {}) {
  const m = new Map(Object.entries(init))
  return {
    getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)) }, removeItem: k => { m.delete(k) },
    key: i => [...m.keys()][i] ?? null, get length() { return m.size }, _map: m,
  }
}
