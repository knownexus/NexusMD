'use strict';

// The silent update check repeats while the app runs (it used to run only at launch, so a copy left open for days never
// heard of a release), and a version the user put off with "Later" is not offered again until a newer one appears.

const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

// The shell's logger under the updater's scope; plain console when run outside the app (tests).
const log = { warn: (...a) => (globalThis.log?.scope ? globalThis.log.scope('updater') : console).warn(...a) };

/** Run `check` every CHECK_EVERY_MS without keeping the app alive. Returns a function that stops it. */
function startPeriodicChecks({ check, setInterval: every = setInterval, clearInterval: stop = clearInterval } = {}) {
  const timer = every(() => {
    try { check(); } catch (err) { log.warn('periodic update check failed', err); }
  }, CHECK_EVERY_MS);
  timer?.unref?.();
  return () => stop(timer);
}

/** Which versions to offer: all of them, except one the user already put off (until they ask for a check). */
function createOfferGate() {
  let declined = null;
  return {
    shouldOffer: (version) => version !== declined,
    decline: (version) => { declined = version; },
    forget: () => { declined = null; },
  };
}

module.exports = { startPeriodicChecks, createOfferGate, CHECK_EVERY_MS };
