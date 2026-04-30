'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  isValidPaise,
  parsePaise,
  formatRupees,
} = require('../../lib/money');

test('isValidPaise accepts non-negative integers', () => {
  assert.equal(isValidPaise(0), true);
  assert.equal(isValidPaise(1), true);
  assert.equal(isValidPaise(123456789), true);
});

test('isValidPaise rejects floats, negatives, NaN, strings', () => {
  assert.equal(isValidPaise(1.5), false);
  assert.equal(isValidPaise(-1), false);
  assert.equal(isValidPaise(NaN), false);
  assert.equal(isValidPaise(Infinity), false);
  assert.equal(isValidPaise('100'), false);
  assert.equal(isValidPaise(null), false);
  assert.equal(isValidPaise(undefined), false);
});

test('parsePaise from number', () => {
  assert.equal(parsePaise(100), 100);
  assert.equal(parsePaise(0), 0);
  assert.equal(parsePaise(1.5), null);
  assert.equal(parsePaise(-1), null);
});

test('parsePaise from numeric string', () => {
  assert.equal(parsePaise('100'), 100);
  assert.equal(parsePaise('0'), 0);
  assert.equal(parsePaise('100.5'), null); // strict integer-only string
  assert.equal(parsePaise('abc'), null);
  assert.equal(parsePaise(''), null);
});

test('formatRupees groups Indian style with 2 decimals', () => {
  assert.equal(formatRupees(0), '₹0.00');
  assert.equal(formatRupees(1), '₹0.01');
  assert.equal(formatRupees(99), '₹0.99');
  assert.equal(formatRupees(100), '₹1.00');
  assert.equal(formatRupees(123450), '₹1,234.50');
  assert.equal(formatRupees(12345678), '₹1,23,456.78');
  assert.equal(formatRupees(1234567890), '₹1,23,45,678.90');
});

test('formatRupees handles invalid input gracefully', () => {
  assert.equal(formatRupees(-1), '₹0.00');
  assert.equal(formatRupees(1.5), '₹0.00');
});
