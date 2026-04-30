import { describe, it, expect } from 'vitest';
import { formatINR, rupeesToPaise, formatDate } from '../src/format.js';

describe('formatINR', () => {
  it('formats whole rupees', () => {
    // en-IN may use NBSP after ₹, so we just assert it contains the digits.
    const out = formatINR(100000); // ₹1,000.00
    expect(out).toMatch(/1,000\.00/);
    expect(out).toMatch(/₹/);
  });
  it('handles zero', () => {
    expect(formatINR(0)).toMatch(/0\.00/);
  });
  it('handles invalid', () => {
    expect(formatINR(null)).toMatch(/0\.00/);
    expect(formatINR(undefined)).toMatch(/0\.00/);
    expect(formatINR('abc')).toMatch(/0\.00/);
  });
  it('formats large amounts (Indian grouping)', () => {
    const out = formatINR(1234567890); // ₹1,23,45,678.90
    expect(out).toMatch(/1,23,45,678\.90/);
  });
});

describe('rupeesToPaise', () => {
  it('parses plain number string', () => {
    expect(rupeesToPaise('100')).toBe(10000);
    expect(rupeesToPaise('100.5')).toBe(10050);
    expect(rupeesToPaise('100.55')).toBe(10055);
  });
  it('strips ₹ and commas', () => {
    expect(rupeesToPaise('₹1,234.56')).toBe(123456);
  });
  it('rejects garbage', () => {
    expect(rupeesToPaise('abc')).toBeNaN();
    expect(rupeesToPaise('')).toBeNaN();
    expect(rupeesToPaise('1.234')).toBeNaN(); // 3 decimals
    expect(rupeesToPaise('-1')).toBeNaN();
  });
  it('accepts numbers', () => {
    expect(rupeesToPaise(123.45)).toBe(12345);
  });
});

describe('formatDate', () => {
  it('formats iso date in en-IN', () => {
    const out = formatDate('2026-04-30');
    expect(out).toMatch(/30/);
    expect(out).toMatch(/Apr/);
    expect(out).toMatch(/2026/);
  });
  it('handles null/undefined', () => {
    expect(formatDate(null)).toBe('—');
    expect(formatDate(undefined)).toBe('—');
  });
});
