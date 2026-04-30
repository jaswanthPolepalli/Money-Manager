'use strict';

/**
 * Catalyst Data Store-backed repository. Same interface as db-memory.js so
 * the Express routes don't care which one is wired in.
 *
 * Implementation note: zcatalyst-sdk-node's table API uses zcql for filtering
 * and table.insertRow / updateRow / deleteRow for writes. We always include
 * `user_id = ?` in selects to enforce per-user isolation server-side.
 *
 * This module is loaded only inside the Catalyst function execution context;
 * tests use createMemoryDb() instead.
 */

function rowToCard(r) {
  if (!r) return null;
  return {
    id: String(r.ROWID),
    user_id: r.user_id,
    name: r.name,
    bank: r.bank ?? null,
    last4: r.last4 ?? null,
    credit_limit_amount:
      r.credit_limit_amount !== undefined && r.credit_limit_amount !== null
        ? Number(r.credit_limit_amount)
        : null,
    statement_day: r.statement_day !== undefined && r.statement_day !== null
      ? Number(r.statement_day)
      : null,
    due_day: r.due_day !== undefined && r.due_day !== null
      ? Number(r.due_day)
      : null,
    notes: r.notes ?? null,
    created_time: r.CREATEDTIME,
    modified_time: r.MODIFIEDTIME,
  };
}

function rowToPurchase(r) {
  if (!r) return null;
  return {
    id: String(r.ROWID),
    user_id: r.user_id,
    card_id: String(r.card_id),
    amount: Number(r.amount),
    purchased_on: r.purchased_on,
    description: r.description ?? null,
    created_time: r.CREATEDTIME,
  };
}

function rowToPayment(r) {
  if (!r) return null;
  return {
    id: String(r.ROWID),
    user_id: r.user_id,
    card_id: String(r.card_id),
    amount: Number(r.amount),
    paid_on: r.paid_on,
    note: r.note ?? null,
    created_time: r.CREATEDTIME,
  };
}

function escape(value) {
  return String(value).replace(/'/g, "''");
}

function createCatalystDb(catalystApp) {
  const ds = catalystApp.datastore();
  const zcql = catalystApp.zcql();

  async function selectRows(table, where) {
    const sql = `SELECT * FROM ${table} WHERE ${where}`;
    const rows = await zcql.executeZCQLQuery(sql);
    // zcql returns [{ TableName: { col: val, ... } }, ...]
    return rows.map((wrapped) =>
      wrapped[table] ? wrapped[table] : wrapped,
    );
  }

  return {
    cards: {
      async list(userId) {
        const rows = await selectRows(
          'Cards',
          `user_id = '${escape(userId)}' ORDER BY CREATEDTIME DESC`,
        );
        return rows.map(rowToCard);
      },
      async get(userId, id) {
        const rows = await selectRows(
          'Cards',
          `user_id = '${escape(userId)}' AND ROWID = ${Number(id)}`,
        );
        return rows[0] ? rowToCard(rows[0]) : null;
      },
      async create(userId, data) {
        const inserted = await ds.table('Cards').insertRow({
          user_id: userId,
          name: data.name,
          bank: data.bank ?? null,
          last4: data.last4 ?? null,
          credit_limit_amount: data.credit_limit_amount ?? null,
          statement_day: data.statement_day ?? null,
          due_day: data.due_day ?? null,
          notes: data.notes ?? null,
        });
        return rowToCard(inserted);
      },
      async update(userId, id, patch) {
        const existing = await this.get(userId, id);
        if (!existing) return null;
        const updated = await ds.table('Cards').updateRow({
          ROWID: Number(id),
          ...patch,
        });
        return rowToCard(updated);
      },
      async remove(userId, id) {
        const existing = await this.get(userId, id);
        if (!existing) return false;
        await ds.table('Cards').deleteRow(Number(id));
        // Cascade: caller is responsible (or handled at function level).
        return true;
      },
    },

    purchases: {
      async list(userId, { from, to, card_id } = {}) {
        const parts = [`user_id = '${escape(userId)}'`];
        if (card_id) parts.push(`card_id = ${Number(card_id)}`);
        if (from) parts.push(`purchased_on >= '${escape(from)}'`);
        if (to) parts.push(`purchased_on <= '${escape(to)}'`);
        const rows = await selectRows(
          'Purchases',
          parts.join(' AND ') + ' ORDER BY purchased_on DESC',
        );
        return rows.map(rowToPurchase);
      },
      async create(userId, data) {
        const inserted = await ds.table('Purchases').insertRow({
          user_id: userId,
          card_id: Number(data.card_id),
          amount: data.amount,
          purchased_on: data.purchased_on,
          description: data.description ?? null,
        });
        return rowToPurchase(inserted);
      },
      async remove(userId, id) {
        const rows = await selectRows(
          'Purchases',
          `user_id = '${escape(userId)}' AND ROWID = ${Number(id)}`,
        );
        if (!rows[0]) return false;
        await ds.table('Purchases').deleteRow(Number(id));
        return true;
      },
    },

    payments: {
      async list(userId, { from, to, card_id } = {}) {
        const parts = [`user_id = '${escape(userId)}'`];
        if (card_id) parts.push(`card_id = ${Number(card_id)}`);
        if (from) parts.push(`paid_on >= '${escape(from)}'`);
        if (to) parts.push(`paid_on <= '${escape(to)}'`);
        const rows = await selectRows(
          'Payments',
          parts.join(' AND ') + ' ORDER BY paid_on DESC',
        );
        return rows.map(rowToPayment);
      },
      async create(userId, data) {
        const inserted = await ds.table('Payments').insertRow({
          user_id: userId,
          card_id: Number(data.card_id),
          amount: data.amount,
          paid_on: data.paid_on,
          note: data.note ?? null,
        });
        return rowToPayment(inserted);
      },
      async remove(userId, id) {
        const rows = await selectRows(
          'Payments',
          `user_id = '${escape(userId)}' AND ROWID = ${Number(id)}`,
        );
        if (!rows[0]) return false;
        await ds.table('Payments').deleteRow(Number(id));
        return true;
      },
    },
  };
}

module.exports = { createCatalystDb };
