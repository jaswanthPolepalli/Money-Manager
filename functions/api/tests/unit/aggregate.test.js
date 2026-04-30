'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { computeCardAggregates } = require('../../lib/aggregate');

test('empty inputs', () => {
  const m = computeCardAggregates([], [], []);
  assert.equal(m.size, 0);
});

test('single card no activity', () => {
  const m = computeCardAggregates(
    [{ id: '1', credit_limit_amount: 100000 }],
    [],
    [],
  );
  assert.deepEqual(m.get('1'), {
    pending_amount: 0,
    last_payment_date: null,
    last_payment_amount: null,
    available_limit: 100000,
    total_purchases: 0,
    total_payments: 0,
  });
});

test('purchases and payments roll up correctly', () => {
  const m = computeCardAggregates(
    [{ id: '1', credit_limit_amount: 100000 }],
    [
      { card_id: '1', amount: 30000 },
      { card_id: '1', amount: 20000 },
    ],
    [
      { card_id: '1', amount: 10000, paid_on: '2026-04-10' },
      { card_id: '1', amount: 5000, paid_on: '2026-04-20' },
    ],
  );
  const a = m.get('1');
  assert.equal(a.total_purchases, 50000);
  assert.equal(a.total_payments, 15000);
  assert.equal(a.pending_amount, 35000);
  assert.equal(a.available_limit, 65000);
  assert.equal(a.last_payment_date, '2026-04-20');
  assert.equal(a.last_payment_amount, 5000);
});

test('available_limit is null when card has no credit_limit_amount', () => {
  const m = computeCardAggregates(
    [{ id: '1' }],
    [{ card_id: '1', amount: 1000 }],
    [],
  );
  assert.equal(m.get('1').available_limit, null);
});

test('available_limit floors at 0 when over-spent', () => {
  const m = computeCardAggregates(
    [{ id: '1', credit_limit_amount: 1000 }],
    [{ card_id: '1', amount: 5000 }],
    [],
  );
  assert.equal(m.get('1').available_limit, 0);
  assert.equal(m.get('1').pending_amount, 5000);
});

test('cross-card stats stay isolated', () => {
  const m = computeCardAggregates(
    [
      { id: '1', credit_limit_amount: 10000 },
      { id: '2', credit_limit_amount: 20000 },
    ],
    [
      { card_id: '1', amount: 100 },
      { card_id: '2', amount: 200 },
    ],
    [{ card_id: '2', amount: 50, paid_on: '2026-04-01' }],
  );
  assert.equal(m.get('1').pending_amount, 100);
  assert.equal(m.get('1').last_payment_date, null);
  assert.equal(m.get('2').pending_amount, 150);
  assert.equal(m.get('2').last_payment_date, '2026-04-01');
});

test('on tied paid_on, larger amount wins', () => {
  const m = computeCardAggregates(
    [{ id: '1' }],
    [],
    [
      { card_id: '1', amount: 100, paid_on: '2026-04-10' },
      { card_id: '1', amount: 500, paid_on: '2026-04-10' },
      { card_id: '1', amount: 200, paid_on: '2026-04-10' },
    ],
  );
  assert.equal(m.get('1').last_payment_amount, 500);
});

test('purchases for unknown card_id are ignored', () => {
  const m = computeCardAggregates(
    [{ id: '1' }],
    [{ card_id: '99', amount: 100 }],
    [],
  );
  assert.equal(m.get('1').pending_amount, 0);
});
