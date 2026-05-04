import { describe, it, expect } from 'vitest';
import { parseBankSms, parseMany } from '../src/lib/sms-parser.js';

describe('parseBankSms', () => {
  it('returns null for non-spend messages', () => {
    expect(parseBankSms('OTP for HDFC is 123456')).toBeNull();
    expect(parseBankSms('Your available balance is Rs 5000')).toBeNull();
    expect(parseBankSms('')).toBeNull();
    expect(parseBankSms(null)).toBeNull();
  });

  it('parses HDFC debit SMS', () => {
    const text =
      'Spent Rs.499.00 on HDFC Bank Card x1234 at AMAZON on 15-Apr-26. Avl Limit Rs.50000.';
    const d = parseBankSms(text, { sender: 'VK-HDFCBK' });
    expect(d).not.toBeNull();
    expect(d.amount).toBe(49900);
    expect(d.last4).toBe('1234');
    expect(d.merchant).toBe('AMAZON');
    expect(d.occurred_on).toBe('2026-04-15');
    expect(d.bank_hint).toBe('hdfc');
    expect(d.source).toBe('sms');
    expect(d.dedup_hash).toMatch(/^[0-9a-f]{16}$/);
  });

  it('parses ICICI spend SMS', () => {
    const text =
      'INR 1,250.50 spent on ICICI Bank Card XX5678 at SWIGGY on 10/04/2026. Avl Lmt: INR 95000.';
    const d = parseBankSms(text, { sender: 'AD-ICICIB' });
    expect(d.amount).toBe(125050);
    expect(d.last4).toBe('5678');
    expect(d.merchant).toMatch(/SWIGGY/);
    expect(d.occurred_on).toBe('2026-04-10');
    expect(d.bank_hint).toBe('icici');
  });

  it('parses SBI debit SMS', () => {
    const text =
      'Rs 500 debited from a/c ending 9999 on 12-04-26 at FLIPKART. Txn ref 1234.';
    const d = parseBankSms(text, { sender: 'JD-SBIINB' });
    expect(d.amount).toBe(50000);
    expect(d.last4).toBe('9999');
    expect(d.bank_hint).toBe('sbi');
  });

  it('parses Axis purchase SMS', () => {
    const text =
      'Purchase of Rs.299.00 made on AXIS Bank Card xx4321 at NETFLIX on 20-Apr-26.';
    const d = parseBankSms(text, { sender: 'VM-AXISBK' });
    expect(d.amount).toBe(29900);
    expect(d.last4).toBe('4321');
    expect(d.bank_hint).toBe('axis');
  });

  it('parses Amex spend SMS', () => {
    const text =
      'Spent Rs. 2,500.00 on AMEX Card ending 7777 at STARBUCKS on 18-Apr-26.';
    const d = parseBankSms(text, { sender: 'VM-AMEX' });
    expect(d.amount).toBe(250000);
    expect(d.last4).toBe('7777');
    expect(d.bank_hint).toBe('amex');
  });

  it('skips OTPs even with amount-like patterns', () => {
    expect(
      parseBankSms('Your OTP for txn of Rs 100 is 123456', { sender: 'HDFCBK' }),
    ).toBeNull();
  });

  it('skips refunds and credits', () => {
    expect(
      parseBankSms('Rs 500 credited to your account on 10-Apr-26', {
        sender: 'HDFCBK',
      }),
    ).toBeNull();
  });

  it('falls back to today when no date in body', () => {
    const d = parseBankSms(
      'Spent Rs 100 on card xx1234 at SHOP',
      { sender: 'HDFCBK', receivedAt: new Date('2026-05-01T10:00:00Z') },
    );
    expect(d.occurred_on).toBe('2026-05-01');
  });

  it('produces a stable dedup hash for identical inputs', () => {
    const a = parseBankSms('Spent Rs 100 on card xx1234 at SHOP on 15-Apr-26', {
      sender: 'HDFCBK',
    });
    const b = parseBankSms('Spent Rs 100 on card xx1234 at SHOP on 15-Apr-26', {
      sender: 'HDFCBK',
    });
    expect(a.dedup_hash).toBe(b.dedup_hash);
  });

  it('produces different hashes for different amounts', () => {
    const a = parseBankSms('Spent Rs 100 on card xx1234 at SHOP on 15-Apr-26', {
      sender: 'HDFCBK',
    });
    const b = parseBankSms('Spent Rs 200 on card xx1234 at SHOP on 15-Apr-26', {
      sender: 'HDFCBK',
    });
    expect(a.dedup_hash).not.toBe(b.dedup_hash);
  });

  it('parses HDFC UPI "Sent ... From ... To ..." multiline format', () => {
    const sms = [
      'Sent Rs.66.66',
      'From HDFC Bank A/C *7965',
      'To VIMALRAJ P',
      'On 01/05/26',
      'Ref 122445756003',
      'Not You?',
      'Call 18002586161/SMS BLOCK UPI to 7308080808',
    ].join('\n');
    const d = parseBankSms(sms, { sender: 'VK-HDFCBK' });
    expect(d).not.toBeNull();
    expect(d.amount).toBe(6666);
    expect(d.last4).toBe('7965');
    expect(d.merchant).toBe('VIMALRAJ P');
    expect(d.occurred_on).toBe('2026-05-01');
    expect(d.bank_hint).toBe('hdfc');
  });
});

describe('parseMany', () => {
  it('filters nulls and returns only parsed drafts', () => {
    const list = [
      { address: 'HDFCBK', body: 'Spent Rs 100 on card xx1234 at SHOP on 15-Apr-26', date: Date.now() },
      { address: 'HDFCBK', body: 'OTP is 1234', date: Date.now() },
      { address: 'ICICIB', body: 'Rs 50 spent on Card xx9999 at FOOD on 16-Apr-26', date: Date.now() },
    ];
    const out = parseMany(list);
    expect(out.length).toBe(2);
    expect(out[0].last4).toBe('1234');
    expect(out[1].last4).toBe('9999');
  });
});
