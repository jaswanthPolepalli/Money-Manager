/**
 * Format integer paise as Indian Rupees with the en-IN locale.
 * @param {number|null|undefined} paise
 * @returns {string}
 */
export function formatINR(paise) {
  if (typeof paise !== 'number' || !Number.isFinite(paise)) return '₹0.00';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(paise / 100);
}

/**
 * Convert a rupee string ("1234.56", "₹12,345.50") to integer paise.
 * Returns NaN on invalid input.
 * @param {string} value
 * @returns {number}
 */
export function rupeesToPaise(value) {
  if (typeof value === 'number') {
    return Math.round(value * 100);
  }
  if (typeof value !== 'string') return NaN;
  const cleaned = value.replace(/[₹,\s]/g, '');
  if (!cleaned) return NaN;
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return NaN;
  return Math.round(parseFloat(cleaned) * 100);
}

/** Today's date in Asia/Kolkata as ISO yyyy-mm-dd. */
export function todayISO() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/** Pretty date: "Apr 30, 2026". */
export function formatDate(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * Display label for a card combining bank, name, and last4.
 * Examples: "HDFC Swiggy 5444", "Swiggy 5444", "Swiggy".
 */
export function cardLabel(card) {
  if (!card) return '';
  const parts = [];
  if (card.bank) parts.push(card.bank);
  if (card.name) parts.push(card.name);
  if (card.last4) parts.push(card.last4);
  return parts.join(' ');
}
