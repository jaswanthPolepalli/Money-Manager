import { useState } from 'react';
import { api } from '../api.js';
import { rupeesToPaise } from '../format.js';

/** Modal-like card form. Renders as a panel above the page. */
export default function CardForm({ initial, cards, onClose, onSaved }) {
  const editing = !!initial;
  const [form, setForm] = useState({
    name: initial?.name ?? '',
    bank: initial?.bank ?? '',
    card_number: initial?.card_number ?? '',
    expiry: initial?.expiry ?? '',
    cvv: initial?.cvv ?? '',
    statement_day: initial?.statement_day ?? '',
    due_day: initial?.due_day ?? '',
    due_offset_months:
      initial?.due_offset_months != null ? String(initial.due_offset_months) : '',
    card_type: initial?.card_type ?? '',
    network: initial?.network ?? '',
    notes: initial?.notes ?? '',
    credit_limit_rupees:
      initial?.credit_limit_amount != null
        ? String(initial.credit_limit_amount / 100)
        : '',
  });
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [showCvv, setShowCvv] = useState(false);

  function set(k, v) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  // Bill / due / credit-limit only apply to credit cards. Debit cards skip
  // these fields (not collected, not validated, not sent).
  const isCredit = form.card_type === 'credit';

  async function save(e) {
    e.preventDefault();
    setError(null);

    if (!form.name.trim()) return setError('Card name is required');
    if (!form.bank.trim()) return setError('Bank name is required');

    const pan = form.card_number.replace(/\s|-/g, '');
    if (!pan) return setError('Card number is required');
    if (!/^\d{12,19}$/.test(pan)) {
      return setError('Card number must be 12–19 digits');
    }

    if (!form.expiry.trim()) return setError('Expiry is required');
    if (!/^(0[1-9]|1[0-2])\/\d{4}$/.test(form.expiry.trim())) {
      return setError('Expiry must be MM/YYYY');
    }

    if (!form.cvv) return setError('CVV is required');
    if (!/^\d{3,4}$/.test(form.cvv)) return setError('CVV must be 3 or 4 digits');

    if (!form.card_type) return setError('Card type is required');
    if (!form.network) return setError('Network is required');

    const day = (v) => {
      if (v === '' || v == null) return undefined;
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1 || n > 31) return undefined;
      return n;
    };

    let stmt = null;
    let due = null;
    let dom = null;
    let credit_limit_amount = null;

    if (isCredit) {
      stmt = day(form.statement_day);
      if (stmt === undefined) return setError('Bill date must be 1–31');
      due = day(form.due_day);
      if (due === undefined) return setError('Due date must be 1–31');

      if (form.due_offset_months === '' || form.due_offset_months == null) {
        return setError('Select when the due date falls');
      }
      dom = Number(form.due_offset_months);
      if (!Number.isInteger(dom) || dom < 0 || dom > 2) {
        return setError('Due offset must be 0, 1 or 2 months');
      }

      if (form.credit_limit_rupees === '' || form.credit_limit_rupees == null) {
        return setError('Credit limit is required for credit cards');
      }
      const p = rupeesToPaise(form.credit_limit_rupees);
      if (!Number.isFinite(p) || p < 0) return setError('Invalid credit limit');
      credit_limit_amount = p;
    }

    if (!form.notes.trim()) return setError('Notes are required');

    const payload = {
      name: form.name.trim(),
      bank: form.bank.trim(),
      card_number: pan,
      last4: pan.slice(-4),
      expiry: form.expiry.trim(),
      cvv: form.cvv,
      statement_day: stmt,
      due_day: due,
      due_offset_months: dom,
      card_type: form.card_type,
      network: form.network,
      notes: form.notes.trim(),
      credit_limit_amount,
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
    <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" data-testid="card-form">
        <h2>{editing ? `Edit ${initial.name}` : 'Add a new card'}</h2>
        <datalist id="card-name-suggestions">
          {Array.from(
            new Set(
              (cards || [])
                .map((c) => (c.name || '').trim())
                .filter(Boolean),
            ),
          ).map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        <datalist id="bank-suggestions">
          {Array.from(
            new Set(
              (cards || [])
                .map((c) => (c.bank || '').trim())
                .filter(Boolean),
            ),
          ).map((b) => (
            <option key={b} value={b} />
          ))}
        </datalist>
        <form onSubmit={save}>
          <div className="form-row">
            {/* 1. Card name */}
            <label>
              <span>Card name *</span>
              <input
                required
                name="card-name"
                autoComplete="off"
                list="card-name-suggestions"
                value={form.name}
                onChange={(e) => set('name', e.target.value)}
              />
            </label>
            {/* 2. Bank name */}
            <label>
              <span>Bank name *</span>
              <input
                required
                name="bank"
                autoComplete="organization"
                list="bank-suggestions"
                value={form.bank}
                onChange={(e) => set('bank', e.target.value)}
              />
            </label>
            {/* 3. Card number */}
            <label style={{ gridColumn: '1 / -1' }}>
              <span>Card number *</span>
              <input
                required
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={form.card_number}
                onChange={(e) => set('card_number', e.target.value)}
              />
            </label>
            {/* 4. Expiry */}
            <label>
              <span>Expiry (MM/YYYY) *</span>
              <input
                required
                type="text"
                inputMode="numeric"
                autoComplete="off"
                placeholder="MM/YYYY"
                value={form.expiry}
                onChange={(e) => set('expiry', e.target.value)}
              />
            </label>
            {/* 5. CVV with show/hide eye toggle */}
            <label>
              <span>CVV *</span>
              <div style={{ position: 'relative' }}>
                <input
                  required
                  type={showCvv ? 'text' : 'password'}
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={4}
                  value={form.cvv}
                  onChange={(e) => set('cvv', e.target.value.replace(/\D/g, ''))}
                  style={{ paddingRight: 36, width: '100%' }}
                />
                <button
                  type="button"
                  onClick={() => setShowCvv((v) => !v)}
                  aria-label={showCvv ? 'Hide CVV' : 'Show CVV'}
                  title={showCvv ? 'Hide CVV' : 'Show CVV'}
                  style={{
                    position: 'absolute',
                    right: 4,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'transparent',
                    border: 0,
                    cursor: 'pointer',
                    padding: 4,
                    fontSize: 16,
                    color: 'inherit',
                    lineHeight: 1,
                  }}
                >
                  {showCvv ? '🙈' : '👁'}
                </button>
              </div>
            </label>
            {/* 6. Card type — placed before bill/due so debit can hide them */}
            <label>
              <span>Card type *</span>
              <select
                required
                value={form.card_type}
                onChange={(e) => set('card_type', e.target.value)}
              >
                <option value="">Select…</option>
                <option value="credit">Credit</option>
                <option value="debit">Debit</option>
              </select>
            </label>
            {/* 7. Network */}
            <label>
              <span>Network *</span>
              <select
                required
                value={form.network}
                onChange={(e) => set('network', e.target.value)}
              >
                <option value="">Select…</option>
                <option value="visa">Visa</option>
                <option value="mastercard">Mastercard</option>
                <option value="rupay">RuPay</option>
                <option value="amex">Amex</option>
                <option value="discover">Discover</option>
                <option value="diners">Diners</option>
                <option value="other">Other</option>
              </select>
            </label>
            {/* 8-11: credit-only fields */}
            {isCredit && (
              <>
                <label>
                  <span>Bill date (1–31) *</span>
                  <input
                    required
                    type="number"
                    min={1}
                    max={31}
                    value={form.statement_day}
                    onChange={(e) => set('statement_day', e.target.value)}
                  />
                </label>
                <label>
                  <span>Due date (1–31) *</span>
                  <input
                    required
                    type="number"
                    min={1}
                    max={31}
                    value={form.due_day}
                    onChange={(e) => set('due_day', e.target.value)}
                  />
                </label>
                <label>
                  <span>Due falls in *</span>
                  <select
                    required
                    value={form.due_offset_months}
                    onChange={(e) => set('due_offset_months', e.target.value)}
                  >
                    <option value="">Select…</option>
                    <option value="0">Same month as bill date</option>
                    <option value="1">Next month after bill date</option>
                    <option value="2">Two months later</option>
                  </select>
                </label>
                <label>
                  <span>Credit limit (₹) *</span>
                  <input
                    required
                    type="text"
                    inputMode="decimal"
                    value={form.credit_limit_rupees}
                    onChange={(e) => set('credit_limit_rupees', e.target.value)}
                  />
                </label>
              </>
            )}
            {/* 12. Notes */}
            <label style={{ gridColumn: '1 / -1' }}>
              <span>Notes *</span>
              <input
                required
                value={form.notes}
                onChange={(e) => set('notes', e.target.value)}
              />
            </label>
          </div>
          {error && <p className="error">{error}</p>}
          <div className="form-actions">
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
    </div>
  );
}
