'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { buildApp } = require('./_setup');
const { todayIST, formatISO, nextOccurrenceOfDay, daysBetween } =
  require('../../lib/dates');

test('suggest-card requires positive amount', async () => {
  const { app } = buildApp();
  const r1 = await request(app)
    .get('/api/suggest-card')
    .set('x-user-id', 'u1');
  assert.equal(r1.status, 400);

  const r2 = await request(app)
    .get('/api/suggest-card?amount=-1')
    .set('x-user-id', 'u1');
  assert.equal(r2.status, 400);

  const r3 = await request(app)
    .get('/api/suggest-card?amount=0')
    .set('x-user-id', 'u1');
  assert.equal(r3.status, 400);
});

test('suggest-card returns empty list when user has no cards', async () => {
  const { app } = buildApp();
  const r = await request(app)
    .get('/api/suggest-card?amount=100')
    .set('x-user-id', 'u1');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.suggestions, []);
});

test('suggest-card ranks by farthest next statement date', async () => {
  const { app } = buildApp();
  // Pick statement days such that ranking is unambiguous regardless of "today"
  // by using all 28 valid days and looking at relative ordering.
  const today = todayIST();
  const todayISO = formatISO(today);

  // Card A: statement tomorrow (least interest-free days)
  // Card B: 15 days later
  // Card C: 28 days later (most interest-free days)
  function dayOffset(n) {
    // Get a statement_day such that nextOccurrenceOfDay is approximately n days away.
    // Easier: pick statement_day = ((today.d - 1 + n) % 28) + 1, but month-clamp issues.
    // We'll just test by reading back next_statement_date from response and asserting order.
    return ((today.d - 1 + n) % 28) + 1;
  }

  const cards = [
    { name: 'A', statement_day: dayOffset(1), due_day: 25 },
    { name: 'B', statement_day: dayOffset(15), due_day: 25 },
    { name: 'C', statement_day: dayOffset(27), due_day: 25 },
  ];
  for (const c of cards) {
    await request(app)
      .post('/api/cards')
      .set('x-user-id', 'u1')
      .send(c);
  }

  const r = await request(app)
    .get('/api/suggest-card?amount=10000')
    .set('x-user-id', 'u1');
  assert.equal(r.status, 200);
  assert.equal(r.body.suggestions.length, 3);

  // Suggestions must be sorted by interest_free_days descending.
  const days = r.body.suggestions.map((s) => s.interest_free_days);
  for (let i = 1; i < days.length; i++) {
    assert.ok(days[i - 1] >= days[i], `expected descending, got ${days}`);
  }

  // And every entry's interest_free_days = daysBetween(today, next_statement_date).
  for (const s of r.body.suggestions) {
    assert.equal(
      s.interest_free_days,
      daysBetween(todayISO, s.next_statement_date),
    );
  }
});

test('suggest-card flags over_limit but does NOT exclude card', async () => {
  const { app } = buildApp();
  await request(app)
    .post('/api/cards')
    .set('x-user-id', 'u1')
    .send({ name: 'small', credit_limit_amount: 1000, statement_day: 5 });

  const r = await request(app)
    .get('/api/suggest-card?amount=10000')
    .set('x-user-id', 'u1');
  assert.equal(r.status, 200);
  assert.equal(r.body.suggestions.length, 1);
  assert.equal(r.body.suggestions[0].over_limit, true);
});

test('suggest-card subtracts pending from available limit', async () => {
  const { app } = buildApp();
  const c = (
    await request(app)
      .post('/api/cards')
      .set('x-user-id', 'u1')
      .send({ name: 'c', credit_limit_amount: 10000, statement_day: 5 })
  ).body.card;

  await request(app)
    .post('/api/purchases')
    .set('x-user-id', 'u1')
    .send({ card_id: c.id, amount: 7000, purchased_on: '2026-04-01' });

  const r = await request(app)
    .get('/api/suggest-card?amount=4000')
    .set('x-user-id', 'u1');
  assert.equal(r.body.suggestions[0].available_limit, 3000);
  assert.equal(r.body.suggestions[0].over_limit, true);

  const r2 = await request(app)
    .get('/api/suggest-card?amount=2000')
    .set('x-user-id', 'u1');
  assert.equal(r2.body.suggestions[0].over_limit, false);
});

test('suggest-card is user-isolated', async () => {
  const { app } = buildApp();
  await request(app)
    .post('/api/cards')
    .set('x-user-id', 'alice')
    .send({ name: 'alice card', statement_day: 5 });

  const r = await request(app)
    .get('/api/suggest-card?amount=100')
    .set('x-user-id', 'bob');
  assert.deepEqual(r.body.suggestions, []);
});
