'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { buildApp } = require('./_setup');

test('CRUD a card and verify enriched read fields', async () => {
  const { app } = buildApp();
  const u = (r) => r.set('x-user-id', 'u1');

  const create = await u(
    request(app).post('/api/cards').send({
      name: 'HDFC Millennia',
      bank: 'HDFC',
      last4: '1234',
      credit_limit_amount: 1000000, // ₹10,000.00
      statement_day: 5,
      due_day: 25,
    }),
  );
  assert.equal(create.status, 201);
  assert.ok(create.body.card.id);

  const list = await u(request(app).get('/api/cards'));
  assert.equal(list.status, 200);
  assert.equal(list.body.cards.length, 1);
  const card = list.body.cards[0];
  assert.equal(card.name, 'HDFC Millennia');
  assert.equal(card.pending_amount, 0);
  assert.equal(card.available_limit, 1000000);
  assert.match(card.next_statement_date, /^\d{4}-\d{2}-05$/);
  assert.match(card.next_due_date, /^\d{4}-\d{2}-25$/);
  assert.ok(typeof card.days_to_next_statement === 'number');
  assert.ok(card.days_to_next_statement >= 0);

  const patch = await u(
    request(app)
      .patch(`/api/cards/${card.id}`)
      .send({ notes: 'primary card' }),
  );
  assert.equal(patch.status, 200);
  assert.equal(patch.body.card.notes, 'primary card');

  const del = await u(request(app).delete(`/api/cards/${card.id}`));
  assert.equal(del.status, 204);

  const empty = await u(request(app).get('/api/cards'));
  assert.equal(empty.body.cards.length, 0);
});

test('Validation rejects bad input', async () => {
  const { app } = buildApp();
  const u = (r) => r.set('x-user-id', 'u1');

  const r1 = await u(request(app).post('/api/cards').send({}));
  assert.equal(r1.status, 400);
  assert.match(JSON.stringify(r1.body.details), /name is required/);

  const r2 = await u(
    request(app)
      .post('/api/cards')
      .send({ name: 'X', last4: '12' }),
  );
  assert.equal(r2.status, 400);

  const r3 = await u(
    request(app)
      .post('/api/cards')
      .send({ name: 'X', statement_day: 32 }),
  );
  assert.equal(r3.status, 400);

  const r4 = await u(
    request(app)
      .post('/api/cards')
      .send({ name: 'X', credit_limit_amount: -1 }),
  );
  assert.equal(r4.status, 400);
});

test('User cannot read or modify another user\'s card', async () => {
  const { app } = buildApp();
  const created = await request(app)
    .post('/api/cards')
    .set('x-user-id', 'alice')
    .send({ name: 'A' });
  const id = created.body.card.id;

  const peek = await request(app)
    .get('/api/cards')
    .set('x-user-id', 'bob');
  assert.equal(peek.body.cards.length, 0);

  const hack = await request(app)
    .patch(`/api/cards/${id}`)
    .set('x-user-id', 'bob')
    .send({ name: 'pwned' });
  assert.equal(hack.status, 404);

  const del = await request(app)
    .delete(`/api/cards/${id}`)
    .set('x-user-id', 'bob');
  assert.equal(del.status, 404);
});

test('Deleting card cascades purchases and payments', async () => {
  const { app } = buildApp();
  const u = (r) => r.set('x-user-id', 'u1');

  const c = (await u(request(app).post('/api/cards').send({ name: 'X' }))).body.card;
  await u(
    request(app)
      .post('/api/purchases')
      .send({ card_id: c.id, amount: 1000, purchased_on: '2026-04-01' }),
  );
  await u(
    request(app)
      .post('/api/payments')
      .send({ card_id: c.id, amount: 500, paid_on: '2026-04-02' }),
  );

  await u(request(app).delete(`/api/cards/${c.id}`));

  const purchases = await u(request(app).get('/api/purchases'));
  const payments = await u(request(app).get('/api/payments'));
  assert.equal(purchases.body.purchases.length, 0);
  assert.equal(payments.body.payments.length, 0);
});

test('Card vault: stores plaintext card details and returns them in list', async () => {
  const { app } = buildApp();
  const u = (r) => r.set('x-user-id', 'vu');

  const created = await u(
    request(app).post('/api/cards').send({
      name: 'Vault Card',
      bank: 'TestBank',
      card_type: 'credit',
      network: 'visa',
      card_number: '4111111111111234',
      expiry: '08/2030',
      cvv: '123',
    }),
  );
  assert.equal(created.status, 201);
  const card = created.body.card;
  assert.equal(card.last4, '1234');
  assert.equal(card.card_number, '4111111111111234');
  assert.equal(card.expiry, '08/2030');
  assert.equal(card.cvv, '123');

  const list = await u(request(app).get('/api/cards'));
  assert.equal(list.body.cards.length, 1);
  assert.equal(list.body.cards[0].card_number, '4111111111111234');

  // Other users still can't see this card.
  const peek = await request(app).get('/api/cards').set('x-user-id', 'someone-else');
  assert.equal(peek.body.cards.length, 0);
});

test('Card vault: rejects malformed expiry / CVV / PAN', async () => {
  const { app } = buildApp();
  const u = (r) => r.set('x-user-id', 'vu2');

  const bad1 = await u(
    request(app).post('/api/cards').send({ name: 'X', expiry: '13/2030' }),
  );
  assert.equal(bad1.status, 400);

  const bad2 = await u(
    request(app).post('/api/cards').send({ name: 'X', cvv: '12' }),
  );
  assert.equal(bad2.status, 400);

  const bad3 = await u(
    request(app).post('/api/cards').send({ name: 'X', card_number: '123' }),
  );
  assert.equal(bad3.status, 400);
});
