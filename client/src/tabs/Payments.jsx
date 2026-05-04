import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { confirmDialog } from '../components/ConfirmDialog.jsx';
import { toast } from '../components/Toast.jsx';
import { formatINR, formatDate, rupeesToPaise, todayISO, cardLabel } from '../format.js';

export default function Payments() {
  const [cards, setCards] = useState([]);
  const [payments, setPayments] = useState([]);
  const [form, setForm] = useState({
    card_id: '',
    amount: '',
    paid_on: todayISO(),
    note: '',
  });
  const [error, setError] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    api.cards.list().then(setCards).catch((e) => setError(e.message));
    api.payments
      .list()
      .then(setPayments)
      .catch((e) => setError(e.message));
  }, [refreshKey]);

  async function submit(e) {
    e.preventDefault();
    setError(null);
    const paise = rupeesToPaise(form.amount);
    if (!form.card_id) return setError('Select a card');
    if (!Number.isFinite(paise) || paise <= 0) return setError('Enter a valid amount');
    setSubmitting(true);
    try {
      await api.payments.create({
        card_id: form.card_id,
        amount: paise,
        paid_on: form.paid_on,
        note: form.note || null,
      });
      setForm({ ...form, amount: '', note: '' });
      setRefreshKey((k) => k + 1);
    } catch (e2) {
      setError(e2.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function remove(id) {
    const ok = await confirmDialog({
      title: 'Move payment to trash?',
      message: 'You can restore it from the Trash tab within 30 days.',
      confirmLabel: 'Move to trash',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.payments.remove(id);
      setRefreshKey((k) => k + 1);
      toast({
        message: 'Payment moved to trash.',
        action: 'Undo',
        onAction: async () => {
          try {
            await api.payments.restore(id);
            setRefreshKey((k) => k + 1);
          } catch (e) {
            alert(e.message);
          }
        },
      });
    } catch (e) {
      alert(e.message);
    }
  }

  const cardName = (id) => {
    const c = cards.find((x) => x.id === String(id));
    return c ? cardLabel(c) || c.name : `Card #${id}`;
  };

  return (
    <div>
      <div className="panel">
        <h2>Add a payment</h2>
        <form onSubmit={submit}>
          <div className="form-row">
            <label>
              <span>Card</span>
              <select
                value={form.card_id}
                onChange={(e) => setForm({ ...form, card_id: e.target.value })}
              >
                <option value="">Select…</option>
                {cards
                  .filter(
                    (c) =>
                      !(
                        c.name === 'Cash' &&
                        (c.last4 == null || c.last4 === '') &&
                        c.credit_limit_amount == null
                      ),
                  )
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {cardLabel(c) || c.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              <span>Amount (₹)</span>
              <input
                type="text"
                inputMode="decimal"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
              />
            </label>
            <label>
              <span>Date</span>
              <input
                type="date"
                value={form.paid_on}
                onChange={(e) => setForm({ ...form, paid_on: e.target.value })}
              />
            </label>
            <label>
              <span>Note</span>
              <input
                type="text"
                value={form.note}
                onChange={(e) => setForm({ ...form, note: e.target.value })}
              />
            </label>
          </div>
          {error && <p className="error">{error}</p>}
          <button className="btn" type="submit" disabled={submitting}>
            {submitting ? 'Saving…' : 'Add payment'}
          </button>
        </form>
      </div>

      <div className="panel">
        <h2>Recent payments</h2>
        {payments.length === 0 ? (
          <p className="empty">No payments yet.</p>
        ) : (
          <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Card</th>
                <th style={{ textAlign: 'right' }}>Amount</th>
                <th>Note</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {payments.map((p) => (
                <tr key={p.id}>
                  <td>{formatDate(p.paid_on)}</td>
                  <td>{cardName(p.card_id)}</td>
                  <td style={{ textAlign: 'right' }}>{formatINR(p.amount)}</td>
                  <td>{p.note || '—'}</td>
                  <td>
                    <button className="btn small danger" onClick={() => remove(p.id)}>
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </div>
    </div>
  );
}
