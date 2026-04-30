import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { formatINR, formatDate } from '../format.js';
import CardForm from '../components/CardForm.jsx';

export default function Dashboard() {
  const [cards, setCards] = useState(null);
  const [error, setError] = useState(null);
  const [editing, setEditing] = useState(null); // null | 'new' | card
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    api.cards
      .list()
      .then(setCards)
      .catch((e) => setError(e.message));
  }, [refreshKey]);

  const refresh = () => setRefreshKey((k) => k + 1);

  if (error) return <p className="error">{error}</p>;
  if (!cards) return <p className="muted">Loading…</p>;

  const totalPending = cards.reduce((s, c) => s + (c.pending_amount || 0), 0);

  return (
    <div>
      <div className="total">
        <div>
          <div className="muted">Total pending across all cards</div>
          <div className="v">{formatINR(totalPending)}</div>
        </div>
        <button className="btn" onClick={() => setEditing('new')}>
          + Add card
        </button>
      </div>

      {cards.length === 0 ? (
        <div className="panel empty">
          No cards yet. Add your first card to start tracking.
        </div>
      ) : (
        <div className="grid">
          {cards.map((c) => (
            <CardTile key={c.id} card={c} onEdit={() => setEditing(c)} onChanged={refresh} />
          ))}
        </div>
      )}

      {editing && (
        <CardForm
          initial={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}

function CardTile({ card, onEdit, onChanged }) {
  async function remove() {
    if (!confirm(`Delete card "${card.name}" and all its purchases/payments?`)) return;
    try {
      await api.cards.remove(card.id);
      onChanged();
    } catch (e) {
      alert(e.message);
    }
  }
  return (
    <div className="card-tile">
      <div className="head">
        <div>
          <div className="name">{card.name}</div>
          <div className="last4">
            {card.bank ? `${card.bank} · ` : ''}
            {card.last4 ? `•••• ${card.last4}` : ''}
          </div>
        </div>
      </div>
      <div className="muted">Pending</div>
      <div className="pending">{formatINR(card.pending_amount)}</div>
      <div className="row">
        <span>Available limit</span>
        <span className="v">
          {card.available_limit == null ? '—' : formatINR(card.available_limit)}
        </span>
      </div>
      <div className="row">
        <span>Next statement</span>
        <span className="v">
          {card.next_statement_date
            ? `${formatDate(card.next_statement_date)} (in ${card.days_to_next_statement}d)`
            : '—'}
        </span>
      </div>
      <div className="row">
        <span>Next due</span>
        <span className="v">
          {card.next_due_date
            ? `${formatDate(card.next_due_date)} (in ${card.days_to_next_due}d)`
            : '—'}
        </span>
      </div>
      <div className="row">
        <span>Last payment</span>
        <span className="v">
          {card.last_payment_date
            ? `${formatDate(card.last_payment_date)} · ${formatINR(card.last_payment_amount)}`
            : '—'}
        </span>
      </div>
      <div className="actions">
        <button className="btn small secondary" onClick={onEdit}>
          Edit
        </button>
        <button className="btn small danger" onClick={remove}>
          Delete
        </button>
      </div>
    </div>
  );
}
