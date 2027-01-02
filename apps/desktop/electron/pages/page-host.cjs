'use strict';

// HTML pages shown in the app (the Editor's and Documents' previews). Each page has an address of its own,
// nexus-page://<id>/<file name>, so the browser keeps its storage apart from the app's and from other pages'. The id is a
// hash of the file's path, so a file finds what it stored again next time.
//
// The page itself is answered from the text the preview handed over (which may have unsaved edits); anything beside it is
// read from the file's folder and below. Only pages that are open in a preview are served at all.
//
// No electron import, so it can be unit-tested; the shell supplies fetchFile (see index.cjs).
const path = require('path');
const crypto = require('crypto');
const fsp = require('fs/promises');
const { moduleLogger, ignore } = require('@nexusmd/main-kit/logging');

const modLog = moduleLogger('core');

const SCHEME = 'nexus-page';
const CASE_INSENSITIVE = process.platform === 'win32' || process.platform === 'darwin';

const refuse = (status = 404) => new Response(status === 404 ? 'Not found' : 'Not allowed', { status, headers: { 'content-type': 'text/plain' } });
// Dot files (.env, .git, .ssh) are never a page's business; a dot segment also covers "..".
const plain = segments => segments.every(s => s && !s.startsWith('.') && !/[\\/\0]/.test(s));

function hostId({ path: file, key }) {
  const name = file ? `file:${CASE_INSENSITIVE ? file.toLowerCase() : file}` : `key:${key}`;
  return crypto.createHash('sha256').update(name).digest('hex').slice(0, 32);
}

function createPageHost({ fetchFile, realpath = fsp.realpath }) {
  // Open pages, oldest first: { owner, token, id, name, text, dir }.
  let pages = [];

  function open(owner, { path: file, key, name, text } = {}) {
    if (!file === !key) throw new Error('A page needs either a path or a key.');
    if (file && (typeof file !== 'string' || !path.isAbsolute(file))) throw new Error('Only full paths can be shown.');
    if (typeof text !== 'string' || typeof name !== 'string' || !name) throw new Error('There is no page to show.');
    const full = file ? path.resolve(file) : null;
    const page = { owner, token: crypto.randomUUID(), id: hostId({ path: full, key }), name, text, dir: full ? path.dirname(full) : null };
    pages.push(page);
    return { url: `${SCHEME}://${page.id}/${encodeURIComponent(name)}?v=${page.token}`, token: page.token };
  }

  // A file beside the page, by real path, so a link inside the folder can't lead out of it.
  async function neighbour(dir, segments) {
    if (!plain(segments)) return null;
    try {
      const root = await realpath(dir);
      const real = await realpath(path.join(dir, ...segments));
      const rel = path.relative(root, real);
      if (!rel || path.isAbsolute(rel) || !plain(rel.split(path.sep))) return null;
      return real;
    } catch (err) { ignore(modLog, 'a file beside a page is missing or unreadable; the page is told it was not found', err, 'debug'); return null; }
  }

  async function handle(request) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return refuse(405);
    const url = new URL(request.url);
    const open = pages.filter(p => p.id === url.host);
    if (!open.length) return refuse();
    let segments;
    try { segments = url.pathname.slice(1).split('/').map(decodeURIComponent); } catch (err) { ignore(modLog, 'a page asked for an address that cannot be decoded', err, 'debug'); return refuse(); }

    const token = url.searchParams.get('v');
    const own = open.filter(p => segments.length === 1 && p.name === segments[0]);
    if (own.length) {
      const page = token ? own.find(p => p.token === token) : own.at(-1);
      if (!page) return refuse();
      return new Response(request.method === 'HEAD' ? null : page.text, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
    }

    const dir = open.find(p => p.dir)?.dir;
    const file = dir && await neighbour(dir, segments);
    if (!file) return refuse();
    try { return await fetchFile(file, request); } catch (err) { modLog.warn('a file beside a page could not be read', err); return refuse(); }
  }

  return {
    open,
    close(owner, token) { pages = pages.filter(p => p.owner !== owner || p.token !== token); },
    closeOwner(owner) { pages = pages.filter(p => p.owner !== owner); },
    handle,
  };
}

module.exports = { createPageHost, SCHEME };
