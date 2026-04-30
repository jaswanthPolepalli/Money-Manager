import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { formatINR, formatDate } from '../format.js';

export default function Reports() {
  const [cards, setCards] = useState([]);
  const [payments, setPayments] = useState([]);
  const [error, setError] = useState(null);
  const [filters, setFilters] = useState({ from: '', to: '', card_id: '' });

  useEffect(() => {
    api.cards.list().then(setCards).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    api.payments
      .list(filters)
      .then(setPayments)
      .catch((e) => setError(e.message));
  }, [filters]);

  const total = useMemo(
    () => payments.reduce((s, p) => s + p.amount, 0),
    [payments],
  );
  const cardName = (id) =>
    cards.find((c) => c.id === String(id))?.name || `Card #${id}`;

  return (
    <div>
      <div className="panel">
        <h2>Payment history</h2>
        <div className="form-row">
          <label>
            <span>From</span>
            <input
              type="date"
              value={filters.from}
              onChange={(e) => setFilters({ ...filters, from: e.target.value })}
            />
          </label>
          <label>
            <span>To</span>
            <input
              type="date"
              value={filters.to}
              onChange={(e) => setFilters({ ...filters, to: e.target.value })}
            />
          </label>
          <label>
            <span>Card</span>
            <select
              value={filters.card_id}
              onChange={(e) => setFilters({ ...filters, card_id: e.target.value })}
            >
              <option value="">All cards</option>
              {cards.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <div style={{ alignSelf: 'end' }}>
            <button
              className="btn secondary"
              type="button"
              onClick={() => setFilters({ from: '', to: '', card_id: '' })}
            >
              Clear filters
            </button>
          </div>
        </div>

        {error && <p className="error">{error}</p>}

        <p className="muted">
          {payments.length} payment{payments.length === 1 ? '' : 's'} · Total:{' '}
          <strong style={{ color: 'var(--text)' }}>{formatINR(total)}</strong>
        </p>

        {payments.length === 0 ? (
          <p className="empty">No matching payments.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Card</th>
                <th style={{ textAlign: 'right' }}>Amount</th>
                <th>Note</th>
              </tr>
            </thead>
            <tbody>
              {payments.map((p) => (
                <tr key={p.id}>
                  <td>{formatDate(p.paid_on)}</td>
                  <td>{cardName(p.card_id)}</td>
                  <td style={{ textAlign: 'right' }}>{formatINR(p.amount)}</td>
                  <td>{p.note || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
