'use strict';

/** Shared helpers for HTTP integration tests. */
const { createApp } = require('../../lib/app');
const { createMemoryDb } = require('../../lib/db-memory');

function buildApp() {
  const db = createMemoryDb();
  const app = createApp({
    db,
    getUserId: (req) => req.headers['x-user-id'] || null,
  });
  return { app, db };
}

module.exports = { buildApp };
