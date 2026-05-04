import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { formatINR, formatDate, cardLabel } from '../format.js';

export default function SharedView({ token }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    api
      .shared(token)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [token]);

  if (error) {
    return (
      <div className="center">
        <div className="signin">
          <div className="brand">
            <span className="logo">₹</span> Money Manager
          </div>
          <h1>Link not available</h1>
          <p className="muted">
            This share link is invalid or has been revoked.
          </p>
        </div>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="center">
        <div className="muted">Loading shared view…</div>
      </div>
    );
  }

  const { cards, share } = data;
  const totalPending = cards.reduce((s, c) => s + (c.pending_amount || 0), 0);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo">₹</span> Money Manager
        </div>
        <div className="who">
          <span className="badge indigo">Read-only</span>
          {share?.label && <span>· {share.label}</span>}
        </div>
      </header>
      <div className="total">
        <div>
          <div className="label">Total pending across all cards</div>
          <div className="v">{formatINR(totalPending)}</div>
        </div>
      </div>
      {cards.length === 0 ? (
        <div className="panel empty">No cards to show.</div>
      ) : (
        <div className="grid">
          {cards.map((c) => (
            <div key={c.id} className="card-tile">
              <div className="head">
                <div>
                  <div className="name">{cardLabel(c) || c.name}</div>
                </div>
              </div>
              <div className="muted pending-label">Pending</div>
              <div className={`pending ${c.pending_amount === 0 ? 'zero' : ''}`}>
                {formatINR(c.pending_amount)}
              </div>
              <div className="row">
                <span>Available limit</span>
                <span className="v">
                  {c.available_limit == null ? '—' : formatINR(c.available_limit)}
                </span>
              </div>
              <div className="row">
                <span>Next statement</span>
                <span className="v">
                  {c.next_statement_date
                    ? `${formatDate(c.next_statement_date)} (in ${c.days_to_next_statement}d)`
                    : '—'}
                </span>
              </div>
              <div className="row">
                <span>Next due</span>
                <span className="v">
                  {c.next_due_date
                    ? `${formatDate(c.next_due_date)} (in ${c.days_to_next_due}d)`
                    : '—'}
                </span>
              </div>
              <div className="row">
                <span>Last payment</span>
                <span className="v">
                  {c.last_payment_date
                    ? `${formatDate(c.last_payment_date)} · ${formatINR(c.last_payment_amount)}`
                    : '—'}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="muted" style={{ textAlign: 'center', marginTop: 24, fontSize: 12 }}>
        Shared via Money Manager · This is a read-only snapshot.
      </p>
    </div>
  );
}
