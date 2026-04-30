'use strict';

const express = require('express');
const { parsePaise } = require('./money');
const { isValidISODate, todayIST, formatISO, nextOccurrenceOfDay, daysBetween } =
  require('./dates');
const { computeCardAggregates } = require('./aggregate');

/**
 * Build the Express app. Pure factory: takes its dependencies as args so it
 * can be tested with an in-memory db and a stub user resolver.
 *
 * @param {{ db: object, getUserId: (req: import('express').Request) => string|null }} deps
 * @returns {import('express').Express}
 */
function createApp({ db, getUserId }) {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  // ---------- auth middleware ----------
  function requireUser(req, res, next) {
    const userId = getUserId(req);
    if (!userId) return res.status(401).json({ error: 'unauthenticated' });
    req.userId = userId;
    next();
  }

  // ---------- /api/me ----------
  app.get('/api/me', (req, res) => {
    const userId = getUserId(req);
    res.json({ authenticated: !!userId, user_id: userId ?? null });
  });

  // ---------- helpers ----------
  function badRequest(res, msg, details) {
    return res.status(400).json({ error: msg, details: details ?? null });
  }

  function validateCardPayload(body, { partial = false } = {}) {
    const errors = [];
    const out = {};
    const has = (k) => Object.prototype.hasOwnProperty.call(body || {}, k);

    if (has('name') || !partial) {
      if (typeof body.name !== 'string' || !body.name.trim()) {
        errors.push('name is required');
      } else {
        out.name = body.name.trim();
      }
    }
    if (has('bank')) out.bank = body.bank == null ? null : String(body.bank).trim();
    if (has('last4')) {
      if (body.last4 == null || body.last4 === '') {
        out.last4 = null;
      } else if (!/^\d{4}$/.test(String(body.last4))) {
        errors.push('last4 must be 4 digits');
      } else {
        out.last4 = String(body.last4);
      }
    }
    if (has('credit_limit_amount')) {
      if (body.credit_limit_amount == null) {
        out.credit_limit_amount = null;
      } else {
        const p = parsePaise(body.credit_limit_amount);
        if (p === null) errors.push('credit_limit_amount must be a non-negative integer (paise)');
        else out.credit_limit_amount = p;
      }
    }
    for (const k of ['statement_day', 'due_day']) {
      if (has(k)) {
        const v = body[k];
        if (v == null) {
          out[k] = null;
        } else if (!Number.isInteger(v) || v < 1 || v > 31) {
          errors.push(`${k} must be an integer 1-31`);
        } else {
          out[k] = v;
        }
      }
    }
    if (has('notes')) out.notes = body.notes == null ? null : String(body.notes);
    return { errors, value: out };
  }

  // ---------- /api/cards ----------
  app.get('/api/cards', requireUser, async (req, res, next) => {
    try {
      const [cards, purchases, payments] = await Promise.all([
        db.cards.list(req.userId),
        db.purchases.list(req.userId),
        db.payments.list(req.userId),
      ]);
      const aggregates = computeCardAggregates(cards, purchases, payments);
      const today = todayIST();
      const todayISO = formatISO(today);
      const enriched = cards.map((c) => {
        const agg = aggregates.get(String(c.id)) || {};
        const next_statement_date = c.statement_day
          ? nextOccurrenceOfDay(c.statement_day, today)
          : null;
        const next_due_date = c.due_day
          ? nextOccurrenceOfDay(c.due_day, today)
          : null;
        return {
          ...c,
          pending_amount: agg.pending_amount ?? 0,
          last_payment_date: agg.last_payment_date ?? null,
          last_payment_amount: agg.last_payment_amount ?? null,
          available_limit: agg.available_limit,
          total_purchases: agg.total_purchases ?? 0,
          total_payments: agg.total_payments ?? 0,
          next_statement_date,
          next_due_date,
          days_to_next_statement: next_statement_date
            ? daysBetween(todayISO, next_statement_date)
            : null,
          days_to_next_due: next_due_date
            ? daysBetween(todayISO, next_due_date)
            : null,
        };
      });
      res.json({ cards: enriched });
    } catch (e) {
      next(e);
    }
  });

  app.post('/api/cards', requireUser, async (req, res, next) => {
    try {
      const { errors, value } = validateCardPayload(req.body || {});
      if (errors.length) return badRequest(res, 'invalid_payload', errors);
      const created = await db.cards.create(req.userId, value);
      res.status(201).json({ card: created });
    } catch (e) {
      next(e);
    }
  });

  app.patch('/api/cards/:id', requireUser, async (req, res, next) => {
    try {
      const { errors, value } = validateCardPayload(req.body || {}, {
        partial: true,
      });
      if (errors.length) return badRequest(res, 'invalid_payload', errors);
      const updated = await db.cards.update(req.userId, req.params.id, value);
      if (!updated) return res.status(404).json({ error: 'not_found' });
      res.json({ card: updated });
    } catch (e) {
      next(e);
    }
  });

  app.delete('/api/cards/:id', requireUser, async (req, res, next) => {
    try {
      const ok = await db.cards.remove(req.userId, req.params.id);
      if (!ok) return res.status(404).json({ error: 'not_found' });
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  // ---------- /api/purchases ----------
  function validateLedgerPayload(body, dateField) {
    const errors = [];
    const out = {};
    if (body.card_id == null || String(body.card_id).trim() === '') {
      errors.push('card_id is required');
    } else {
      out.card_id = String(body.card_id);
    }
    const p = parsePaise(body.amount);
    if (p === null || p === 0) errors.push('amount must be a positive integer (paise)');
    else out.amount = p;
    if (!isValidISODate(body[dateField])) {
      errors.push(`${dateField} must be yyyy-mm-dd`);
    } else {
      out[dateField] = body[dateField];
    }
    return { errors, out };
  }

  app.get('/api/purchases', requireUser, async (req, res, next) => {
    try {
      const rows = await db.purchases.list(req.userId, {
        from: req.query.from,
        to: req.query.to,
        card_id: req.query.card_id,
      });
      res.json({ purchases: rows });
    } catch (e) {
      next(e);
    }
  });

  app.post('/api/purchases', requireUser, async (req, res, next) => {
    try {
      const { errors, out } = validateLedgerPayload(req.body || {}, 'purchased_on');
      if (errors.length) return badRequest(res, 'invalid_payload', errors);
      // Verify card belongs to user.
      const card = await db.cards.get(req.userId, out.card_id);
      if (!card) return badRequest(res, 'invalid_card_id');
      out.description = req.body.description == null ? null : String(req.body.description);
      const created = await db.purchases.create(req.userId, out);
      res.status(201).json({ purchase: created });
    } catch (e) {
      next(e);
    }
  });

  app.delete('/api/purchases/:id', requireUser, async (req, res, next) => {
    try {
      const ok = await db.purchases.remove(req.userId, req.params.id);
      if (!ok) return res.status(404).json({ error: 'not_found' });
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  // ---------- /api/payments ----------
  app.get('/api/payments', requireUser, async (req, res, next) => {
    try {
      const rows = await db.payments.list(req.userId, {
        from: req.query.from,
        to: req.query.to,
        card_id: req.query.card_id,
      });
      res.json({ payments: rows });
    } catch (e) {
      next(e);
    }
  });

  app.post('/api/payments', requireUser, async (req, res, next) => {
    try {
      const { errors, out } = validateLedgerPayload(req.body || {}, 'paid_on');
      if (errors.length) return badRequest(res, 'invalid_payload', errors);
      const card = await db.cards.get(req.userId, out.card_id);
      if (!card) return badRequest(res, 'invalid_card_id');
      out.note = req.body.note == null ? null : String(req.body.note);
      const created = await db.payments.create(req.userId, out);
      res.status(201).json({ payment: created });
    } catch (e) {
      next(e);
    }
  });

  app.delete('/api/payments/:id', requireUser, async (req, res, next) => {
    try {
      const ok = await db.payments.remove(req.userId, req.params.id);
      if (!ok) return res.status(404).json({ error: 'not_found' });
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  // ---------- /api/suggest-card ----------
  app.get('/api/suggest-card', requireUser, async (req, res, next) => {
    try {
      const amount = parsePaise(req.query.amount);
      if (amount === null || amount === 0) {
        return badRequest(res, 'amount must be a positive integer (paise)');
      }
      const [cards, purchases, payments] = await Promise.all([
        db.cards.list(req.userId),
        db.purchases.list(req.userId),
        db.payments.list(req.userId),
      ]);
      if (cards.length === 0) return res.json({ amount, suggestions: [] });
      const aggregates = computeCardAggregates(cards, purchases, payments);
      const today = todayIST();
      const todayISO = formatISO(today);
      const ranked = cards
        .map((c) => {
          const agg = aggregates.get(String(c.id)) || {};
          const nextStmt = c.statement_day
            ? nextOccurrenceOfDay(c.statement_day, today)
            : null;
          const nextDue = c.due_day
            ? nextOccurrenceOfDay(c.due_day, today)
            : null;
          const daysToStmt = nextStmt ? daysBetween(todayISO, nextStmt) : -1;
          // Interest-free window approximation: days until next statement +
          // (due_day - statement_day) typical grace, but we keep it simple
          // and only use days-to-next-statement for ranking.
          const interestFreeDays = daysToStmt;
          const overLimit =
            agg.available_limit !== null && agg.available_limit < amount;
          return {
            card_id: c.id,
            name: c.name,
            bank: c.bank,
            last4: c.last4,
            next_statement_date: nextStmt,
            next_due_date: nextDue,
            interest_free_days: interestFreeDays,
            available_limit: agg.available_limit,
            pending_amount: agg.pending_amount ?? 0,
            over_limit: overLimit,
          };
        })
        .sort((a, b) => {
          // Primary: more interest-free days first.
          if (b.interest_free_days !== a.interest_free_days)
            return b.interest_free_days - a.interest_free_days;
          // Tie-break: higher available_limit first (nulls last).
          const al = a.available_limit ?? -1;
          const bl = b.available_limit ?? -1;
          return bl - al;
        });
      res.json({ amount, suggestions: ranked });
    } catch (e) {
      next(e);
    }
  });

  // ---------- error handler ----------
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    // Avoid leaking stack traces in production.
    const exposed = process.env.NODE_ENV === 'test' ? err.stack : undefined;
    res.status(500).json({ error: 'server_error', message: err.message, stack: exposed });
  });

  return app;
}

module.exports = { createApp };
