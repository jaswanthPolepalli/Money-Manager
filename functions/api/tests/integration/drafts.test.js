'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { buildApp } = require('./_setup');

async function makeCard(app, userId, body = {}) {
  const r = await request(app)
    .post('/api/cards')
    .set('x-user-id', userId)
    .send({ name: 'HDFC', last4: '1234', ...body });
  return r.body.card;
}

test('POST /api/drafts bulk-creates drafts and dedupes by hash', async () => {
  const { app } = buildApp();
  const r = await request(app)
    .post('/api/drafts')
    .set('x-user-id', 'u1')
    .send({
      drafts: [
        {
          source: 'sms',
          raw_text: 'Spent Rs 500 on card 1234 at AMAZON',
          amount: 50000,
          last4: '1234',
          merchant: 'AMAZON',
          occurred_on: '2026-04-15',
          bank_hint: 'hdfc',
          dedup_hash: 'abc123',
        },
        {
          source: 'sms',
          raw_text: 'dup',
          amount: 50000,
          last4: '1234',
          dedup_hash: 'abc123',
        },
        {
          source: 'sms',
          raw_text: 'Rs 200 at SWIGGY',
          amount: 20000,
          last4: '1234',
          merchant: 'SWIGGY',
          dedup_hash: 'xyz789',
        },
      ],
    });
  assert.equal(r.status, 201);
  assert.equal(r.body.created.length, 2);
  assert.equal(r.body.skipped.length, 1);
  assert.equal(r.body.skipped[0].reason, 'duplicate');
});

test('GET /api/drafts lists pending drafts only', async () => {
  const { app } = buildApp();
  await request(app)
    .post('/api/drafts')
    .set('x-user-id', 'u1')
    .send({ drafts: [{ source: 'sms', amount: 12345, last4: '1234' }] });

  const list = await request(app).get('/api/drafts').set('x-user-id', 'u1');
  assert.equal(list.status, 200);
  assert.equal(list.body.drafts.length, 1);
  assert.equal(list.body.drafts[0].status, 'pending');
});

test('PATCH /api/drafts/:id updates editable fields', async () => {
  const { app } = buildApp();
  const created = await request(app)
    .post('/api/drafts')
    .set('x-user-id', 'u1')
    .send({ drafts: [{ source: 'sms', amount: 50000, last4: '1234' }] });
  const id = created.body.created[0].id;

  const patched = await request(app)
    .patch(`/api/drafts/${id}`)
    .set('x-user-id', 'u1')
    .send({ description: 'Coffee', tags: ['food', 'coffee'] });
  assert.equal(patched.status, 200);
  assert.equal(patched.body.draft.description, 'Coffee');
  assert.deepEqual(patched.body.draft.tags, ['food', 'coffee']);
});

test('POST /api/drafts/:id/save converts to Purchase + marks draft saved', async () => {
  const { app } = buildApp();
  const card = await makeCard(app, 'u1', { credit_limit_amount: 100000 });
  const created = await request(app)
    .post('/api/drafts')
    .set('x-user-id', 'u1')
    .send({
      drafts: [
        {
          source: 'sms',
          amount: 25000,
          last4: '1234',
          merchant: 'AMAZON',
          occurred_on: '2026-04-15',
          card_id: card.id,
        },
      ],
    });
  const draftId = created.body.created[0].id;

  const saved = await request(app)
    .post(`/api/drafts/${draftId}/save`)
    .set('x-user-id', 'u1')
    .send({});
  assert.equal(saved.status, 201);
  assert.equal(saved.body.purchase.amount, 25000);
  assert.equal(saved.body.purchase.card_id, card.id);
  assert.equal(saved.body.purchase.purchased_on, '2026-04-15');

  // Draft should no longer appear in pending list.
  const list = await request(app).get('/api/drafts').set('x-user-id', 'u1');
  assert.equal(list.body.drafts.length, 0);

  // Purchase shows up on the card.
  const cards = await request(app).get('/api/cards').set('x-user-id', 'u1');
  const card1 = cards.body.cards.find((c) => c.id === card.id);
  assert.equal(card1.total_purchases, 25000);
});

test('POST /api/drafts/:id/save rejects when card_id missing', async () => {
  const { app } = buildApp();
  const created = await request(app)
    .post('/api/drafts')
    .set('x-user-id', 'u1')
    .send({ drafts: [{ source: 'sms', amount: 25000, last4: '9999' }] });
  const id = created.body.created[0].id;

  const r = await request(app)
    .post(`/api/drafts/${id}/save`)
    .set('x-user-id', 'u1')
    .send({});
  assert.equal(r.status, 400);
});

test('DELETE /api/drafts/:id soft-deletes and dismisses', async () => {
  const { app } = buildApp();
  const created = await request(app)
    .post('/api/drafts')
    .set('x-user-id', 'u1')
    .send({ drafts: [{ source: 'sms', amount: 1000, last4: '1234' }] });
  const id = created.body.created[0].id;
  const del = await request(app).delete(`/api/drafts/${id}`).set('x-user-id', 'u1');
  assert.equal(del.status, 204);
  const list = await request(app).get('/api/drafts').set('x-user-id', 'u1');
  assert.equal(list.body.drafts.length, 0);
});

test('drafts isolated per user', async () => {
  const { app } = buildApp();
  await request(app)
    .post('/api/drafts')
    .set('x-user-id', 'u1')
    .send({ drafts: [{ source: 'sms', amount: 1000, last4: '1234' }] });
  const list = await request(app).get('/api/drafts').set('x-user-id', 'u2');
  assert.equal(list.body.drafts.length, 0);
});
