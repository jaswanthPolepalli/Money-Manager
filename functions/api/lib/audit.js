'use strict';

/**
 * Audit log: optional persistent record of every mutation. Backed by an
 * `AuditLogs` Catalyst Data Store table when available; if the table is
 * missing, writes are silently dropped and reads return [].
 *
 * Schema (create in Catalyst Console):
 *   AuditLogs
 *     user_id    Varchar(50)
 *     action     Varchar(50)   e.g. card.create, payment.delete
 *     entity     Varchar(50)   e.g. card, purchase, payment
 *     entity_id  Varchar(50)
 *     details    Text          JSON string with before/after summary
 */

function createAuditLog({ db }) {
  return {
    async record(userId, { action, entity, entity_id, details }) {
      if (!db || !db.audit) return;
      try {
        await db.audit.create(userId, {
          action: String(action).slice(0, 50),
          entity: String(entity).slice(0, 50),
          entity_id: entity_id == null ? '' : String(entity_id).slice(0, 50),
          details: details == null ? '' : JSON.stringify(details).slice(0, 950),
        });
      } catch (e) {
        // Audit must never break a mutation. Best-effort.
        console.log('[audit] write failed:', e.message);
      }
    },
    async list(userId, { limit = 100 } = {}) {
      if (!db || !db.audit) return [];
      try {
        const rows = await db.audit.list(userId, { limit });
        return rows;
      } catch (e) {
        console.log('[audit] read failed:', e.message);
        return [];
      }
    },
  };
}

module.exports = { createAuditLog };
