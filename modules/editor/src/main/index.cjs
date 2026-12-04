'use strict';

// Main-process side of the Editor app. The shell calls register(ctx) once at startup.
//
//   ctx.ipcMain
//   ctx.send(channel, msg)         push a message to the main window
//   ctx.argv                       the command line this launch started with
//   ctx.onSecondInstance(fn)       fn(argv) when the app is launched again while running; returns an unsubscribe
//
// Files named on the command line (the OS "open with" case) wait in a queue until the window asks
// for them, since the window is not there yet at startup; files from a later launch are pushed
// straight to the window.
const { withLogging } = require('@nexusmd/main-kit/with-logging');
const files = require('./editor-files.cjs');
const { createWatcher } = require('./editor-watch.cjs');

function register(ctx) {
  const handle = withLogging(ctx.ipcMain, ctx.log);
  // `electron .` (an unpackaged run) puts the app's own folder second on the command line; a
  // packaged app has only the files it was given.
  const unpackaged = ctx.defaultApp ?? process.defaultApp;
  const argvOf = argv => (unpackaged && Array.isArray(argv) ? [argv[0], ...argv.slice(2)] : argv);
  const pending = files.pathsFromArgv(argvOf(ctx.argv));

  handle('editor:stat', (_e, p) => files.stat(p));
  handle('editor:read', (_e, p) => files.read(p));
  handle('editor:write', (_e, p, text, options) => files.write(p, text, options));
  handle('editor:list', (_e, p) => files.list(p));
  // The Documents tabs ask for the files they have open to be watched; a change on disk is pushed to the window.
  const watcher = createWatcher({ read: p => files.read(p), send: ctx.send });
  const checked = paths => (Array.isArray(paths) ? paths : []).map(p => files.checkPath(p));
  handle('editor:watch', (_e, paths) => watcher.watch(checked(paths)));
  handle('editor:unwatch', (_e, paths) => watcher.unwatch(checked(paths)));
  // What was opened with the app before the window could be told; handed over once.
  // Until then the window is not listening, so files from other launches in the meantime (ten files opened at once start ten
  // launches) join the queue instead of being pushed to a window that would drop them.
  // A page that asked stops being "ready" when it reloads or closes: its next page listens only once its apps have
  // loaded (the split layout loads them after the page itself), so files pushed in between would be lost. They queue
  // instead, and the next page takes them when it asks.
  let windowReady = false;
  let watched = null;
  const notReady = () => { windowReady = false; };
  const onNavigation = (details, url, isInPlace, isMainFrame) => {
    // Electron passes a details object; older versions passed (event, url, isInPlace, isMainFrame).
    const d = details && typeof details === 'object' && 'isMainFrame' in details ? details : { isMainFrame, isSameDocument: isInPlace };
    if (d.isMainFrame && !d.isSameDocument) notReady();
  };
  const watch = (page) => {
    if (!page?.on || page === watched) return;
    if (watched?.removeListener) {
      watched.removeListener('did-start-navigation', onNavigation);
      watched.removeListener('did-navigate', notReady);
      watched.removeListener('destroyed', notReady);
    }
    watched = page;
    page.on('did-start-navigation', onNavigation);
    // A request handled after a reload started is watched too late to see it start; the commit is still to come.
    page.on('did-navigate', notReady);
    page.on('destroyed', notReady);
  };
  handle('editor:take-pending', (e) => {
    // The page that asked has already navigated away (Electron gives its message no frame): the files wait for its successor.
    if (e && 'senderFrame' in e && !e.senderFrame) return [];
    windowReady = true;
    watch(e?.sender);
    return pending.splice(0);
  });

  const off = ctx.onSecondInstance?.(argv => {
    const paths = files.pathsFromArgv(argvOf(argv));
    if (!paths.length) return;
    if (windowReady) ctx.send('editor:open-request', paths);
    else pending.push(...paths);
  });

  return { dispose: () => { off?.(); watcher.dispose(); } };
}

module.exports = { register };
