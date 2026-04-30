'use strict';

/**
 * Per-card aggregates: pending amount = Σ purchases - Σ payments;
 * last-payment metadata; available limit. These are computed on read so that
 * the underlying purchase/payment ledger is the single source of truth.
 */

/**
 * @param {{id:string|number, credit_limit_amount?:number}[]} cards
 * @param {{card_id:string|number, amount:number}[]} purchases
 * @param {{card_id:string|number, amount:number, paid_on:string}[]} payments
 * @returns {Map<string, {pending_amount:number,last_payment_date:string|null,last_payment_amount:number|null,available_limit:number|null,total_purchases:number,total_payments:number}>}
 */
function computeCardAggregates(cards, purchases, payments) {
  const out = new Map();
  for (const card of cards) {
    out.set(String(card.id), {
      pending_amount: 0,
      last_payment_date: null,
      last_payment_amount: null,
      available_limit:
        typeof card.credit_limit_amount === 'number'
          ? card.credit_limit_amount
          : null,
      total_purchases: 0,
      total_payments: 0,
    });
  }
  for (const p of purchases) {
    const a = out.get(String(p.card_id));
    if (!a) continue;
    a.total_purchases += p.amount;
    a.pending_amount += p.amount;
  }
  for (const p of payments) {
    const a = out.get(String(p.card_id));
    if (!a) continue;
    a.total_payments += p.amount;
    a.pending_amount -= p.amount;
    if (
      a.last_payment_date === null ||
      p.paid_on > a.last_payment_date ||
      (p.paid_on === a.last_payment_date &&
        (a.last_payment_amount === null || p.amount > a.last_payment_amount))
    ) {
      a.last_payment_date = p.paid_on;
      a.last_payment_amount = p.amount;
    }
  }
  for (const a of out.values()) {
    if (a.available_limit !== null) {
      a.available_limit = Math.max(0, a.available_limit - a.pending_amount);
    }
  }
  return out;
}

module.exports = { computeCardAggregates };
