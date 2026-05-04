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
      getUserId: (req) => {
        // Custom header (Authorization: Bearer is intercepted by the
        // Catalyst gateway as an OAuth token).
        const headerToken = req.headers && (req.headers['x-mm-token'] || req.headers['X-MM-Token']);
        if (headerToken && db.mobileTokens) {
          const token = String(headerToken).trim();
          if (token) {
            const t = db.mobileTokens.getByToken(token);
            if (t) {
              try { db.mobileTokens.touch(t.id); } catch (_e) { /* noop */ }
              return t.user_id;
            }
          }
        }
        return req.headers['x-user-id'] || null;
      },
    });
  }
  return devApp;
}

function buildCatalystApp(req) {
  // Lazy-require so tests don't pull in the SDK.
  const catalyst = require('zcatalyst-sdk-node');
  const { createCatalystDb } = require('./lib/db');
  // User-scoped instance: used to identify the signed-in end user.
  const userApp = catalyst.initialize(req, { scope: 'user' });
  // Admin-scoped instance: used for Data Store reads/writes (requires
  // privileged access). Per-user isolation is enforced by including
  // user_id = '<session user>' in every query.
  const adminApp = catalyst.initialize(req, { scope: 'admin' });
  const db = createCatalystDb(adminApp);
  const expressApp = createApp({
    db,
    getUserId: (request) => request._catalystUserId || null,
  });
  return async (request, response) => {
    // Accept X-MM-Token header as an alternative to the Catalyst session
    // cookie. This is what the Android APK uses. We can't use
    // `Authorization: Bearer` because Catalyst's gateway intercepts that
    // and validates it as a Zoho OAuth token before our function runs.
    const headerToken =
      request.headers && (request.headers['x-mm-token'] || request.headers['X-MM-Token']);
    if (headerToken) {
      const token = String(headerToken).trim();
      if (token) {
        try {
          const t = await db.mobileTokens.getByToken(token);
          if (t) {
            request._catalystUserId = String(t.user_id);
            db.mobileTokens.touch(t.id).catch(() => {});
          }
        } catch (_e) {
          /* MobileTokens table may not exist yet — fall through to cookie auth */
        }
      }
    }
    if (!request._catalystUserId) {
      try {
        const user = await userApp.userManagement().getCurrentUser();
        if (user && (user.user_id || user.id)) {
          request._catalystUserId = String(user.user_id || user.id);
        }
      } catch (_e) {
        // not signed in — leave _catalystUserId undefined
      }
    }
    expressApp(request, response);
  };
}

module.exports = (req, res) => {
  if (process.env.MONEY_MANAGER_DEV === '1') {
    return buildDevApp()(req, res);
  }
  // Each invocation initializes the SDK with the current request so that
  // session / auth context is available.
  try {
    return Promise.resolve(buildCatalystApp(req)(req, res)).catch((err) => {
      if (!res.headersSent) {
        res.status(500).json({ error: 'init_failed', message: err.message });
      }
    });
  } catch (err) {
    res.status(500).json({ error: 'init_failed', message: err.message });
  }
};
