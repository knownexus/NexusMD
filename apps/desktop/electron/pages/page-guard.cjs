'use strict';

// What an HTML page shown in the app window may do: where its frame may go, and which permissions it gets.
// Pure and dependency-free (no electron import) so it can be unit-tested.
const { SCHEME } = require('./page-host.cjs');

const parse = url => (URL.canParse(url) ? new URL(url) : null);
const isPage = url => url?.protocol === `${SCHEME}:`;

// A will-frame-navigate handler. The page's own frame stays at its own address; a web link opens in the link window instead,
// and anything else is stopped. Frames inside the page are the page's own business (it can't see out of them).
function createFrameGuard({ openLink, isAllowedUrl }) {
  return details => {
    if (details.isMainFrame) return; // the app itself: see link-window/navigation-guard.cjs
    const { frame } = details;
    if (frame?.parent?.parent) return;
    const from = parse(frame?.url ?? '');
    const to = parse(details.url);
    // A preview's frame starts blank and is then sent to its page; once there, only the same address will do.
    if (isPage(to) && frame && (!isPage(from) || from.host === to.host)) return;
    details.preventDefault();
    if (isAllowedUrl(details.url)) openLink(details.url);
  };
}

const PAGE_PERMISSIONS = new Set(['clipboard-sanitized-write', 'fullscreen']);

// The app's own frame keeps Electron's default (everything); every frame inside it is a page, or something a page embeds.
const pagePermission = (permission, isMainFrame) => isMainFrame || PAGE_PERMISSIONS.has(permission);

module.exports = { createFrameGuard, pagePermission };
