// HTML files: telling them apart, naming them, and what a page needs to run where it has no address of its own.

export const MAX_TEXT_BYTES = 5 * 1024 * 1024 // the largest text file the Editor opens
export const MAX_HTML_BYTES = 25 * 1024 * 1024 // a page often carries its own pictures and fonts

/** True for an HTML file: by its extension, or by the type the sender gave it. */
export function isHtmlFile({ name, type } = {}) {
  if (/^text\/html$/i.test(String(type || '').split(';')[0].trim())) return true
  return /\.html?$/i.test(String(name || ''))
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", nbsp: ' ' }

/** A page's name: its <title>, or 'Untitled'. */
export function htmlAutoName(text) {
  const title = String(text ?? '').match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? ''
  return title.replace(/&(#?\w+);/g, (all, name) => ENTITIES[name.toLowerCase()] ?? all).replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled'
}

// Runs first in the page. Its frame has no origin, so the browser refuses it storage (the page would stop at its first use) and
// reads "#section" as an address in the app. This gives it storage that lasts until it closes, scrolls in-page links itself, and
// asks the app to open web links (HtmlPreview listens).
const SHIM = `(function () {
  function store() {
    var items = new Map();
    return {
      getItem: function (k) { k = String(k); return items.has(k) ? items.get(k) : null; },
      setItem: function (k, v) { items.set(String(k), String(v)); },
      removeItem: function (k) { items.delete(String(k)); },
      clear: function () { items.clear(); },
      key: function (i) { return Array.from(items.keys())[i] ?? null; },
      get length() { return items.size; }
    };
  }
  ['localStorage', 'sessionStorage'].forEach(function (name) {
    Object.defineProperty(window, name, { value: store(), configurable: true });
  });
  window.addEventListener('click', function (e) {
    var a = !e.defaultPrevented && e.target && e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    var href = a.getAttribute('href');
    if (href.charAt(0) === '#') { e.preventDefault(); location.hash = href; }
    else if (/^https?:/i.test(a.href)) { e.preventDefault(); window.parent.postMessage({ type: 'nexusmd:page-link', url: a.href }, '*'); }
  });
})()`

// Everything that may come before a page's first own element.
const PROLOGUE = /^(?:\s|<!--[\s\S]*?-->|<!doctype[^>]*>|<html\b[^>]*>|<head\b[^>]*>)*/i

/** The page with the stand-in above as its first script. */
export function withPageShim(html) {
  const at = html.match(PROLOGUE)[0].length
  return `${html.slice(0, at)}<script data-nexus-shim>${SHIM}</script>${html.slice(at)}`
}
