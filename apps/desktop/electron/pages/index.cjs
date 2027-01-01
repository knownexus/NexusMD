'use strict';

// Connects page previews (page-host.cjs, page-guard.cjs) to Electron. Renderer side: window.electronAPI.pages.
const { pathToFileURL } = require('url');
const { createPageHost, SCHEME } = require('./page-host.cjs');
const { createFrameGuard, pagePermission } = require('./page-guard.cjs');

// Before the app is ready (Electron takes schemes only then). `standard` gives each page an origin of its own, and with it its own storage.
function registerPageScheme(protocol) {
  protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
}

// Once the app is ready. `isAppContents(webContents)` is true for the app window, the only one that shows pages.
function registerPages({ ipcMain, protocol, session, net, isAppContents }) {
  const host = createPageHost({
    // The request's headers go along, so a page's audio and video can be read in ranges.
    fetchFile: (file, request) => net.fetch(pathToFileURL(file).href, { headers: request.headers, bypassCustomProtocolHandlers: true }),
  });
  protocol.handle(SCHEME, request => host.handle(request));

  const watched = new WeakSet();
  const watch = contents => {
    if (watched.has(contents)) return;
    watched.add(contents);
    const drop = () => host.closeOwner(contents.id);
    contents.on('destroyed', drop);
    contents.on('did-start-navigation', details => { if (details.isMainFrame && !details.isSameDocument) drop(); });
  };
  ipcMain.handle('pages:open', (event, page) => {
    if (!isAppContents(event.sender)) throw new Error('Pages are shown in the app window only.');
    watch(event.sender);
    return host.open(event.sender.id, page);
  });
  ipcMain.handle('pages:close', (event, token) => host.close(event.sender.id, token));

  const restricted = new WeakSet();
  const allowed = (contents, permission, details) => {
    if (contents && restricted.has(contents)) return pagePermission(permission, false);
    return !isAppContents(contents) || pagePermission(permission, details?.isMainFrame !== false);
  };
  session.setPermissionRequestHandler((contents, permission, callback, details) => callback(allowed(contents, permission, details)));
  session.setPermissionCheckHandler((contents, permission, _origin, details) => allowed(contents, permission, details));

  // Gives a window no more permissions than a page has: for a window opened from the app window, where pages run.
  return { restrict: contents => { restricted.add(contents); } };
}

module.exports = { registerPageScheme, registerPages, createFrameGuard };
