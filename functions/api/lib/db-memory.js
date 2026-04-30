'use strict';

/**
 * In-memory db implementation for tests and for `npm run start` without
 * Catalyst. Same interface as lib/db.js (Catalyst-backed).
 *
 * All queries are scoped by user_id. The repository never returns rows
 * belonging to a different user — even if asked by id.
 */

function createMemoryDb() {
  const cards = [];
  const purchases = [];
  const payments = [];
  let seq = 1;
  const nextId = () => String(seq++);
  const now = () => new Date().toISOString();

  function ownedOr404(rows, userId, id) {
    const row = rows.find((r) => r.id === String(id));
    if (!row) return null;
    if (row.user_id !== userId) return null;
    return row;
  }

  return {
    cards: {
      list(userId) {
        return cards.filter((c) => c.user_id === userId).map((c) => ({ ...c }));
      },
      get(userId, id) {
        const c = ownedOr404(cards, userId, id);
        return c ? { ...c } : null;
      },
      create(userId, data) {
        const row = {
          id: nextId(),
          user_id: userId,
          name: data.name,
          bank: data.bank ?? null,
          last4: data.last4 ?? null,
          credit_limit_amount: data.credit_limit_amount ?? null,
          statement_day: data.statement_day ?? null,
          due_day: data.due_day ?? null,
          notes: data.notes ?? null,
          created_time: now(),
          modified_time: now(),
        };
        cards.push(row);
        return { ...row };
      },
      update(userId, id, patch) {
        const row = ownedOr404(cards, userId, id);
        if (!row) return null;
        Object.assign(row, patch, { modified_time: now() });
        return { ...row };
      },
      remove(userId, id) {
        const idx = cards.findIndex(
          (c) => c.id === String(id) && c.user_id === userId,
        );
        if (idx < 0) return false;
        cards.splice(idx, 1);
        // cascade
        for (let i = purchases.length - 1; i >= 0; i--) {
          if (
            purchases[i].card_id === String(id) &&
            purchases[i].user_id === userId
          ) {
            purchases.splice(i, 1);
          }
        }
        for (let i = payments.length - 1; i >= 0; i--) {
          if (
            payments[i].card_id === String(id) &&
            payments[i].user_id === userId
          ) {
            payments.splice(i, 1);
          }
        }
        return true;
      },
    },

    purchases: {
      list(userId, { from, to, card_id } = {}) {
        return purchases
          .filter((p) => p.user_id === userId)
          .filter((p) => (card_id ? p.card_id === String(card_id) : true))
          .filter((p) => (from ? p.purchased_on >= from : true))
          .filter((p) => (to ? p.purchased_on <= to : true))
          .map((p) => ({ ...p }))
          .sort((a, b) => (a.purchased_on < b.purchased_on ? 1 : -1));
      },
      create(userId, data) {
        const row = {
          id: nextId(),
          user_id: userId,
          card_id: String(data.card_id),
          amount: data.amount,
          purchased_on: data.purchased_on,
          description: data.description ?? null,
          created_time: now(),
        };
        purchases.push(row);
        return { ...row };
      },
      remove(userId, id) {
        const idx = purchases.findIndex(
          (p) => p.id === String(id) && p.user_id === userId,
        );
        if (idx < 0) return false;
        purchases.splice(idx, 1);
        return true;
      },
    },

    payments: {
      list(userId, { from, to, card_id } = {}) {
        return payments
          .filter((p) => p.user_id === userId)
          .filter((p) => (card_id ? p.card_id === String(card_id) : true))
          .filter((p) => (from ? p.paid_on >= from : true))
          .filter((p) => (to ? p.paid_on <= to : true))
          .map((p) => ({ ...p }))
          .sort((a, b) => (a.paid_on < b.paid_on ? 1 : -1));
      },
      create(userId, data) {
        const row = {
          id: nextId(),
          user_id: userId,
          card_id: String(data.card_id),
          amount: data.amount,
          paid_on: data.paid_on,
          note: data.note ?? null,
          created_time: now(),
        };
        payments.push(row);
        return { ...row };
      },
      remove(userId, id) {
        const idx = payments.findIndex(
          (p) => p.id === String(id) && p.user_id === userId,
        );
        if (idx < 0) return false;
        payments.splice(idx, 1);
        return true;
      },
    },

    // Convenience for tests
    _state: { cards, purchases, payments },
  };
}

module.exports = { createMemoryDb };
