'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { buildApp } = require('./_setup');

async function makeCard(app, userId, body = {}) {
  const r = await request(app)
    .post('/api/cards')
    .set('x-user-id', userId)
    .send({ name: 'C', ...body });
  return r.body.card;
}

test('Adding purchases & payments updates pending_amount on /api/cards', async () => {
  const { app } = buildApp();
  const c = await makeCard(app, 'u1', { credit_limit_amount: 100000 });

  await request(app)
    .post('/api/purchases')
    .set('x-user-id', 'u1')
    .send({ card_id: c.id, amount: 30000, purchased_on: '2026-04-10' });
  await request(app)
    .post('/api/purchases')
    .set('x-user-id', 'u1')
    .send({ card_id: c.id, amount: 10000, purchased_on: '2026-04-12' });
  await request(app)
    .post('/api/payments')
    .set('x-user-id', 'u1')
    .send({ card_id: c.id, amount: 15000, paid_on: '2026-04-20' });

  const list = await request(app).get('/api/cards').set('x-user-id', 'u1');
  const card = list.body.cards[0];
  assert.equal(card.total_purchases, 40000);
  assert.equal(card.total_payments, 15000);
  assert.equal(card.pending_amount, 25000);
  assert.equal(card.available_limit, 75000);
  assert.equal(card.last_payment_date, '2026-04-20');
  assert.equal(card.last_payment_amount, 15000);
});

test('Invalid amount and date are rejected', async () => {
  const { app } = buildApp();
  const c = await makeCard(app, 'u1');

  const r1 = await request(app)
    .post('/api/purchases')
    .set('x-user-id', 'u1')
    .send({ card_id: c.id, amount: -1, purchased_on: '2026-04-10' });
  assert.equal(r1.status, 400);

  const r2 = await request(app)
    .post('/api/purchases')
    .set('x-user-id', 'u1')
    .send({ card_id: c.id, amount: 0, purchased_on: '2026-04-10' });
  assert.equal(r2.status, 400);

  const r3 = await request(app)
    .post('/api/purchases')
    .set('x-user-id', 'u1')
    .send({ card_id: c.id, amount: 100, purchased_on: '2026-13-40' });
  assert.equal(r3.status, 400);

  const r4 = await request(app)
    .post('/api/payments')
    .set('x-user-id', 'u1')
    .send({ card_id: 'nope', amount: 100, paid_on: '2026-04-10' });
  assert.equal(r4.status, 400);
});

test('User A cannot add ledger rows on user B\'s card', async () => {
  const { app } = buildApp();
  const aCard = await makeCard(app, 'alice');

  const r = await request(app)
    .post('/api/payments')
    .set('x-user-id', 'bob')
    .send({ card_id: aCard.id, amount: 100, paid_on: '2026-04-10' });
  assert.equal(r.status, 400);
});

test('Ledger filters work and are user-isolated', async () => {
  const { app } = buildApp();
  const aliceCard = await makeCard(app, 'alice');
  const bobCard = await makeCard(app, 'bob');

  await request(app)
    .post('/api/payments')
    .set('x-user-id', 'alice')
    .send({ card_id: aliceCard.id, amount: 100, paid_on: '2026-04-01' });
  await request(app)
    .post('/api/payments')
    .set('x-user-id', 'alice')
    .send({ card_id: aliceCard.id, amount: 200, paid_on: '2026-04-15' });
  await request(app)
    .post('/api/payments')
    .set('x-user-id', 'bob')
    .send({ card_id: bobCard.id, amount: 999, paid_on: '2026-04-10' });

  const aliceAll = await request(app)
    .get('/api/payments')
    .set('x-user-id', 'alice');
  assert.equal(aliceAll.body.payments.length, 2);
  assert.ok(aliceAll.body.payments.every((p) => p.amount !== 999));

  const aliceFiltered = await request(app)
    .get('/api/payments?from=2026-04-10')
    .set('x-user-id', 'alice');
  assert.equal(aliceFiltered.body.payments.length, 1);
  assert.equal(aliceFiltered.body.payments[0].amount, 200);
});
