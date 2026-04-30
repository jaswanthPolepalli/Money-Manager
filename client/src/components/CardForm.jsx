import { useState } from 'react';
import { api } from '../api.js';
import { rupeesToPaise } from '../format.js';

/** Modal-like card form. Renders as a panel above the page. */
export default function CardForm({ initial, onClose, onSaved }) {
  const editing = !!initial;
  const [form, setForm] = useState({
    name: initial?.name ?? '',
    bank: initial?.bank ?? '',
    last4: initial?.last4 ?? '',
    credit_limit_rupees:
      initial?.credit_limit_amount != null
        ? String(initial.credit_limit_amount / 100)
        : '',
    statement_day: initial?.statement_day ?? '',
    due_day: initial?.due_day ?? '',
    notes: initial?.notes ?? '',
  });
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  function set(k, v) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  async function save(e) {
    e.preventDefault();
    setError(null);
    if (!form.name.trim()) return setError('Name is required');
    let credit_limit_amount = null;
    if (form.credit_limit_rupees !== '' && form.credit_limit_rupees != null) {
      const p = rupeesToPaise(form.credit_limit_rupees);
      if (!Number.isFinite(p) || p < 0) return setError('Invalid credit limit');
      credit_limit_amount = p;
    }
    if (form.last4 && !/^\d{4}$/.test(form.last4)) {
      return setError('Last 4 must be 4 digits');
    }
    const day = (v) => {
      if (v === '' || v == null) return null;
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1 || n > 31) return undefined;
      return n;
    };
    const stmt = day(form.statement_day);
    if (stmt === undefined) return setError('Statement day must be 1–31');
    const due = day(form.due_day);
    if (due === undefined) return setError('Due day must be 1–31');

    const payload = {
      name: form.name.trim(),
      bank: form.bank.trim() || null,
      last4: form.last4 || null,
      credit_limit_amount,
      statement_day: stmt,
      due_day: due,
      notes: form.notes || null,
    };

    setSaving(true);
    try {
      if (editing) {
        await api.cards.update(initial.id, payload);
      } else {
        await api.cards.create(payload);
      }
      onSaved();
    } catch (e2) {
      setError(e2.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="panel" data-testid="card-form">
      <h2>{editing ? `Edit ${initial.name}` : 'Add a new card'}</h2>
      <form onSubmit={save}>
        <div className="form-row">
          <label>
            <span>Name *</span>
            <input
              required
              value={form.name}
              onChange={(e) => set('name', e.target.value)}
            />
          </label>
          <label>
            <span>Bank</span>
            <input value={form.bank} onChange={(e) => set('bank', e.target.value)} />
          </label>
          <label>
            <span>Last 4 digits</span>
            <input
              maxLength={4}
              value={form.last4}
              onChange={(e) => set('last4', e.target.value.replace(/\D/g, ''))}
            />
          </label>
          <label>
            <span>Credit limit (₹)</span>
            <input
              type="text"
              inputMode="decimal"
              value={form.credit_limit_rupees}
              onChange={(e) => set('credit_limit_rupees', e.target.value)}
            />
          </label>
          <label>
            <span>Statement day (1–31)</span>
            <input
              type="number"
              min={1}
              max={31}
              value={form.statement_day}
              onChange={(e) => set('statement_day', e.target.value)}
            />
          </label>
          <label>
            <span>Due day (1–31)</span>
            <input
              type="number"
              min={1}
              max={31}
              value={form.due_day}
              onChange={(e) => set('due_day', e.target.value)}
            />
          </label>
          <label style={{ gridColumn: '1 / -1' }}>
            <span>Notes</span>
            <input value={form.notes} onChange={(e) => set('notes', e.target.value)} />
          </label>
        </div>
        {error && <p className="error">{error}</p>}
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn" type="submit" disabled={saving}>
            {saving ? 'Saving…' : editing ? 'Save changes' : 'Add card'}
          </button>
          <button
            type="button"
            className="btn secondary"
            onClick={onClose}
            disabled={saving}
          >
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}
