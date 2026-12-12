// time-log-key.js — where the phone keeps each profile's time log: `helm.p.<pid>.timelog.v1`, the
// same name as the desktop's `nexusmd.p.<pid>.timelog.v1`, so account sync shares it between them.
//
// The phone used to pass the desktop's name through its own profile keys, which stored the log at
// `helm.p.<pid>.nexusmd.timelog.v1`. migrateTimeLogKeys moves each profile's log to the new key once,
// at boot (main.jsx imports this right after profile-migration.js). If the new key already holds a
// log (one a sync brought in first), the two are joined by entry id, the new key's entry winning.
import { getProfileKey } from './profile-keys.js';

export const timeLogKey = () => getProfileKey('helm.timelog.v1');

const OLD = /^helm\.p\.([^.]+)\.nexusmd\.timelog\.v1$/;

const parse = (raw) => {
  try { const v = JSON.parse(raw); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; }
};

/** Joins two time logs ({ entries: [...] , ...}): every entry of both, by id, `kept`'s winning. */
export function joinTimeLogs(kept, moved) {
  const entries = Array.isArray(kept.entries) ? [...kept.entries] : [];
  const ids = new Set(entries.map((e) => e && e.id).filter((id) => id != null));
  for (const e of Array.isArray(moved.entries) ? moved.entries : []) {
    if (e && e.id != null && ids.has(e.id)) continue;
    entries.push(e);
  }
  return { ...moved, ...kept, entries };
}

export function migrateTimeLogKeys(storage = localStorage) {
  const old = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k && OLD.test(k)) old.push(k);
  }
  for (const k of old) {
    const to = `helm.p.${OLD.exec(k)[1]}.timelog.v1`;
    const raw = storage.getItem(k);
    const moved = parse(raw);
    if (!moved) continue; // an unreadable log stays where it is rather than being lost
    const current = storage.getItem(to);
    const kept = current == null ? null : parse(current);
    if (current != null && !kept) continue; // never overwrite a log that doesn't parse
    storage.setItem(to, kept ? JSON.stringify(joinTimeLogs(kept, moved)) : raw);
    storage.removeItem(k);
  }
}

try { if (typeof localStorage !== 'undefined') migrateTimeLogKeys(); } catch (_) { /* storage blocked: the old key is read again next boot */ }
