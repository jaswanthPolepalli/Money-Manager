'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  todayIST,
  daysInMonth,
  formatISO,
  nextOccurrenceOfDay,
  daysBetween,
  isValidISODate,
} = require('../../lib/dates');

test('daysInMonth knows leap years', () => {
  assert.equal(daysInMonth(2024, 2), 29);
  assert.equal(daysInMonth(2025, 2), 28);
  assert.equal(daysInMonth(2026, 2), 28);
  assert.equal(daysInMonth(2026, 4), 30);
  assert.equal(daysInMonth(2026, 12), 31);
});

test('formatISO pads month and day', () => {
  assert.equal(formatISO({ y: 2026, m: 1, d: 5 }), '2026-01-05');
  assert.equal(formatISO({ y: 2026, m: 12, d: 31 }), '2026-12-31');
});

test('todayIST returns three integers', () => {
  const t = todayIST();
  assert.equal(typeof t.y, 'number');
  assert.equal(typeof t.m, 'number');
  assert.equal(typeof t.d, 'number');
  assert.ok(t.y >= 2026);
  assert.ok(t.m >= 1 && t.m <= 12);
  assert.ok(t.d >= 1 && t.d <= 31);
});

test('todayIST is timezone-aware: 23:00 UTC on 30 Apr is 1 May in Kolkata', () => {
  const utc = new Date('2026-04-30T23:00:00Z');
  const t = todayIST(utc);
  assert.deepEqual(t, { y: 2026, m: 5, d: 1 });
});

test('nextOccurrenceOfDay this month if day not yet passed', () => {
  const today = { y: 2026, m: 5, d: 10 };
  assert.equal(nextOccurrenceOfDay(15, today), '2026-05-15');
  assert.equal(nextOccurrenceOfDay(10, today), '2026-05-10'); // same day
});

test('nextOccurrenceOfDay rolls to next month if day passed', () => {
  const today = { y: 2026, m: 5, d: 20 };
  assert.equal(nextOccurrenceOfDay(15, today), '2026-06-15');
});

test('nextOccurrenceOfDay clamps to last day of short month (Feb)', () => {
  // Statement day 31 in Feb 2026 (28 days) should clamp to Feb 28.
  const today = { y: 2026, m: 2, d: 1 };
  assert.equal(nextOccurrenceOfDay(31, today), '2026-02-28');
});

test('nextOccurrenceOfDay clamps in leap year Feb', () => {
  const today = { y: 2024, m: 2, d: 1 };
  assert.equal(nextOccurrenceOfDay(31, today), '2024-02-29');
});

test('nextOccurrenceOfDay rolls year', () => {
  const today = { y: 2026, m: 12, d: 25 };
  assert.equal(nextOccurrenceOfDay(10, today), '2027-01-10');
});

test('nextOccurrenceOfDay rejects invalid days', () => {
  assert.throws(() => nextOccurrenceOfDay(0));
  assert.throws(() => nextOccurrenceOfDay(32));
  assert.throws(() => nextOccurrenceOfDay(1.5));
});

test('daysBetween counts UTC days', () => {
  assert.equal(daysBetween('2026-05-01', '2026-05-10'), 9);
  assert.equal(daysBetween('2026-05-10', '2026-05-01'), -9);
  assert.equal(daysBetween('2026-02-28', '2026-03-01'), 1);
  assert.equal(daysBetween('2024-02-28', '2024-03-01'), 2); // leap
});

test('isValidISODate', () => {
  assert.equal(isValidISODate('2026-04-30'), true);
  assert.equal(isValidISODate('2026-02-29'), false);
  assert.equal(isValidISODate('2024-02-29'), true);
  assert.equal(isValidISODate('2026-13-01'), false);
  assert.equal(isValidISODate('2026-04-31'), false);
  assert.equal(isValidISODate('not-a-date'), false);
  assert.equal(isValidISODate(''), false);
  assert.equal(isValidISODate(null), false);
  assert.equal(isValidISODate('26-04-30'), false);
});
