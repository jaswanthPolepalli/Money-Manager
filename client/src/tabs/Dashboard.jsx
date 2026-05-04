import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { formatINR, formatDate, cardLabel } from '../format.js';
import CardForm from '../components/CardForm.jsx';
import { confirmDialog } from '../components/ConfirmDialog.jsx';
import { toast } from '../components/Toast.jsx';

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

  const realCards = cards.filter((c) => c.card_type === 'credit');
  const totalPending = realCards.reduce((s, c) => s + (c.pending_amount || 0), 0);

  // Cards with pending balance, sorted by next due date ascending (soonest first).
  const pendingDue = realCards
    .filter((c) => (c.pending_amount || 0) > 0)
    .slice()
    .sort((a, b) => {
      const ad = a.next_due_date || '9999-12-31';
      const bd = b.next_due_date || '9999-12-31';
      if (ad !== bd) return ad < bd ? -1 : 1;
      return (b.pending_amount || 0) - (a.pending_amount || 0);
    });

  return (
    <div>
      <div className="total">
        <div>
          <div className="label">Total pending across credit cards</div>
          <div className="v">{formatINR(totalPending)}</div>
        </div>
        <button className="btn" onClick={() => setEditing('new')}>
          + Add card
        </button>
      </div>

      {pendingDue.length > 0 && (
        <div className="panel">
          <h2>
            Pending payments
            <span className="muted">
              {pendingDue.length} card{pendingDue.length === 1 ? '' : 's'} · sorted by due date
            </span>
          </h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Card</th>
                  <th style={{ textAlign: 'right' }}>Pending</th>
                  <th>Due</th>
                  <th>Statement</th>
                </tr>
              </thead>
              <tbody>
                {pendingDue.map((c) => {
                  const overdueSoon =
                    c.days_to_next_due != null && c.days_to_next_due <= 7;
                  return (
                    <tr key={c.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{cardLabel(c) || c.name}</div>
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 600 }}>
                        {formatINR(c.pending_amount)}
                      </td>
                      <td>
                        {c.next_due_date ? (
                          <>
                            {formatDate(c.next_due_date)}{' '}
                            <span
                              className={overdueSoon ? 'badge red' : 'muted'}
                              style={{ fontSize: 12 }}
                            >
                              in {c.days_to_next_due}d
                            </span>
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="muted" style={{ fontSize: 13 }}>
                        {c.next_statement_date
                          ? `${formatDate(c.next_statement_date)} (${c.days_to_next_statement}d)`
                          : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {realCards.length === 0 ? (
        <div className="panel empty">
          <div className="icon">💳</div>
          <div>No credit cards yet. Add one to start tracking pending balances and due dates.</div>
        </div>
      ) : (
        <div className="grid">
          {realCards.map((c) => (
            <CardTile key={c.id} card={c} onEdit={() => setEditing(c)} onChanged={refresh} />
          ))}
        </div>
      )}

      {editing && (
        <CardForm
          initial={editing === 'new' ? null : editing}
          cards={cards}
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
    const ok = await confirmDialog({
      title: 'Move card to trash?',
      message: `“${card.name}” and its purchases & payments will be moved to Trash. You can restore them within 30 days.`,
      confirmLabel: 'Move to trash',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.cards.remove(card.id);
      onChanged();
      toast({
        message: `Card “${card.name}” moved to trash.`,
        action: 'Undo',
        onAction: async () => {
          try {
            await api.cards.restore(card.id);
            onChanged();
          } catch (e) {
            alert(e.message);
          }
        },
      });
    } catch (e) {
      alert(e.message);
    }
  }
  return (
    <div className="card-tile">
      <div className="head">
        <div>
          <div className="name">{cardLabel(card) || card.name}</div>
        </div>
      </div>
      <div className="muted pending-label">Pending</div>
      <div className={`pending ${card.pending_amount === 0 ? 'zero' : ''}`}>{formatINR(card.pending_amount)}</div>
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
