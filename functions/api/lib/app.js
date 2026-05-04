'use strict';

const express = require('express');
const { parsePaise } = require('./money');
const { isValidISODate, todayIST, formatISO, nextOccurrenceOfDay, nextDueAfterAnchor, daysBetween } =
  require('./dates');
const { computeCardAggregates } = require('./aggregate');
const { createAuditLog } = require('./audit');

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

  // CORS for the Capacitor WebView. The embedded webview loads from
  // https://localhost (Capacitor's default scheme) and needs to call the
  // live Catalyst function URL with an Authorization: Bearer header.
  // Browsers calling from /app/index.html on the same origin don't need
  // CORS — the headers are still safe to set.
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && /^(https:\/\/localhost(:\d+)?|capacitor:\/\/localhost|http:\/\/localhost(:\d+)?)$/i.test(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-MM-Token,x-user-id');
      res.setHeader('Access-Control-Max-Age', '86400');
    }
    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    next();
  });

  const audit = createAuditLog({ db });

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
        const trimmed = body.name.trim();
        if (trimmed.length > 100) {
          errors.push('name must be 100 characters or fewer');
        } else {
          out.name = trimmed;
        }
      }
    }
    if (has('bank')) {
      if (body.bank == null) {
        out.bank = null;
      } else {
        const b = String(body.bank).trim();
        if (b.length > 100) {
          errors.push('bank must be 100 characters or fewer');
        } else {
          out.bank = b || null;
        }
      }
    }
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
    if (has('due_offset_months')) {
      const v = body.due_offset_months;
      if (v == null) {
        out.due_offset_months = null;
      } else if (!Number.isInteger(v) || v < 0 || v > 2) {
        errors.push('due_offset_months must be 0, 1, or 2');
      } else {
        out.due_offset_months = v;
      }
    }
    if (has('notes')) {
      if (body.notes == null) {
        out.notes = null;
      } else {
        const n = String(body.notes);
        if (n.length > 2000) {
          errors.push('notes must be 2000 characters or fewer');
        } else {
          out.notes = n;
        }
      }
    }
    if (has('card_type')) {
      if (body.card_type == null || body.card_type === '') {
        out.card_type = null;
      } else {
        const v = String(body.card_type).toLowerCase();
        if (v !== 'credit' && v !== 'debit') {
          errors.push("card_type must be 'credit' or 'debit'");
        } else {
          out.card_type = v;
        }
      }
    }
    if (has('network')) {
      if (body.network == null || body.network === '') {
        out.network = null;
      } else {
        const v = String(body.network).toLowerCase();
        const allowed = ['visa', 'mastercard', 'rupay', 'amex', 'discover', 'diners', 'other'];
        if (!allowed.includes(v)) {
          errors.push(`network must be one of ${allowed.join(', ')}`);
        } else {
          out.network = v;
        }
      }
    }
    // Card vault fields. Stored as plaintext columns; the validator just
    // normalizes input shape.
    if (has('card_number')) {
      if (body.card_number == null || body.card_number === '') {
        out.card_number = null;
      } else {
        const digits = String(body.card_number).replace(/\D/g, '');
        if (digits.length < 12 || digits.length > 19) {
          errors.push('card_number must be 12-19 digits');
        } else {
          out.card_number = digits;
        }
      }
    }
    if (has('expiry')) {
      if (body.expiry == null || body.expiry === '') {
        out.expiry = null;
      } else {
        const m = String(body.expiry).trim().match(/^(\d{2})\s*\/\s*(\d{4})$/);
        if (!m) {
          errors.push('expiry must be in MM/YYYY format');
        } else {
          const mm = Number(m[1]);
          const yyyy = Number(m[2]);
          if (mm < 1 || mm > 12) errors.push('expiry month must be 01-12');
          else if (yyyy < 2000 || yyyy > 2100) errors.push('expiry year out of range');
          else out.expiry = `${String(mm).padStart(2, '0')}/${yyyy}`;
        }
      }
    }
    if (has('cvv')) {
      if (body.cvv == null || body.cvv === '') {
        out.cvv = null;
      } else {
        const v = String(body.cvv).trim();
        if (!/^\d{3,4}$/.test(v)) {
          errors.push('cvv must be 3 or 4 digits');
        } else {
          out.cvv = v;
        }
      }
    }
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
        // due is the first occurrence of due_day strictly after statement,
        // shifted by due_offset_months (default 1 if due_day < statement_day,
        // else 0 — i.e. same month).
        const offset =
          c.due_offset_months != null
            ? c.due_offset_months
            : c.due_day && c.statement_day && c.due_day < c.statement_day
            ? 1
            : 0;
        const next_due_date =
          c.due_day && next_statement_date
            ? nextDueAfterAnchor(c.due_day, next_statement_date, offset)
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

  // Default due_offset_months when caller chose "Auto". 1 if due_day is
  // strictly before statement_day (so the due date falls in the next month),
  // otherwise 0.
  function defaultDueOffsetMonths(statementDay, dueDay) {
    if (!statementDay || !dueDay) return 0;
    return dueDay < statementDay ? 1 : 0;
  }

  app.post('/api/cards', requireUser, async (req, res, next) => {
    try {
      const { errors, value } = validateCardPayload(req.body || {});
      if (errors.length) return badRequest(res, 'invalid_payload', errors);
      if (value.due_offset_months == null) {
        value.due_offset_months = defaultDueOffsetMonths(
          value.statement_day,
          value.due_day,
        );
      }
      // Auto-derive last4 from PAN if caller didn't provide one.
      if (!value.last4 && value.card_number) {
        const digits = String(value.card_number).replace(/\D/g, '');
        if (digits.length >= 4) value.last4 = digits.slice(-4);
      }
      const created = await db.cards.create(req.userId, value);
      audit.record(req.userId, {
        action: 'card.create', entity: 'card', entity_id: created.id,
        details: { name: created.name, last4: created.last4 },
      });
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
      // If caller cleared due_offset_months explicitly, fill in the default
      // using whichever statement/due day will be in effect after the patch.
      if ('due_offset_months' in value && value.due_offset_months == null) {
        const existing = await db.cards.get(req.userId, req.params.id);
        const stmt = value.statement_day ?? existing?.statement_day;
        const due = value.due_day ?? existing?.due_day;
        value.due_offset_months = defaultDueOffsetMonths(stmt, due);
      }
      if (!value.last4 && value.card_number) {
        const digits = String(value.card_number).replace(/\D/g, '');
        if (digits.length >= 4) value.last4 = digits.slice(-4);
      }
      const updated = await db.cards.update(req.userId, req.params.id, value);
      if (!updated) return res.status(404).json({ error: 'not_found' });
      audit.record(req.userId, {
        action: 'card.update', entity: 'card', entity_id: updated.id,
        details: { fields: Object.keys(value) },
      });
      res.json({ card: updated });
    } catch (e) {
      next(e);
    }
  });

  app.delete('/api/cards/:id', requireUser, async (req, res, next) => {
    try {
      const cardId = req.params.id;
      const ok = await db.cards.remove(req.userId, cardId);
      if (!ok) return res.status(404).json({ error: 'not_found' });
      // Cascade: soft-delete this card's purchases and payments so they
      // don't surface in lists/aggregates while the card is in trash.
      try {
        const childPurchases = await db.purchases.list(req.userId, { card_id: cardId });
        for (const p of childPurchases) {
          await db.purchases.remove(req.userId, p.id);
        }
        const childPayments = await db.payments.list(req.userId, { card_id: cardId });
        for (const p of childPayments) {
          await db.payments.remove(req.userId, p.id);
        }
      } catch (_e) {
        // Non-fatal: the card is already in trash.
      }
      audit.record(req.userId, {
        action: 'card.delete', entity: 'card', entity_id: cardId, details: {},
      });
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  app.post('/api/cards/:id/restore', requireUser, async (req, res, next) => {
    try {
      if (!db.cards.restore) return res.status(404).json({ error: 'not_supported' });
      const cardId = req.params.id;
      const ok = await db.cards.restore(req.userId, cardId);
      if (!ok) return res.status(404).json({ error: 'not_found' });
      // Restore children that were soft-deleted at the same time (best effort).
      try {
        if (db.purchases.listTrash) {
          const trashedP = await db.purchases.listTrash(req.userId);
          for (const p of trashedP.filter((x) => String(x.card_id) === String(cardId))) {
            await db.purchases.restore(req.userId, p.id);
          }
        }
        if (db.payments.listTrash) {
          const trashedY = await db.payments.listTrash(req.userId);
          for (const p of trashedY.filter((x) => String(x.card_id) === String(cardId))) {
            await db.payments.restore(req.userId, p.id);
          }
        }
      } catch (_e) {
        /* non-fatal */
      }
      audit.record(req.userId, {
        action: 'card.restore', entity: 'card', entity_id: cardId, details: {},
      });
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  // ---------- /api/purchases ----------
  function validateLedgerPayload(body, dateField, { allowCash = false } = {}) {
    const errors = [];
    const out = {};
    const isCash = allowCash && (body.is_cash === true || body.payment_method === 'cash');
    if (isCash) {
      out.is_cash = true;
    } else if (body.card_id == null || String(body.card_id).trim() === '') {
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

  function normalizeTags(raw) {
    if (raw == null) return [];
    if (typeof raw === 'string') {
      raw = raw.split(',');
    }
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    const out = [];
    for (const t of raw) {
      const s = String(t || '').trim().slice(0, 40);
      if (!s) continue;
      const k = s.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(s);
      if (out.length >= 10) break;
    }
    return out;
  }

  // Returns the cash pseudo-card for this user, creating it if absent.
  // Identified by name === 'Cash' AND last4 == null AND credit_limit_amount == null.
  async function getOrCreateCashCard(userId) {
    const cards = await db.cards.list(userId);
    const existing = cards.find(
      (c) =>
        c.name === 'Cash' &&
        (c.last4 == null || c.last4 === '') &&
        (c.credit_limit_amount == null),
    );
    if (existing) return existing;
    const created = await db.cards.create(userId, {
      name: 'Cash',
      bank: null,
      last4: null,
      credit_limit_amount: null,
      statement_day: 1,
      due_day: 1,
      due_offset_months: 0,
      notes: 'Auto-created for cash expenses.',
    });
    return created;
  }

  function isCashCard(c) {
    return (
      c &&
      c.name === 'Cash' &&
      (c.last4 == null || c.last4 === '') &&
      c.credit_limit_amount == null
    );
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
      const { errors, out } = validateLedgerPayload(req.body || {}, 'purchased_on', { allowCash: true });
      if (errors.length) return badRequest(res, 'invalid_payload', errors);
      if (out.is_cash) {
        const cashCard = await getOrCreateCashCard(req.userId);
        out.card_id = String(cashCard.id);
        delete out.is_cash;
      } else {
        const card = await db.cards.get(req.userId, out.card_id);
        if (!card) return badRequest(res, 'invalid_card_id');
      }
      out.description = req.body.description == null ? null : String(req.body.description);
      out.tags = normalizeTags(req.body.tags);
      const created = await db.purchases.create(req.userId, out);
      audit.record(req.userId, {
        action: 'purchase.create', entity: 'purchase', entity_id: created.id,
        details: { card_id: created.card_id, amount: created.amount, purchased_on: created.purchased_on, tags: created.tags },
      });
      res.status(201).json({ purchase: created });
    } catch (e) {
      next(e);
    }
  });

  app.delete('/api/purchases/:id', requireUser, async (req, res, next) => {
    try {
      const ok = await db.purchases.remove(req.userId, req.params.id);
      if (!ok) return res.status(404).json({ error: 'not_found' });
      audit.record(req.userId, {
        action: 'purchase.delete', entity: 'purchase', entity_id: req.params.id, details: {},
      });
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
      audit.record(req.userId, {
        action: 'payment.create', entity: 'payment', entity_id: created.id,
        details: { card_id: created.card_id, amount: created.amount, paid_on: created.paid_on },
      });
      res.status(201).json({ payment: created });
    } catch (e) {
      next(e);
    }
  });

  app.delete('/api/payments/:id', requireUser, async (req, res, next) => {
    try {
      const ok = await db.payments.remove(req.userId, req.params.id);
      if (!ok) return res.status(404).json({ error: 'not_found' });
      audit.record(req.userId, {
        action: 'payment.delete', entity: 'payment', entity_id: req.params.id, details: {},
      });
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
      const [allCards, purchases, payments] = await Promise.all([
        db.cards.list(req.userId),
        db.purchases.list(req.userId),
        db.payments.list(req.userId),
      ]);
      // Exclude the cash pseudo-card from suggestions.
      const cards = allCards.filter((c) => !isCashCard(c));
      if (cards.length === 0) return res.json({ amount, suggestions: [] });
      const aggregates = computeCardAggregates(allCards, purchases, payments);
      const today = todayIST();
      const todayISO = formatISO(today);
      const ranked = cards
        .map((c) => {
          const agg = aggregates.get(String(c.id)) || {};
          const nextStmt = c.statement_day
            ? nextOccurrenceOfDay(c.statement_day, today)
            : null;
          const offset =
            c.due_offset_months != null
              ? c.due_offset_months
              : c.due_day && c.statement_day && c.due_day < c.statement_day
              ? 1
              : 0;
          const nextDue =
            c.due_day && nextStmt
              ? nextDueAfterAnchor(c.due_day, nextStmt, offset)
              : null;
          const daysToStmt = nextStmt ? daysBetween(todayISO, nextStmt) : -1;
          const daysToDue = nextDue ? daysBetween(todayISO, nextDue) : daysToStmt;
          // Interest-free window: days until the bill is actually due.
          const interestFreeDays = daysToDue;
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

  // ---------- /api/audit ----------
  app.get('/api/audit', requireUser, async (req, res, next) => {
    try {
      const limit = Math.min(Number(req.query.limit) || 100, 500);
      const logs = await audit.list(req.userId, { limit });
      res.json({ logs });
    } catch (e) {
      next(e);
    }
  });

  // ---------- /api/stats/monthly ----------
  // Aggregates purchases & payments by yyyy-mm. Optionally per-card and per-tag.
  app.get('/api/stats/monthly', requireUser, async (req, res, next) => {
    try {
      const [cards, purchases, payments, incomes] = await Promise.all([
        db.cards.list(req.userId),
        db.purchases.list(req.userId),
        db.payments.list(req.userId),
        db.incomes
          ? db.incomes.list(req.userId).catch((e) => {
              if (isMissingTableError(e)) return [];
              throw e;
            })
          : Promise.resolve([]),
      ]);
      const byMonth = new Map();
      function bucket(ym) {
        if (!byMonth.has(ym)) {
          byMonth.set(ym, {
            ym,
            purchases_total: 0,
            payments_total: 0,
            cash_total: 0,
            card_total: 0,
            income_total: 0,
            by_card: {},
            by_tag: {},
          });
        }
        return byMonth.get(ym);
      }
      const cardById = new Map(cards.map((c) => [String(c.id), c]));
      for (const p of purchases) {
        if (!p.purchased_on) continue;
        const ym = p.purchased_on.slice(0, 7);
        const b = bucket(ym);
        b.purchases_total += p.amount;
        const card = cardById.get(String(p.card_id));
        if (card && isCashCard(card)) b.cash_total += p.amount;
        else b.card_total += p.amount;
        const cKey = String(p.card_id);
        b.by_card[cKey] = (b.by_card[cKey] || 0) + p.amount;
        const tags = Array.isArray(p.tags) ? p.tags : [];
        if (tags.length === 0) {
          b.by_tag.__untagged__ = (b.by_tag.__untagged__ || 0) + p.amount;
        } else {
          for (const t of tags) {
            b.by_tag[t] = (b.by_tag[t] || 0) + p.amount;
          }
        }
      }
      for (const pay of payments) {
        if (!pay.paid_on) continue;
        const ym = pay.paid_on.slice(0, 7);
        const b = bucket(ym);
        b.payments_total += pay.amount;
      }
      for (const inc of incomes) {
        if (!inc.ym) continue;
        const b = bucket(inc.ym);
        b.income_total += inc.amount;
      }
      const months = Array.from(byMonth.values()).sort((a, b) =>
        a.ym < b.ym ? 1 : -1,
      );
      res.json({ months });
    } catch (e) {
      next(e);
    }
  });

  // ---------- /api/incomes ----------
  function validateIncomePayload(body) {
    const errors = [];
    const out = {};
    if (typeof body.ym !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(body.ym)) {
      errors.push('ym must be yyyy-mm');
    } else {
      out.ym = body.ym;
    }
    const p = parsePaise(body.amount);
    if (p === null || p === 0) errors.push('amount must be a positive integer (paise)');
    else out.amount = p;
    if (body.note != null) {
      const n = String(body.note);
      if (n.length > 200) errors.push('note must be 200 characters or fewer');
      else out.note = n || null;
    }
    return { errors, out };
  }

  // Detects "table doesn't exist" errors from Catalyst Data Store / ZCQL.
  // Catalyst returns a generic "No such Table with the given name exists."
  // without naming the table, so we match on the message + error code.
  function isMissingTableError(e) {
    if (!e) return false;
    const msg = String(e.message || '');
    const code = String(e.code || '');
    return (
      /No such Table/i.test(msg) ||
      /ZCQL QUERY ERROR/i.test(code) ||
      /TABLE.*NOT.*FOUND/i.test(code)
    );
  }

  app.get('/api/incomes', requireUser, async (req, res, next) => {
    try {
      if (!db.incomes) return res.json({ incomes: [] });
      const incomes = await db.incomes.list(req.userId);
      res.json({ incomes });
    } catch (e) {
      // Tolerate missing Incomes table — return empty so the UI can render
      // an empty-state hint instead of a 500.
      if (isMissingTableError(e)) return res.json({ incomes: [] });
      next(e);
    }
  });

  app.post('/api/incomes', requireUser, async (req, res, next) => {
    try {
      const { errors, out } = validateIncomePayload(req.body || {});
      if (errors.length) return badRequest(res, 'invalid_payload', errors);
      const created = await db.incomes.create(req.userId, out);
      audit.record(req.userId, {
        action: 'income.create', entity: 'income', entity_id: created.id,
        details: { ym: created.ym, amount: created.amount },
      });
      res.status(201).json({ income: created });
    } catch (e) {
      next(e);
    }
  });

  app.delete('/api/incomes/:id', requireUser, async (req, res, next) => {
    try {
      const ok = await db.incomes.remove(req.userId, req.params.id);
      if (!ok) return res.status(404).json({ error: 'not_found' });
      audit.record(req.userId, {
        action: 'income.delete', entity: 'income', entity_id: req.params.id, details: {},
      });
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  // ---------- /api/drafts ----------
  function validateDraftPayload(body, { partial = false } = {}) {
    const errors = [];
    const out = {};
    const has = (k) => Object.prototype.hasOwnProperty.call(body || {}, k);

    if (has('amount')) {
      if (body.amount == null) {
        out.amount = null;
      } else {
        const p = parsePaise(body.amount);
        if (p === null) errors.push('amount must be a non-negative integer (paise)');
        else out.amount = p;
      }
    }
    if (has('last4')) {
      if (body.last4 == null || body.last4 === '') out.last4 = null;
      else if (!/^\d{4}$/.test(String(body.last4))) errors.push('last4 must be 4 digits');
      else out.last4 = String(body.last4);
    }
    if (has('merchant')) {
      out.merchant = body.merchant == null ? null : String(body.merchant).slice(0, 200);
    }
    if (has('occurred_on')) {
      if (body.occurred_on == null || body.occurred_on === '') out.occurred_on = null;
      else if (!isValidISODate(body.occurred_on)) errors.push('occurred_on must be yyyy-mm-dd');
      else out.occurred_on = body.occurred_on;
    }
    if (has('card_id')) {
      out.card_id = body.card_id == null || body.card_id === '' ? null : String(body.card_id);
    }
    if (has('tags')) {
      out.tags = normalizeTags(body.tags);
    }
    if (has('description')) {
      out.description = body.description == null ? null : String(body.description).slice(0, 500);
    }
    if (!partial) {
      if (has('source')) {
        const s = String(body.source || 'sms');
        if (!['sms', 'manual'].includes(s)) errors.push("source must be 'sms' or 'manual'");
        else out.source = s;
      } else {
        out.source = 'sms';
      }
      if (has('raw_text')) out.raw_text = body.raw_text == null ? null : String(body.raw_text).slice(0, 4000);
      if (has('bank_hint')) out.bank_hint = body.bank_hint == null ? null : String(body.bank_hint).slice(0, 30);
      if (has('dedup_hash')) out.dedup_hash = body.dedup_hash == null ? null : String(body.dedup_hash).slice(0, 64);
    }
    return { errors, value: out };
  }

  app.get('/api/drafts', requireUser, async (req, res, next) => {
    try {
      if (!db.drafts) return res.json({ drafts: [] });
      const drafts = await db.drafts.list(req.userId);
      res.json({ drafts });
    } catch (e) {
      if (isMissingTableError(e)) return res.json({ drafts: [] });
      next(e);
    }
  });

  app.post('/api/drafts', requireUser, async (req, res, next) => {
    try {
      if (!db.drafts) return res.status(503).json({ error: 'drafts_not_supported' });
      const list = Array.isArray(req.body?.drafts) ? req.body.drafts : null;
      if (!list) return badRequest(res, 'body.drafts must be an array');
      if (list.length > 200) return badRequest(res, 'too_many_drafts');
      const created = [];
      const skipped = [];
      for (const item of list) {
        const { errors, value } = validateDraftPayload(item);
        if (errors.length) {
          skipped.push({ reason: 'invalid', errors });
          continue;
        }
        if (value.dedup_hash && (await db.drafts.existsByDedupHash(req.userId, value.dedup_hash))) {
          skipped.push({ reason: 'duplicate', dedup_hash: value.dedup_hash });
          continue;
        }
        const row = await db.drafts.create(req.userId, value);
        created.push(row);
      }
      res.status(201).json({ created, skipped });
    } catch (e) {
      next(e);
    }
  });

  app.patch('/api/drafts/:id', requireUser, async (req, res, next) => {
    try {
      if (!db.drafts) return res.status(404).json({ error: 'not_found' });
      const { errors, value } = validateDraftPayload(req.body || {}, { partial: true });
      if (errors.length) return badRequest(res, 'invalid_payload', errors);
      const updated = await db.drafts.update(req.userId, req.params.id, value);
      if (!updated) return res.status(404).json({ error: 'not_found' });
      res.json({ draft: updated });
    } catch (e) {
      next(e);
    }
  });

  app.post('/api/drafts/:id/save', requireUser, async (req, res, next) => {
    try {
      if (!db.drafts) return res.status(404).json({ error: 'not_found' });
      const draft = await db.drafts.get(req.userId, req.params.id);
      if (!draft) return res.status(404).json({ error: 'not_found' });
      const overrides = req.body || {};
      const card_id = overrides.card_id ?? draft.card_id;
      const amountRaw = overrides.amount ?? draft.amount;
      const amount = parsePaise(amountRaw);
      const purchased_on = overrides.purchased_on ?? draft.occurred_on ?? formatISO(todayIST());
      const description =
        overrides.description != null
          ? String(overrides.description)
          : draft.description != null
          ? draft.description
          : draft.merchant;
      const tagsIn = Array.isArray(overrides.tags) ? overrides.tags : draft.tags || [];
      if (!card_id) return badRequest(res, 'card_id is required to save draft');
      if (amount == null || amount <= 0) return badRequest(res, 'amount must be a positive integer (paise)');
      if (!isValidISODate(purchased_on)) return badRequest(res, 'purchased_on must be yyyy-mm-dd');
      const card = await db.cards.get(req.userId, card_id);
      if (!card) return badRequest(res, 'invalid_card_id');
      const purchase = await db.purchases.create(req.userId, {
        card_id: String(card_id),
        amount,
        purchased_on,
        description,
        tags: normalizeTags(tagsIn),
      });
      await db.drafts.markStatus(req.userId, req.params.id, 'saved');
      audit.record(req.userId, {
        action: 'draft.save',
        entity: 'purchase',
        entity_id: purchase.id,
        details: { draft_id: req.params.id, source: draft.source, bank_hint: draft.bank_hint },
      });
      res.status(201).json({ purchase });
    } catch (e) {
      next(e);
    }
  });

  app.delete('/api/drafts/:id', requireUser, async (req, res, next) => {
    try {
      if (!db.drafts) return res.status(404).json({ error: 'not_found' });
      const ok = await db.drafts.remove(req.userId, req.params.id);
      if (!ok) return res.status(404).json({ error: 'not_found' });
      audit.record(req.userId, {
        action: 'draft.dismiss',
        entity: 'draft',
        entity_id: req.params.id,
        details: {},
      });
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  // Bulk dismiss all pending drafts for the current user.
  app.delete('/api/drafts', requireUser, async (req, res, next) => {
    try {
      if (!db.drafts) return res.json({ removed: 0 });
      const drafts = await db.drafts.list(req.userId);
      let removed = 0;
      for (const d of drafts) {
        try {
          const ok = await db.drafts.remove(req.userId, d.id);
          if (ok) removed += 1;
        } catch (_e) { /* keep going */ }
      }
      audit.record(req.userId, {
        action: 'draft.dismiss_all',
        entity: 'draft',
        entity_id: null,
        details: { count: removed },
      });
      res.json({ removed });
    } catch (e) {
      next(e);
    }
  });

  // ---------- /api/{purchases|payments|incomes}/:id/restore ----------
  for (const [path, repoName, label] of [
    ['purchases', 'purchases', 'purchase'],
    ['payments', 'payments', 'payment'],
    ['incomes', 'incomes', 'income'],
  ]) {
    app.post(`/api/${path}/:id/restore`, requireUser, async (req, res, next) => {
      try {
        const repo = db[repoName];
        if (!repo || !repo.restore) return res.status(404).json({ error: 'not_supported' });
        const ok = await repo.restore(req.userId, req.params.id);
        if (!ok) return res.status(404).json({ error: 'not_found' });
        audit.record(req.userId, {
          action: `${label}.restore`, entity: label, entity_id: req.params.id, details: {},
        });
        res.status(204).end();
      } catch (e) {
        next(e);
      }
    });
  }

  // ---------- /api/trash ----------
  app.get('/api/trash', requireUser, async (req, res, next) => {
    try {
      const safe = async (fn) => {
        try {
          return (await fn()) || [];
        } catch (e) {
          if (isMissingTableError(e)) return [];
          throw e;
        }
      };
      const [cards, purchases, payments, incomes] = await Promise.all([
        db.cards.listTrash ? safe(() => db.cards.listTrash(req.userId)) : [],
        db.purchases.listTrash ? safe(() => db.purchases.listTrash(req.userId)) : [],
        db.payments.listTrash ? safe(() => db.payments.listTrash(req.userId)) : [],
        db.incomes && db.incomes.listTrash ? safe(() => db.incomes.listTrash(req.userId)) : [],
      ]);
      res.json({ cards, purchases, payments, incomes });
    } catch (e) {
      next(e);
    }
  });

  // ---------- /api/shares ----------
  function generateToken() {
    // 22-char URL-safe token from crypto.randomBytes.
    const buf = require('crypto').randomBytes(16);
    return buf
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  }

  app.get('/api/shares', requireUser, async (req, res, next) => {
    try {
      if (!db.shares) return res.json({ shares: [] });
      const shares = await db.shares.list(req.userId);
      res.json({ shares });
    } catch (e) {
      if (isMissingTableError(e)) return res.json({ shares: [] });
      next(e);
    }
  });

  app.post('/api/shares', requireUser, async (req, res, next) => {
    try {
      const label =
        req.body && typeof req.body.label === 'string'
          ? req.body.label.trim().slice(0, 80) || null
          : null;
      const created = await db.shares.create(req.userId, {
        token: generateToken(),
        label,
      });
      audit.record(req.userId, {
        action: 'share.create', entity: 'share', entity_id: created.id,
        details: { label },
      });
      res.status(201).json({ share: created });
    } catch (e) {
      next(e);
    }
  });

  app.delete('/api/shares/:id', requireUser, async (req, res, next) => {
    try {
      const ok = await db.shares.revoke(req.userId, req.params.id);
      if (!ok) return res.status(404).json({ error: 'not_found' });
      audit.record(req.userId, {
        action: 'share.revoke', entity: 'share', entity_id: req.params.id, details: {},
      });
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  // ---------- /api/auth/mobile-token ----------
  // Mints a long-lived bearer token for the Android APK after a one-time
  // browser-based sign-in. Requires an authenticated session (cookie or an
  // existing token).
  app.post('/api/auth/mobile-token', requireUser, async (req, res, next) => {
    try {
      if (!db.mobileTokens) {
        return res.status(503).json({ error: 'mobile_tokens_unavailable' });
      }
      const label =
        req.body && typeof req.body.label === 'string'
          ? req.body.label.trim().slice(0, 50) || null
          : null;
      const token = generateToken() + generateToken(); // ~44 chars
      const created = await db.mobileTokens.create(req.userId, { token, label });
      audit.record(req.userId, {
        action: 'mobile_token.create',
        entity: 'mobile_token',
        entity_id: created.id,
        details: { label },
      });
      // The token is returned ONCE — caller is expected to stash it.
      res.status(201).json({ token, id: created.id, label: created.label });
    } catch (e) {
      if (isMissingTableError(e)) {
        return res.status(503).json({ error: 'mobile_tokens_unavailable' });
      }
      next(e);
    }
  });

  app.get('/api/auth/mobile-tokens', requireUser, async (req, res, next) => {
    try {
      if (!db.mobileTokens) return res.json({ tokens: [] });
      const tokens = await db.mobileTokens.list(req.userId);
      res.json({ tokens });
    } catch (e) {
      if (isMissingTableError(e)) return res.json({ tokens: [] });
      next(e);
    }
  });

  app.delete('/api/auth/mobile-tokens/:id', requireUser, async (req, res, next) => {
    try {
      if (!db.mobileTokens) return res.status(404).json({ error: 'not_found' });
      const ok = await db.mobileTokens.revoke(req.userId, req.params.id);
      if (!ok) return res.status(404).json({ error: 'not_found' });
      audit.record(req.userId, {
        action: 'mobile_token.revoke',
        entity: 'mobile_token',
        entity_id: req.params.id,
        details: {},
      });
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  // ---------- /api/shared/:token (public, read-only) ----------
  app.get('/api/shared/:token', async (req, res, next) => {
    try {
      if (!db.shares) return res.status(404).json({ error: 'not_found' });
      const token = req.params.token;
      const share = await db.shares.getByToken(token);
      if (!share) return res.status(404).json({ error: 'not_found' });
      const ownerId = share.user_id;
      const [cards, purchases, payments] = await Promise.all([
        db.cards.list(ownerId),
        db.purchases.list(ownerId),
        db.payments.list(ownerId),
      ]);
      const aggregates = computeCardAggregates(cards, purchases, payments);
      const today = todayIST();
      const todayISO = formatISO(today);
      const enriched = cards.map((c) => {
        const agg = aggregates.get(String(c.id)) || {};
        const next_statement_date = c.statement_day
          ? nextOccurrenceOfDay(c.statement_day, today)
          : null;
        const offset =
          c.due_offset_months != null
            ? c.due_offset_months
            : c.due_day && c.statement_day && c.due_day < c.statement_day
            ? 1
            : 0;
        const next_due_date =
          c.due_day && next_statement_date
            ? nextDueAfterAnchor(c.due_day, next_statement_date, offset)
            : null;
        // Strip notes for privacy.
        const { notes: _omit, ...rest } = c;
        return {
          ...rest,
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
      res.json({
        share: { label: share.label },
        cards: enriched,
      });
    } catch (e) {
      next(e);
    }
  });

  // ---------- error handler ----------
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    // Log full error to Catalyst function logs for diagnosis.
    console.error('[api error]', req.method, req.originalUrl, err && err.stack ? err.stack : err);
    // Catalyst Data Store rejects bad column values with messages like
    // "Invalid input value for column name 'foo'" (the actual column comes
    // after the literal phrase "column name"). Surface those as 400s.
    const msg = err && err.message ? String(err.message) : '';
    const m =
      msg.match(/Invalid input value for column\s+name\s+['"`]?([\w]+)/i) ||
      msg.match(/Invalid input value for column\s+['"`]?([\w]+)/i);
    if (m) {
      return res.status(400).json({
        error: 'invalid_payload',
        details: [`${m[1]}: value rejected by data store (check length/format)`],
        catalyst_message: msg,
        where: `${req.method} ${req.originalUrl}`,
      });
    }
    // Temporarily expose stack to help diagnose production issues.
    const errorPayload = {
      error: 'server_error',
      message: err && err.message ? err.message : String(err),
      stack: err && err.stack ? err.stack : null,
      err_name: err && err.name,
      err_code: err && (err.code || err.status || err.statusCode),
      err_keys: err ? Object.keys(err) : [],
      err_raw: safeStringify(err),
      where: `${req.method} ${req.originalUrl}`,
      body: req.body && Object.keys(req.body).length ? req.body : undefined,
    };
    res.status(500).json(errorPayload);
  });

  function safeStringify(obj) {
    try {
      return JSON.stringify(
        obj,
        Object.getOwnPropertyNames(obj || {}),
      ).slice(0, 2000);
    } catch (_e) {
      return null;
    }
  }

  return app;
}

module.exports = { createApp };
