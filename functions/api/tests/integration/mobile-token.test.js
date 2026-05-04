'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { buildApp } = require('./_setup');

test('mint mobile token requires auth', async () => {
  const { app } = buildApp();
  const res = await request(app).post('/api/auth/mobile-token').send({});
  assert.equal(res.status, 401);
});

test('mint mobile token returns a usable bearer token', async () => {
  const { app } = buildApp();
  const mint = await request(app)
    .post('/api/auth/mobile-token')
    .set('x-user-id', 'u1')
    .send({ label: 'Pixel 7' });
  assert.equal(mint.status, 201);
  assert.ok(mint.body.token);
  assert.equal(mint.body.label, 'Pixel 7');

  // Use the token (no x-user-id) to call /api/me.
  const me = await request(app)
    .get('/api/me')
    .set('X-MM-Token', mint.body.token);
  assert.equal(me.status, 200);
  assert.deepEqual(me.body, { authenticated: true, user_id: 'u1' });

  // And to call a protected route.
  const cards = await request(app)
    .get('/api/cards')
    .set('X-MM-Token', mint.body.token);
  assert.equal(cards.status, 200);
  assert.deepEqual(cards.body, { cards: [] });
});

test('list and revoke mobile tokens', async () => {
  const { app } = buildApp();
  const mint = await request(app)
    .post('/api/auth/mobile-token')
    .set('x-user-id', 'u1')
    .send({ label: 'A' });
  assert.equal(mint.status, 201);

  const list = await request(app)
    .get('/api/auth/mobile-tokens')
    .set('x-user-id', 'u1');
  assert.equal(list.status, 200);
  assert.equal(list.body.tokens.length, 1);
  // The list endpoint must NOT return the secret token value.
  assert.equal(list.body.tokens[0].token, undefined);

  const del = await request(app)
    .delete(`/api/auth/mobile-tokens/${list.body.tokens[0].id}`)
    .set('x-user-id', 'u1');
  assert.equal(del.status, 204);

  // Revoked token can no longer auth.
  const me = await request(app)
    .get('/api/me')
    .set('X-MM-Token', mint.body.token);
  assert.deepEqual(me.body, { authenticated: false, user_id: null });
});

test('one user cannot use another user\'s token', async () => {
  const { app } = buildApp();
  const mint = await request(app)
    .post('/api/auth/mobile-token')
    .set('x-user-id', 'u1')
    .send({});
  // u2 tries to use u1's token. Token resolves to u1, not u2 — that's fine,
  // it just means whoever holds the token is u1.
  const me = await request(app)
    .get('/api/me')
    .set('X-MM-Token', mint.body.token);
  assert.equal(me.body.user_id, 'u1');

  // u2 trying to revoke u1's token by id fails.
  const list = await request(app)
    .get('/api/auth/mobile-tokens')
    .set('x-user-id', 'u1');
  const tokenId = list.body.tokens[0].id;
  const del = await request(app)
    .delete(`/api/auth/mobile-tokens/${tokenId}`)
    .set('x-user-id', 'u2');
  assert.equal(del.status, 404);
});

test('garbage bearer token is rejected', async () => {
  const { app } = buildApp();
  const me = await request(app)
    .get('/api/me')
    .set('X-MM-Token', 'not-a-real-token');
  assert.deepEqual(me.body, { authenticated: false, user_id: null });
});
