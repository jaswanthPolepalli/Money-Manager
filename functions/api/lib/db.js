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
    due_offset_months:
      r.due_offset_months !== undefined && r.due_offset_months !== null
        ? Number(r.due_offset_months)
        : null,
    notes: r.notes ?? null,
    card_type: r.card_type ?? null,
    network: r.network ?? null,
    card_number: r.card_number ?? null,
    expiry: r.expiry ?? null,
    cvv: r.cvv ?? null,
    deleted_at: r.deleted_at ? r.deleted_at : null,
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
    tags: parseTags(r.tags),
    deleted_at: r.deleted_at ? r.deleted_at : null,
    created_time: r.CREATEDTIME,
  };
}

function parseTags(raw) {
  if (raw == null || raw === '') return [];
  if (Array.isArray(raw)) return raw.map(String);
  return String(raw)
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
}

function tagsToColumn(tags) {
  if (!Array.isArray(tags) || tags.length === 0) return null;
  return tags.map((t) => String(t).trim()).filter(Boolean).join(',');
}

function rowToDraft(r) {
  if (!r) return null;
  return {
    id: String(r.ROWID),
    user_id: r.user_id,
    source: r.source ?? 'sms',
    raw_text: r.raw_text ?? null,
    amount: r.amount !== undefined && r.amount !== null ? Number(r.amount) : null,
    last4: r.last4 ?? null,
    merchant: r.merchant ?? null,
    occurred_on: r.occurred_on ?? null,
    card_id: r.card_id != null ? String(r.card_id) : null,
    tags: parseTags(r.tags),
    description: r.description ?? null,
    status: r.status ?? 'pending',
    bank_hint: r.bank_hint ?? null,
    dedup_hash: r.dedup_hash ?? null,
    deleted_at: r.deleted_at ? r.deleted_at : null,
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
    deleted_at: r.deleted_at ? r.deleted_at : null,
    created_time: r.CREATEDTIME,
  };
}

function escape(value) {
  return String(value).replace(/'/g, "''");
}

// True if the row is "live" (not soft-deleted). Tolerates tables that don't
// yet have a deleted_at column — undefined is treated as live.
function isActive(r) {
  return !r || !r.deleted_at;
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

  async function getRowById(table, id, userId) {
    const idStr = String(id);
    try {
      const row = await ds.table(table).getRow(idStr);
      if (!row) return null;
      if (String(row.user_id) !== String(userId)) return null;
      return row;
    } catch (_e) {
      return null;
    }
  }

  // Soft-delete by stamping deleted_at. Falls back to hard delete if the
  // column isn't present yet on the table.
  async function softDelete(table, id) {
    const stamp = new Date().toISOString();
    try {
      await ds.table(table).updateRow({ ROWID: String(id), deleted_at: stamp });
      return { soft: true };
    } catch (e) {
      const msg = String((e && e.message) || '');
      if (/Invalid input value for column/i.test(msg) || /MANDATORY_MISSING/i.test(msg)) {
        await ds.table(table).deleteRow(String(id));
        return { soft: false };
      }
      throw e;
    }
  }

  async function restoreRow(table, id) {
    try {
      await ds.table(table).updateRow({ ROWID: String(id), deleted_at: '' });
      return true;
    } catch (e) {
      // If the column doesn't exist (i.e. table never supported soft delete),
      // there's nothing to restore — nothing was soft-deleted.
      const msg = String((e && e.message) || '');
      if (/Invalid input value for column/i.test(msg)) return false;
      throw e;
    }
  }

  // Insert a row, automatically retrying without optional columns when the
  // backend rejects them. Catalyst's "Invalid input value for column name"
  // error doesn't say WHICH column is offending, so we strip them one-by-one
  // (deterministic order) and retry until the insert succeeds or no optional
  // columns remain.
  async function insertWithOptionalRetry(table, row, optionalKeys) {
    const remaining = optionalKeys.filter((k) => k in row);
    let body = { ...row };
    // Try as-is first.
    try {
      return await ds.table(table).insertRow(body);
    } catch (e) {
      if (!/Invalid input value for column/i.test(String(e && e.message))) throw e;
    }
    while (remaining.length > 0) {
      const drop = remaining.pop();
      delete body[drop];
      try {
        return await ds.table(table).insertRow(body);
      } catch (e) {
        if (!/Invalid input value for column/i.test(String(e && e.message))) throw e;
      }
    }
    // Last resort: insert without any optional columns.
    return await ds.table(table).insertRow(body);
  }

  async function updateWithOptionalRetry(table, rowid, patch, optionalKeys) {
    const remaining = optionalKeys.filter((k) => k in patch);
    let body = { ROWID: rowid, ...patch };
    try {
      return await ds.table(table).updateRow(body);
    } catch (e) {
      if (!/Invalid input value for column/i.test(String(e && e.message))) throw e;
    }
    while (remaining.length > 0) {
      const drop = remaining.pop();
      delete body[drop];
      try {
        return await ds.table(table).updateRow(body);
      } catch (e) {
        if (!/Invalid input value for column/i.test(String(e && e.message))) throw e;
      }
    }
    return await ds.table(table).updateRow(body);
  }

  return {
    cards: {
      async listAll() {
        try {
          const sql = 'SELECT * FROM Cards';
          const rows = await zcql.executeZCQLQuery(sql);
          return rows
            .map((w) => (w.Cards ? w.Cards : w))
            .map(rowToCard);
        } catch (_e) {
          return [];
        }
      },
      async list(userId) {
        const rows = await selectRows(
          'Cards',
          `user_id = '${escape(userId)}'`,
        );
        const cards = rows.filter(isActive).map(rowToCard);
        cards.sort((a, b) =>
          (b.created_time || '').localeCompare(a.created_time || ''),
        );
        return cards;
      },
      async listTrash(userId) {
        const rows = await selectRows(
          'Cards',
          `user_id = '${escape(userId)}'`,
        );
        return rows
          .filter((r) => r && r.deleted_at)
          .map(rowToCard)
          .sort((a, b) =>
            (b.deleted_at || '').localeCompare(a.deleted_at || ''),
          );
      },
      async get(userId, id) {
        const row = await getRowById('Cards', id, userId);
        if (!row || !isActive(row)) return null;
        return rowToCard(row);
      },
      async create(userId, data) {
        const row = {
          user_id: userId,
          name: data.name,
          bank: data.bank ?? null,
          last4: data.last4 ?? null,
          credit_limit_amount: data.credit_limit_amount ?? null,
          statement_day: data.statement_day ?? null,
          due_day: data.due_day ?? null,
          notes: data.notes ?? null,
        };
        // Optional columns that may not yet exist on older Cards tables.
        // We send them when the caller provided values, and on a column-error
        // we retry without them so the insert still succeeds.
        const optional = ['due_offset_months', 'card_type', 'network', 'card_number', 'expiry', 'cvv'];
        for (const k of optional) {
          if (data[k] != null) row[k] = data[k];
        }
        const inserted = await insertWithOptionalRetry('Cards', row, optional);
        return rowToCard(inserted);
      },
      async update(userId, id, patch) {
        const existing = await this.get(userId, id);
        if (!existing) return null;
        const cleaned = { ...patch };
        const optional = ['due_offset_months', 'card_type', 'network', 'card_number', 'expiry', 'cvv'];
        for (const k of optional) {
          if (cleaned[k] == null) delete cleaned[k];
        }
        const updated = await updateWithOptionalRetry('Cards', String(id), cleaned, optional);
        return rowToCard(updated);
      },
      async remove(userId, id) {
        const existing = await this.get(userId, id);
        if (!existing) return false;
        await softDelete('Cards', id);
        return true;
      },
      async restore(userId, id) {
        // Only allow restore if the row exists (any state) and belongs to user.
        const row = await getRowById('Cards', id, userId);
        if (!row) return false;
        await restoreRow('Cards', id);
        return true;
      },
    },

    purchases: {
      async list(userId, { from, to, card_id } = {}) {
        const parts = [`user_id = '${escape(userId)}'`];
        if (card_id) parts.push(`card_id = ${escape(String(card_id))}`);
        if (from) parts.push(`purchased_on >= '${escape(from)}'`);
        if (to) parts.push(`purchased_on <= '${escape(to)}'`);
        const rows = await selectRows('Purchases', parts.join(' AND '));
        const list = rows.filter(isActive).map(rowToPurchase);
        list.sort((a, b) => (a.purchased_on < b.purchased_on ? 1 : -1));
        return list;
      },
      async listTrash(userId) {
        const rows = await selectRows(
          'Purchases',
          `user_id = '${escape(userId)}'`,
        );
        return rows
          .filter((r) => r && r.deleted_at)
          .map(rowToPurchase)
          .sort((a, b) => (b.deleted_at || '').localeCompare(a.deleted_at || ''));
      },
      async create(userId, data) {
        const row = {
          user_id: userId,
          card_id: String(data.card_id),
          amount: data.amount,
          purchased_on: data.purchased_on,
          description: data.description ?? null,
        };
        const tagsCol = tagsToColumn(data.tags);
        if (tagsCol != null) row.tags = tagsCol;
        let inserted;
        try {
          inserted = await ds.table('Purchases').insertRow(row);
        } catch (e) {
          // Fallback: Purchases table may not yet have the tags column.
          if ('tags' in row && /Invalid input value for column/i.test(String(e && e.message))) {
            const { tags: _omit, ...rest } = row;
            inserted = await ds.table('Purchases').insertRow(rest);
          } else {
            throw e;
          }
        }
        return rowToPurchase(inserted);
      },
      async remove(userId, id) {
        const row = await getRowById('Purchases', id, userId);
        if (!row || !isActive(row)) return false;
        await softDelete('Purchases', id);
        return true;
      },
      async restore(userId, id) {
        const row = await getRowById('Purchases', id, userId);
        if (!row) return false;
        await restoreRow('Purchases', id);
        return true;
      },
    },

    payments: {
      async list(userId, { from, to, card_id } = {}) {
        const parts = [`user_id = '${escape(userId)}'`];
        if (card_id) parts.push(`card_id = ${escape(String(card_id))}`);
        if (from) parts.push(`paid_on >= '${escape(from)}'`);
        if (to) parts.push(`paid_on <= '${escape(to)}'`);
        const rows = await selectRows('Payments', parts.join(' AND '));
        const list = rows.filter(isActive).map(rowToPayment);
        list.sort((a, b) => (a.paid_on < b.paid_on ? 1 : -1));
        return list;
      },
      async listTrash(userId) {
        const rows = await selectRows(
          'Payments',
          `user_id = '${escape(userId)}'`,
        );
        return rows
          .filter((r) => r && r.deleted_at)
          .map(rowToPayment)
          .sort((a, b) => (b.deleted_at || '').localeCompare(a.deleted_at || ''));
      },
      async create(userId, data) {
        const inserted = await ds.table('Payments').insertRow({
          user_id: userId,
          card_id: String(data.card_id),
          amount: data.amount,
          paid_on: data.paid_on,
          note: data.note ?? null,
        });
        return rowToPayment(inserted);
      },
      async remove(userId, id) {
        const row = await getRowById('Payments', id, userId);
        if (!row || !isActive(row)) return false;
        await softDelete('Payments', id);
        return true;
      },
      async restore(userId, id) {
        const row = await getRowById('Payments', id, userId);
        if (!row) return false;
        await restoreRow('Payments', id);
        return true;
      },
    },

    audit: {
      async list(userId, { limit = 100 } = {}) {
        const rows = await selectRows(
          'AuditLogs',
          `user_id = '${escape(userId)}'`,
        );
        const list = rows.map((r) => ({
          id: String(r.ROWID),
          user_id: r.user_id,
          action: r.action,
          entity: r.entity,
          entity_id: r.entity_id ?? '',
          details: r.details ?? '',
          created_time: r.CREATEDTIME,
        }));
        list.sort((a, b) =>
          (b.created_time || '').localeCompare(a.created_time || ''),
        );
        return list.slice(0, limit);
      },
      async create(userId, data) {
        const inserted = await ds.table('AuditLogs').insertRow({
          user_id: userId,
          action: data.action,
          entity: data.entity,
          entity_id: data.entity_id ?? '',
          details: data.details ?? '',
        });
        return inserted;
      },
    },

    incomes: {
      async list(userId) {
        const rows = await selectRows(
          'Incomes',
          `user_id = '${escape(userId)}'`,
        );
        return rows
          .filter(isActive)
          .map((r) => ({
            id: String(r.ROWID),
            user_id: r.user_id,
            ym: r.ym,
            amount: Number(r.amount),
            note: r.note ?? null,
            deleted_at: r.deleted_at ? r.deleted_at : null,
            created_time: r.CREATEDTIME,
          }))
          .sort((a, b) => (a.ym < b.ym ? 1 : -1));
      },
      async listTrash(userId) {
        const rows = await selectRows(
          'Incomes',
          `user_id = '${escape(userId)}'`,
        );
        return rows
          .filter((r) => r && r.deleted_at)
          .map((r) => ({
            id: String(r.ROWID),
            user_id: r.user_id,
            ym: r.ym,
            amount: Number(r.amount),
            note: r.note ?? null,
            deleted_at: r.deleted_at,
            created_time: r.CREATEDTIME,
          }))
          .sort((a, b) => (b.deleted_at || '').localeCompare(a.deleted_at || ''));
      },
      async create(userId, data) {
        const row = {
          user_id: userId,
          ym: data.ym,
          amount: data.amount,
          note: data.note == null ? '' : String(data.note),
        };
        const inserted = await ds.table('Incomes').insertRow(row);
        return {
          id: String(inserted.ROWID),
          user_id: inserted.user_id,
          ym: inserted.ym,
          amount: Number(inserted.amount),
          note: inserted.note ?? null,
          created_time: inserted.CREATEDTIME,
        };
      },
      async remove(userId, id) {
        const row = await getRowById('Incomes', id, userId);
        if (!row || !isActive(row)) return false;
        await softDelete('Incomes', id);
        return true;
      },
      async restore(userId, id) {
        const row = await getRowById('Incomes', id, userId);
        if (!row) return false;
        await restoreRow('Incomes', id);
        return true;
      },
    },

    drafts: {
      async list(userId) {
        const rows = await selectRows(
          'PurchaseDrafts',
          `user_id = '${escape(userId)}'`,
        );
        return rows
          .filter((r) => r && !r.deleted_at && (r.status || 'pending') === 'pending')
          .map(rowToDraft)
          .sort((a, b) =>
            (b.created_time || '').localeCompare(a.created_time || ''),
          );
      },
      async get(userId, id) {
        const row = await getRowById('PurchaseDrafts', id, userId);
        if (!row || !isActive(row)) return null;
        return rowToDraft(row);
      },
      async existsByDedupHash(userId, hash) {
        if (!hash) return false;
        try {
          const rows = await selectRows(
            'PurchaseDrafts',
            `user_id = '${escape(userId)}' AND dedup_hash = '${escape(hash)}'`,
          );
          return rows.some((r) => r && !r.deleted_at);
        } catch (_e) {
          return false;
        }
      },
      async create(userId, data) {
        const row = {
          user_id: userId,
          source: data.source || 'sms',
          status: 'pending',
        };
        const optional = [
          'raw_text', 'amount', 'last4', 'merchant', 'occurred_on',
          'card_id', 'tags', 'description', 'bank_hint', 'dedup_hash',
        ];
        for (const k of optional) {
          if (data[k] != null) {
            row[k] = k === 'tags'
              ? tagsToColumn(data[k])
              : k === 'card_id'
              ? String(data[k])
              : data[k];
          }
        }
        const inserted = await insertWithOptionalRetry('PurchaseDrafts', row, optional);
        return rowToDraft(inserted);
      },
      async update(userId, id, patch) {
        const existing = await this.get(userId, id);
        if (!existing) return null;
        const cleaned = {};
        const allowed = [
          'amount', 'last4', 'merchant', 'occurred_on',
          'card_id', 'tags', 'description', 'status',
        ];
        for (const k of allowed) {
          if (k in patch) {
            if (k === 'tags') cleaned.tags = tagsToColumn(patch.tags);
            else if (k === 'card_id') cleaned.card_id = patch.card_id != null ? String(patch.card_id) : null;
            else cleaned[k] = patch[k];
          }
        }
        const updated = await updateWithOptionalRetry(
          'PurchaseDrafts', String(id), cleaned, allowed,
        );
        return rowToDraft(updated);
      },
      async markStatus(userId, id, status) {
        const existing = await getRowById('PurchaseDrafts', id, userId);
        if (!existing) return null;
        const updated = await ds
          .table('PurchaseDrafts')
          .updateRow({ ROWID: String(id), status });
        return rowToDraft(updated);
      },
      async remove(userId, id) {
        const row = await getRowById('PurchaseDrafts', id, userId);
        if (!row || !isActive(row)) return false;
        await softDelete('PurchaseDrafts', id);
        try {
          await ds.table('PurchaseDrafts').updateRow({ ROWID: String(id), status: 'dismissed' });
        } catch (_e) {
          /* status column may be missing on older tables */
        }
        return true;
      },
    },

    shares: {
      async list(userId) {
        const rows = await selectRows(
          'ShareTokens',
          `user_id = '${escape(userId)}'`,
        );
        return rows
          .map((r) => ({
            id: String(r.ROWID),
            user_id: r.user_id,
            token: r.token,
            label: r.label ?? null,
            revoked: Number(r.revoked || 0) === 1,
            created_time: r.CREATEDTIME,
          }))
          .sort((a, b) =>
            (b.created_time || '').localeCompare(a.created_time || ''),
          );
      },
      async create(userId, data) {
        const row = {
          user_id: userId,
          token: data.token,
          revoked: 0,
        };
        if (data.label != null) row.label = data.label;
        const inserted = await ds.table('ShareTokens').insertRow(row);
        return {
          id: String(inserted.ROWID),
          user_id: inserted.user_id,
          token: inserted.token,
          label: inserted.label ?? null,
          revoked: false,
          created_time: inserted.CREATEDTIME,
        };
      },
      async revoke(userId, id) {
        const row = await getRowById('ShareTokens', id, userId);
        if (!row) return false;
        await ds.table('ShareTokens').updateRow({
          ROWID: String(id),
          revoked: 1,
        });
        return true;
      },
      async getByToken(token) {
        if (!token) return null;
        const rows = await selectRows(
          'ShareTokens',
          `token = '${escape(token)}'`,
        );
        const r = rows[0];
        if (!r) return null;
        if (Number(r.revoked || 0) === 1) return null;
        return {
          id: String(r.ROWID),
          user_id: String(r.user_id),
          token: r.token,
          label: r.label ?? null,
        };
      },
    },

    mobileTokens: {
      async list(userId) {
        const rows = await selectRows(
          'MobileTokens',
          `user_id = '${escape(userId)}'`,
        );
        return rows
          .filter((r) => Number(r.revoked || 0) !== 1)
          .map((r) => ({
            id: String(r.ROWID),
            user_id: String(r.user_id),
            label: r.label ?? null,
            last_used_at: r.last_used_at ?? null,
            created_time: r.CREATEDTIME,
          }))
          .sort((a, b) =>
            (b.created_time || '').localeCompare(a.created_time || ''),
          );
      },
      async create(userId, data) {
        const row = {
          user_id: userId,
          token: data.token,
          revoked: 0,
        };
        if (data.label != null) row.label = data.label;
        const inserted = await ds.table('MobileTokens').insertRow(row);
        return {
          id: String(inserted.ROWID),
          user_id: String(inserted.user_id),
          token: inserted.token,
          label: inserted.label ?? null,
        };
      },
      async revoke(userId, id) {
        const row = await getRowById('MobileTokens', id, userId);
        if (!row) return false;
        await ds.table('MobileTokens').updateRow({
          ROWID: String(id),
          revoked: 1,
        });
        return true;
      },
      async getByToken(token) {
        if (!token) return null;
        const rows = await selectRows(
          'MobileTokens',
          `token = '${escape(token)}'`,
        );
        const r = rows[0];
        if (!r) return null;
        if (Number(r.revoked || 0) === 1) return null;
        return {
          id: String(r.ROWID),
          user_id: String(r.user_id),
          token: r.token,
        };
      },
      async touch(id) {
        try {
          await ds.table('MobileTokens').updateRow({
            ROWID: String(id),
            last_used_at: new Date().toISOString(),
          });
        } catch (_e) {
          /* last_used_at column optional */
        }
      },
    },
  };
}

module.exports = { createCatalystDb };
