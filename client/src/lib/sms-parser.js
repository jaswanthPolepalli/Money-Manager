/**
 * Bank SMS parser. Pure function so it can run in the browser, the
 * Capacitor webview, and Node tests with no platform deps.
 *
 * Returns a draft object suitable for POST /api/drafts, or null if the
 * text does not look like a debit/spend transaction we can recognize.
 *
 *   parseBankSms(text, { receivedAt }) ->
 *     { source, raw_text, amount, last4, merchant, occurred_on,
 *       bank_hint, dedup_hash }
 */

// FNV-1a 64-bit hex. Not cryptographic but plenty for dedup keys whose
// inputs are bounded text we control. Returns 16 hex chars.
function fnv1aHex(input) {
  // eslint-disable-next-line no-bitwise
  let h1 = 0x811c9dc5 >>> 0;
  let h2 = 0xcbf29ce4 >>> 0;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 = (h1 ^ c) >>> 0;
    h2 = (h2 ^ c) >>> 0;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 = Math.imul(h2, 0x01000193) >>> 0;
  }
  return (
    h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')
  );
}

// Sender allowlist — keep loose. Banks use prefixes like VK-/AD-/AX- etc.
const BANK_SENDERS = [
  ['hdfc', /HDFC|HDFCBK/i],
  ['icici', /ICICI(B)?|ICICIB/i],
  ['sbi', /SBI(IN|INB|CRD|UPI|PSG|CARD|CD)?|SBMSMS/i],
  ['axis', /AXIS|AXISBK|AXISBANK/i],
  ['amex', /AMEX|AMERICAN ?EXPRESS/i],
  ['kotak', /KOTAK|KMBANK|KOTAKB/i],
  ['yes', /YESBNK|YESBK|YES ?BANK/i],
  ['idfc', /IDFCFB|IDFCB|IDFC/i],
  ['rbl', /RBLBNK|RBL ?BANK|RBL/i],
  ['scb', /SCBANK|SC ?BANK|STANCHART|SCBL|STANCHRT|STDCHART/i],
];

const SPEND_KEYWORDS = /\b(spent|debited|purchase(d)?|paid|txn|transaction|charged|swipe|swiped|used|payment of|sent|withdrawn|transferred)\b/i;
const HARD_SKIP = /\botp\b|one[- ]time password|verification code|cashback|salary credit|credited to (?:your|a\/c)|\brefund\b|\breversal\b|due (?:date|on)|stmt is generated|statement (?:is )?generated|available limit|avail(?:able)? bal/i;

function detectBank(sender) {
  if (!sender) return null;
  for (const [name, re] of BANK_SENDERS) {
    if (re.test(sender)) return name;
  }
  return null;
}

function parseAmountToPaise(s) {
  if (!s) return null;
  const cleaned = String(s).replace(/[,\s]/g, '');
  const n = Number.parseFloat(cleaned);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
}

// Convert a parsed Date or "DD-MMM-YY" string into yyyy-mm-dd, or null.
function toIsoDate(input) {
  if (!input) return null;
  if (input instanceof Date && !isNaN(input)) {
    const y = input.getFullYear();
    const m = String(input.getMonth() + 1).padStart(2, '0');
    const d = String(input.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const s = String(input).trim();
  // 15-Apr-26, 15-04-2026, 15/04/2026, 2026-04-15
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[-/ ]([A-Za-z]{3,9})[-/ ](\d{2,4})/);
  if (m) {
    const months = {
      jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
      jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
    };
    const mm = months[m[2].toLowerCase().slice(0, 3)];
    const yy = m[3].length === 2 ? `20${m[3]}` : m[3];
    if (mm) return `${yy}-${mm}-${String(m[1]).padStart(2, '0')}`;
  }
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
  if (m) {
    const yy = m[3].length === 2 ? `20${m[3]}` : m[3];
    return `${yy}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  return null;
}

// Generic pattern that catches the vast majority of Indian bank
// debit/spend SMS bodies. Looks for an amount and a card-ending number.
const GENERIC_AMOUNT = /(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i;
const GENERIC_LAST4 = /(?:card|a\/c|account|acct)\s*(?:no\.?\s*)?(?:ending(?:\s*(?:with|in))?|xx+|x{1,4}|\*+)\s*(\d{4})/i;
const GENERIC_LAST4_FALLBACK = /\b(?:xx+|x{1,4}|\*+)\s*(\d{4})\b/i;
// Capture the merchant after the LAST occurrence of `at|@` (banks always
// put the merchant after "at"; an earlier "on" usually sits in front of
// the bank name). Stop at " on <date>", a period, comma, or end-of-line.
const GENERIC_MERCHANT = /\b(?:at|@)\s+([A-Za-z][A-Za-z0-9 &./_'-]{1,60}?)(?=\s+on\b|\s+Avl|\s+INR|\s+Rs\.?|[.,;]|$)/gi;
// UPI / IMPS-style "To <NAME>" used by HDFC, ICICI etc. Allow newlines
// because these SMS are usually multi-line.
const UPI_TO_MERCHANT = /\bTo\s+([A-Za-z][A-Za-z0-9 &./_'-]{1,60}?)(?=\s*(?:On|on|Ref|REF|UPI|IMPS|NEFT|RRN|Txn|TXN|\n|$))/;
const GENERIC_DATE = /\bon\s+(\d{1,2}[-/ ][A-Za-z]{3,9}[-/ ]\d{2,4}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|\d{4}-\d{2}-\d{2})/i;

function parseGeneric(text) {
  if (!text) return null;
  const am = text.match(GENERIC_AMOUNT);
  if (!am) return null;
  const amount = parseAmountToPaise(am[1]);
  if (!amount) return null;
  const l4 =
    (text.match(GENERIC_LAST4) || text.match(GENERIC_LAST4_FALLBACK)) || null;
  const last4 = l4 ? l4[1] : null;
  // Use the last `at MERCHANT` occurrence (skips the leading bank-name `on`).
  let merchant = null;
  const matches = [...text.matchAll(GENERIC_MERCHANT)];
  if (matches.length) {
    merchant = matches[matches.length - 1][1].trim();
  }
  // Fallback: UPI-style "To <NAME>" (HDFC: "Sent Rs.X From HDFC ... To NAME").
  if (!merchant) {
    const toMatch = text.match(UPI_TO_MERCHANT);
    if (toMatch) merchant = toMatch[1].replace(/\s+/g, ' ').trim();
  }
  const dMatch = text.match(GENERIC_DATE);
  const occurred_on = dMatch ? toIsoDate(dMatch[1]) : null;
  return { amount, last4, merchant, occurred_on };
}

/**
 * @param {string} text - SMS body
 * @param {{ sender?: string, receivedAt?: number|Date }} [opts]
 */
export function parseBankSms(text, opts = {}) {
  if (!text || typeof text !== 'string') return null;
  const body = text.trim();
  if (!body) return null;
  if (HARD_SKIP.test(body)) return null;
  if (!SPEND_KEYWORDS.test(body)) return null;

  const bank_hint = detectBank(opts.sender) || detectBankFromBody(body);

  const generic = parseGeneric(body);
  if (!generic) return null;

  let occurred_on = generic.occurred_on;
  if (!occurred_on && opts.receivedAt) {
    occurred_on = toIsoDate(new Date(opts.receivedAt));
  }
  if (!occurred_on) occurred_on = toIsoDate(new Date());

  const norm = `${generic.last4 || ''}|${generic.amount}|${occurred_on}|${(generic.merchant || '').toLowerCase()}`;
  return {
    source: 'sms',
    raw_text: body.slice(0, 4000),
    amount: generic.amount,
    last4: generic.last4,
    merchant: generic.merchant,
    occurred_on,
    bank_hint,
    dedup_hash: fnv1aHex(norm),
  };
}

function detectBankFromBody(body) {
  if (/\bHDFC\b/i.test(body)) return 'hdfc';
  if (/\bICICI\b/i.test(body)) return 'icici';
  if (/\bSBI\b/i.test(body)) return 'sbi';
  if (/\bAxis\b/i.test(body)) return 'axis';
  if (/\bAmex\b|\bAmerican Express\b/i.test(body)) return 'amex';
  if (/\bKotak\b/i.test(body)) return 'kotak';
  if (/\bYes Bank\b/i.test(body)) return 'yes';
  if (/\bIDFC( First)?\b/i.test(body)) return 'idfc';
  if (/\bRBL\b/i.test(body)) return 'rbl';
  if (/Standard Chartered/i.test(body)) return 'scb';
  return null;
}

// Convenience: run the parser over many messages, returning only successful
// parses and skipping nulls.
export function parseMany(messages) {
  const out = [];
  for (const m of messages || []) {
    const text = typeof m === 'string' ? m : m && m.body;
    const sender = typeof m === 'string' ? null : m && m.address;
    const receivedAt = typeof m === 'string' ? null : m && m.date;
    const draft = parseBankSms(text, { sender, receivedAt });
    if (draft) out.push(draft);
  }
  return out;
}

// Exported for unit tests.
export const _internal = { fnv1aHex, parseGeneric, toIsoDate };
