'use strict';

/** Shared helpers for HTTP integration tests. */
const { createApp } = require('../../lib/app');
const { createMemoryDb } = require('../../lib/db-memory');

function buildApp() {
  const db = createMemoryDb();
  const app = createApp({
    db,
    getUserId: (req) => {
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
  return { app, db };
}

module.exports = { buildApp };
