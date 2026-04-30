'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createMemoryDb } = require('../../lib/db-memory');

test('per-user isolation across all collections', async () => {
  const db = createMemoryDb();
  const a = db.cards.create('user-a', { name: 'A card', statement_day: 5, due_day: 25 });
  const b = db.cards.create('user-b', { name: 'B card' });

  assert.equal(db.cards.list('user-a').length, 1);
  assert.equal(db.cards.list('user-b').length, 1);

  // user-b cannot see user-a's card
  assert.equal(db.cards.get('user-b', a.id), null);
  assert.equal(db.cards.update('user-b', a.id, { name: 'hacked' }), null);
  assert.equal(db.cards.remove('user-b', a.id), false);

  // verify untouched
  assert.equal(db.cards.get('user-a', a.id).name, 'A card');
});

test('cascade delete removes purchases & payments', () => {
  const db = createMemoryDb();
  const c = db.cards.create('u', { name: 'C' });
  db.purchases.create('u', { card_id: c.id, amount: 100, purchased_on: '2026-04-01' });
  db.payments.create('u', { card_id: c.id, amount: 50, paid_on: '2026-04-02' });

  assert.equal(db.purchases.list('u').length, 1);
  assert.equal(db.payments.list('u').length, 1);

  db.cards.remove('u', c.id);
  assert.equal(db.purchases.list('u').length, 0);
  assert.equal(db.payments.list('u').length, 0);
});

test('ledger filters by from/to/card_id', () => {
  const db = createMemoryDb();
  const c1 = db.cards.create('u', { name: 'c1' });
  const c2 = db.cards.create('u', { name: 'c2' });

  db.payments.create('u', { card_id: c1.id, amount: 100, paid_on: '2026-04-01' });
  db.payments.create('u', { card_id: c1.id, amount: 200, paid_on: '2026-04-15' });
  db.payments.create('u', { card_id: c2.id, amount: 300, paid_on: '2026-04-20' });

  assert.equal(db.payments.list('u').length, 3);
  assert.equal(db.payments.list('u', { card_id: c1.id }).length, 2);
  assert.equal(db.payments.list('u', { from: '2026-04-10' }).length, 2);
  assert.equal(db.payments.list('u', { to: '2026-04-10' }).length, 1);
  assert.equal(
    db.payments.list('u', { from: '2026-04-10', to: '2026-04-19', card_id: c1.id })
      .length,
    1,
  );
});

test('lists are sorted desc by date', () => {
  const db = createMemoryDb();
  const c = db.cards.create('u', { name: 'c' });
  db.payments.create('u', { card_id: c.id, amount: 1, paid_on: '2026-04-01' });
  db.payments.create('u', { card_id: c.id, amount: 1, paid_on: '2026-04-15' });
  db.payments.create('u', { card_id: c.id, amount: 1, paid_on: '2026-04-10' });
  const dates = db.payments.list('u').map((p) => p.paid_on);
  assert.deepEqual(dates, ['2026-04-15', '2026-04-10', '2026-04-01']);
});
