'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { buildApp } = require('./_setup');

test('GET /api/me unauthenticated', async () => {
  const { app } = buildApp();
  const res = await request(app).get('/api/me');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { authenticated: false, user_id: null });
});

test('GET /api/me with x-user-id header', async () => {
  const { app } = buildApp();
  const res = await request(app).get('/api/me').set('x-user-id', 'u1');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { authenticated: true, user_id: 'u1' });
});

test('Mutations require auth', async () => {
  const { app } = buildApp();
  const r1 = await request(app).post('/api/cards').send({ name: 'X' });
  assert.equal(r1.status, 401);
  const r2 = await request(app).get('/api/cards');
  assert.equal(r2.status, 401);
});
