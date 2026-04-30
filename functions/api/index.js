'use strict';

/**
 * Catalyst function entrypoint. The Catalyst Advanced I/O runtime expects
 * `module.exports` to be an Express-compatible handler.
 *
 * In production:
 *   - We initialize the Catalyst SDK from the incoming request.
 *   - getUserId reads the authenticated user from the Catalyst session and
 *     falls back to 401 if absent.
 *   - The DB is the Catalyst Data Store-backed repository.
 *
 * For local dev / smoke testing without Catalyst:
 *   - Set MONEY_MANAGER_DEV=1 and the function uses an in-memory DB and reads
 *     the user id from x-user-id header.
 */

const { createApp } = require('./lib/app');
const { createMemoryDb } = require('./lib/db-memory');

let devApp = null;

function buildDevApp() {
  if (!devApp) {
    const db = createMemoryDb();
    devApp = createApp({
      db,
      getUserId: (req) => req.headers['x-user-id'] || null,
    });
  }
  return devApp;
}

function buildCatalystApp(req) {
  // Lazy-require so tests don't pull in the SDK.
  const catalyst = require('zcatalyst-sdk-node');
  const { createCatalystDb } = require('./lib/db');
  const app = catalyst.initialize(req);
  const db = createCatalystDb(app);
  return createApp({
    db,
    getUserId: (request) => {
      // Catalyst attaches userauth info on the request via the SDK middleware.
      const u = request?.catalyst?.user || request?.zcatalyst?.user;
      if (u && (u.user_id || u.id)) return String(u.user_id || u.id);
      return null;
    },
  });
}

module.exports = (req, res) => {
  if (process.env.MONEY_MANAGER_DEV === '1') {
    return buildDevApp()(req, res);
  }
  // Each invocation initializes the SDK with the current request so that
  // session / auth context is available.
  try {
    return buildCatalystApp(req)(req, res);
  } catch (err) {
    res.status(500).json({ error: 'init_failed', message: err.message });
  }
};
