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

  function active(r) {
    return r && !r.deleted_at;
  }
  function deleted(r) {
    return r && !!r.deleted_at;
  }

  return {
    cards: {
      list(userId) {
        return cards
          .filter((c) => c.user_id === userId && active(c))
          .map((c) => ({ ...c }));
      },
      listTrash(userId) {
        return cards
          .filter((c) => c.user_id === userId && deleted(c))
          .map((c) => ({ ...c }))
          .sort((a, b) => (b.deleted_at || '').localeCompare(a.deleted_at || ''));
      },
      get(userId, id) {
        const c = ownedOr404(cards, userId, id);
        return c && active(c) ? { ...c } : null;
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
          due_offset_months: data.due_offset_months ?? null,
          notes: data.notes ?? null,
          card_type: data.card_type ?? null,
          network: data.network ?? null,
          card_number: data.card_number ?? null,
          expiry: data.expiry ?? null,
          cvv: data.cvv ?? null,
          deleted_at: null,
          created_time: now(),
          modified_time: now(),
        };
        cards.push(row);
        return { ...row };
      },
      update(userId, id, patch) {
        const row = ownedOr404(cards, userId, id);
        if (!row || !active(row)) return null;
        Object.assign(row, patch, { modified_time: now() });
        return { ...row };
      },
      remove(userId, id) {
        const row = ownedOr404(cards, userId, id);
        if (!row || !active(row)) return false;
        const stamp = now();
        row.deleted_at = stamp;
        // Cascade soft-delete to children so aggregates ignore them.
        for (const p of purchases) {
          if (p.card_id === String(id) && p.user_id === userId && active(p)) {
            p.deleted_at = stamp;
          }
        }
        for (const p of payments) {
          if (p.card_id === String(id) && p.user_id === userId && active(p)) {
            p.deleted_at = stamp;
          }
        }
        return true;
      },
      restore(userId, id) {
        const row = ownedOr404(cards, userId, id);
        if (!row) return false;
        const stamp = row.deleted_at;
        row.deleted_at = null;
        // Restore children that were soft-deleted at the same instant.
        if (stamp) {
          for (const p of purchases) {
            if (p.card_id === String(id) && p.user_id === userId && p.deleted_at === stamp) {
              p.deleted_at = null;
            }
          }
          for (const p of payments) {
            if (p.card_id === String(id) && p.user_id === userId && p.deleted_at === stamp) {
              p.deleted_at = null;
            }
          }
        }
        return true;
      },
    },

    purchases: {
      list(userId, { from, to, card_id } = {}) {
        return purchases
          .filter((p) => p.user_id === userId && active(p))
          .filter((p) => (card_id ? p.card_id === String(card_id) : true))
          .filter((p) => (from ? p.purchased_on >= from : true))
          .filter((p) => (to ? p.purchased_on <= to : true))
          .map((p) => ({ ...p, tags: Array.isArray(p.tags) ? p.tags.slice() : [] }))
          .sort((a, b) => (a.purchased_on < b.purchased_on ? 1 : -1));
      },
      listTrash(userId) {
        return purchases
          .filter((p) => p.user_id === userId && deleted(p))
          .map((p) => ({ ...p, tags: Array.isArray(p.tags) ? p.tags.slice() : [] }))
          .sort((a, b) => (b.deleted_at || '').localeCompare(a.deleted_at || ''));
      },
      create(userId, data) {
        const row = {
          id: nextId(),
          user_id: userId,
          card_id: String(data.card_id),
          amount: data.amount,
          purchased_on: data.purchased_on,
          description: data.description ?? null,
          tags: Array.isArray(data.tags) ? data.tags.slice() : [],
          deleted_at: null,
          created_time: now(),
        };
        purchases.push(row);
        return { ...row, tags: row.tags.slice() };
      },
      remove(userId, id) {
        const row = ownedOr404(purchases, userId, id);
        if (!row || !active(row)) return false;
        row.deleted_at = now();
        return true;
      },
      restore(userId, id) {
        const row = ownedOr404(purchases, userId, id);
        if (!row) return false;
        row.deleted_at = null;
        return true;
      },
    },

    payments: {
      list(userId, { from, to, card_id } = {}) {
        return payments
          .filter((p) => p.user_id === userId && active(p))
          .filter((p) => (card_id ? p.card_id === String(card_id) : true))
          .filter((p) => (from ? p.paid_on >= from : true))
          .filter((p) => (to ? p.paid_on <= to : true))
          .map((p) => ({ ...p }))
          .sort((a, b) => (a.paid_on < b.paid_on ? 1 : -1));
      },
      listTrash(userId) {
        return payments
          .filter((p) => p.user_id === userId && deleted(p))
          .map((p) => ({ ...p }))
          .sort((a, b) => (b.deleted_at || '').localeCompare(a.deleted_at || ''));
      },
      create(userId, data) {
        const row = {
          id: nextId(),
          user_id: userId,
          card_id: String(data.card_id),
          amount: data.amount,
          paid_on: data.paid_on,
          note: data.note ?? null,
          deleted_at: null,
          created_time: now(),
        };
        payments.push(row);
        return { ...row };
      },
      remove(userId, id) {
        const row = ownedOr404(payments, userId, id);
        if (!row || !active(row)) return false;
        row.deleted_at = now();
        return true;
      },
      restore(userId, id) {
        const row = ownedOr404(payments, userId, id);
        if (!row) return false;
        row.deleted_at = null;
        return true;
      },
    },

    // Convenience for tests
    _state: { cards, purchases, payments },

    audit: (() => {
      const logs = [];
      return {
        list(userId, { limit = 100 } = {}) {
          return logs
            .filter((l) => l.user_id === userId)
            .slice()
            .reverse()
            .slice(0, limit)
            .map((l) => ({ ...l }));
        },
        create(userId, data) {
          const row = {
            id: nextId(),
            user_id: userId,
            action: data.action,
            entity: data.entity,
            entity_id: data.entity_id ?? '',
            details: data.details ?? '',
            created_time: now(),
          };
          logs.push(row);
          return { ...row };
        },
      };
    })(),

    incomes: (() => {
      const items = [];
      const isLive = (i) => i && !i.deleted_at;
      return {
        list(userId) {
          return items
            .filter((i) => i.user_id === userId && isLive(i))
            .map((i) => ({ ...i }))
            .sort((a, b) => (a.ym < b.ym ? 1 : -1));
        },
        listTrash(userId) {
          return items
            .filter((i) => i.user_id === userId && i.deleted_at)
            .map((i) => ({ ...i }))
            .sort((a, b) => (b.deleted_at || '').localeCompare(a.deleted_at || ''));
        },
        create(userId, data) {
          const row = {
            id: nextId(),
            user_id: userId,
            ym: data.ym,
            amount: data.amount,
            note: data.note ?? null,
            deleted_at: null,
            created_time: now(),
          };
          items.push(row);
          return { ...row };
        },
        remove(userId, id) {
          const row = items.find(
            (i) => i.id === String(id) && i.user_id === userId,
          );
          if (!row || !isLive(row)) return false;
          row.deleted_at = now();
          return true;
        },
        restore(userId, id) {
          const row = items.find(
            (i) => i.id === String(id) && i.user_id === userId,
          );
          if (!row) return false;
          row.deleted_at = null;
          return true;
        },
      };
    })(),

    drafts: (() => {
      const items = [];
      const isLive = (d) => d && !d.deleted_at;
      return {
        list(userId) {
          return items
            .filter((d) => d.user_id === userId && isLive(d) && d.status === 'pending')
            .map((d) => ({ ...d, tags: Array.isArray(d.tags) ? d.tags.slice() : [] }))
            .sort((a, b) =>
              (b.created_time || '').localeCompare(a.created_time || ''),
            );
        },
        get(userId, id) {
          const row = items.find(
            (d) => d.id === String(id) && d.user_id === userId,
          );
          if (!row || !isLive(row)) return null;
          return { ...row, tags: Array.isArray(row.tags) ? row.tags.slice() : [] };
        },
        existsByDedupHash(userId, hash) {
          if (!hash) return false;
          return items.some(
            (d) => d.user_id === userId && isLive(d) && d.dedup_hash === hash,
          );
        },
        create(userId, data) {
          const row = {
            id: nextId(),
            user_id: userId,
            source: data.source || 'sms',
            raw_text: data.raw_text ?? null,
            amount: data.amount ?? null,
            last4: data.last4 ?? null,
            merchant: data.merchant ?? null,
            occurred_on: data.occurred_on ?? null,
            card_id: data.card_id != null ? String(data.card_id) : null,
            tags: Array.isArray(data.tags) ? data.tags.slice() : [],
            description: data.description ?? null,
            status: 'pending',
            bank_hint: data.bank_hint ?? null,
            dedup_hash: data.dedup_hash ?? null,
            deleted_at: null,
            created_time: now(),
          };
          items.push(row);
          return { ...row, tags: row.tags.slice() };
        },
        update(userId, id, patch) {
          const row = items.find(
            (d) => d.id === String(id) && d.user_id === userId,
          );
          if (!row || !isLive(row)) return null;
          const allowed = [
            'amount',
            'last4',
            'merchant',
            'occurred_on',
            'card_id',
            'tags',
            'description',
            'status',
          ];
          for (const k of allowed) {
            if (k in patch) {
              if (k === 'card_id') row[k] = patch[k] != null ? String(patch[k]) : null;
              else if (k === 'tags') row[k] = Array.isArray(patch[k]) ? patch[k].slice() : [];
              else row[k] = patch[k];
            }
          }
          return { ...row, tags: row.tags.slice() };
        },
        markStatus(userId, id, status) {
          const row = items.find(
            (d) => d.id === String(id) && d.user_id === userId,
          );
          if (!row) return null;
          row.status = status;
          return { ...row, tags: row.tags.slice() };
        },
        remove(userId, id) {
          const row = items.find(
            (d) => d.id === String(id) && d.user_id === userId,
          );
          if (!row || !isLive(row)) return false;
          row.deleted_at = now();
          row.status = 'dismissed';
          return true;
        },
      };
    })(),

    shares: (() => {
      const tokens = [];
      return {
        list(userId) {
          return tokens
            .filter((t) => t.user_id === userId)
            .map((t) => ({ ...t }))
            .sort((a, b) => (b.created_time || '').localeCompare(a.created_time || ''));
        },
        create(userId, data) {
          const row = {
            id: nextId(),
            user_id: userId,
            token: data.token,
            label: data.label ?? null,
            revoked: false,
            created_time: now(),
          };
          tokens.push(row);
          return { ...row };
        },
        revoke(userId, id) {
          const t = tokens.find(
            (x) => x.id === String(id) && x.user_id === userId,
          );
          if (!t) return false;
          t.revoked = true;
          return true;
        },
        getByToken(token) {
          const t = tokens.find((x) => x.token === token && !x.revoked);
          return t ? { ...t } : null;
        },
      };
    })(),

    mobileTokens: (() => {
      const items = [];
      return {
        list(userId) {
          return items
            .filter((t) => t.user_id === userId && !t.revoked)
            .map((t) => ({
              id: t.id,
              user_id: t.user_id,
              label: t.label,
              last_used_at: t.last_used_at,
              created_time: t.created_time,
            }))
            .sort((a, b) => (b.created_time || '').localeCompare(a.created_time || ''));
        },
        create(userId, data) {
          const row = {
            id: nextId(),
            user_id: userId,
            token: data.token,
            label: data.label ?? null,
            last_used_at: null,
            revoked: false,
            created_time: now(),
          };
          items.push(row);
          return {
            id: row.id,
            user_id: row.user_id,
            token: row.token,
            label: row.label,
          };
        },
        revoke(userId, id) {
          const t = items.find((x) => x.id === String(id) && x.user_id === userId);
          if (!t) return false;
          t.revoked = true;
          return true;
        },
        getByToken(token) {
          const t = items.find((x) => x.token === token && !x.revoked);
          if (!t) return null;
          return { id: t.id, user_id: t.user_id, token: t.token };
        },
        touch(id) {
          const t = items.find((x) => x.id === String(id));
          if (t) t.last_used_at = now();
        },
      };
    })(),
  };
}

module.exports = { createMemoryDb };
