'use strict';

/**
 * Date helpers. All "today" calculations are done in Asia/Kolkata regardless
 * of server timezone. Dates flow through the API as ISO yyyy-mm-dd strings.
 */

const TZ = 'Asia/Kolkata';

/**
 * Today's date in Asia/Kolkata as { y, m, d } (m is 1-based).
 * @param {Date} [now]
 * @returns {{ y: number, m: number, d: number }}
 */
function todayIST(now = new Date()) {
  // en-CA gives yyyy-mm-dd which is easy to parse.
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const [y, m, d] = parts.split('-').map(Number);
  return { y, m, d };
}

/**
 * Number of days in a given month (1-based month).
 */
function daysInMonth(year, month) {
  return new Date(year, month, 0).getDate();
}

/**
 * Format { y, m, d } as ISO yyyy-mm-dd.
 */
function formatISO({ y, m, d }) {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * Compute the next occurrence of `targetDay` in a month, on or after today.
 * If targetDay > days in current month, it clamps to the last day of that
 * month (so e.g. statement_day=31 in February becomes Feb 28/29). If
 * targetDay has already passed this month, returns next month's date.
 *
 * @param {number} targetDay 1-31
 * @param {{y:number,m:number,d:number}} [today]
 * @returns {string} yyyy-mm-dd
 */
function nextOccurrenceOfDay(targetDay, today = todayIST()) {
  if (!Number.isInteger(targetDay) || targetDay < 1 || targetDay > 31) {
    throw new RangeError(`targetDay must be 1-31, got ${targetDay}`);
  }
  let { y, m, d } = today;
  // Try this month first.
  let dim = daysInMonth(y, m);
  let candidate = Math.min(targetDay, dim);
  if (candidate >= d) {
    return formatISO({ y, m, d: candidate });
  }
  // Otherwise next month.
  m += 1;
  if (m > 12) {
    m = 1;
    y += 1;
  }
  dim = daysInMonth(y, m);
  candidate = Math.min(targetDay, dim);
  return formatISO({ y, m, d: candidate });
}

/**
 * Days between two ISO dates (b - a). Both must be yyyy-mm-dd.
 */
function daysBetween(aISO, bISO) {
  const [ay, am, ad] = aISO.split('-').map(Number);
  const [by, bm, bd] = bISO.split('-').map(Number);
  const a = Date.UTC(ay, am - 1, ad);
  const b = Date.UTC(by, bm - 1, bd);
  return Math.round((b - a) / 86400000);
}

/**
 * Validate yyyy-mm-dd format and that it's a real calendar date.
 */
function isValidISODate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [y, m, d] = value.split('-').map(Number);
  if (m < 1 || m > 12) return false;
  if (d < 1 || d > daysInMonth(y, m)) return false;
  return true;
}

module.exports = {
  TZ,
  todayIST,
  daysInMonth,
  formatISO,
  nextOccurrenceOfDay,
  daysBetween,
  isValidISODate,
};
