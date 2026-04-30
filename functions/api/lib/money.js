'use strict';

/**
 * Money helpers. All amounts are stored as integer paise (₹ × 100) to avoid
 * floating-point drift. The HTTP API accepts and returns paise as integers;
 * the UI is responsible for rupee formatting.
 */

const MAX_SAFE_PAISE = Number.MAX_SAFE_INTEGER; // ~9 * 10^15 paise = ₹90 trillion

/**
 * Validate that a value is a finite, non-negative integer paise amount.
 * @param {unknown} value
 * @returns {boolean}
 */
function isValidPaise(value) {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= MAX_SAFE_PAISE
  );
}

/**
 * Parse a value (number or numeric string) into integer paise.
 * Returns null if the value is invalid.
 * @param {unknown} value
 * @returns {number | null}
 */
function parsePaise(value) {
  if (typeof value === 'number') {
    return isValidPaise(value) ? value : null;
  }
  if (typeof value === 'string' && /^\d+$/.test(value)) {
    const n = Number(value);
    return isValidPaise(n) ? n : null;
  }
  return null;
}

/**
 * Format paise to "₹X,XX,XXX.XX" (Indian numbering). Used by tests and any
 * server-side reports; the UI uses Intl.NumberFormat directly.
 * @param {number} paise
 * @returns {string}
 */
function formatRupees(paise) {
  if (!isValidPaise(paise)) return '₹0.00';
  const rupees = Math.floor(paise / 100);
  const decimals = String(paise % 100).padStart(2, '0');
  // Indian grouping: last 3 digits, then groups of 2.
  const s = String(rupees);
  if (s.length <= 3) return `₹${s}.${decimals}`;
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3);
  const grouped = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `₹${grouped},${last3}.${decimals}`;
}

module.exports = { isValidPaise, parsePaise, formatRupees, MAX_SAFE_PAISE };
