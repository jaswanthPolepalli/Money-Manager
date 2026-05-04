import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { formatDate } from '../format.js';
import { toast } from '../components/Toast.jsx';

function isCashCard(c) {
  return (
    c &&
    c.name === 'Cash' &&
    (c.last4 == null || c.last4 === '') &&
    c.credit_limit_amount == null
  );
}

/**
 * "Show all cards" tab. Lists every (non-deleted) card. Clicking a row
 * expands an inline panel showing all known card details and a one-click
 * "Copy all info" button.
 */
export default function Cards() {
  const [cards, setCards] = useState(null);
  const [error, setError] = useState(null);
  const [openId, setOpenId] = useState(null);

  useEffect(() => {
    api.cards
      .list()
      .then((rows) => setCards((rows || []).filter((c) => !isCashCard(c))))
      .catch((e) => setError(e.message));
  }, []);

  if (error) return <div className="panel"><p className="error">{error}</p></div>;
  if (!cards) return <div className="panel"><p className="muted">Loading…</p></div>;

  return (
    <div className="panel">
      <h2>
        All cards
        <span className="muted">{cards.length} {cards.length === 1 ? 'card' : 'cards'}</span>
      </h2>
      {cards.length === 0 ? (
        <div className="empty">
          <div className="icon">💳</div>
          <div>No cards yet. Add one from the Dashboard.</div>
        </div>
      ) : (
        <ul className="card-list" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
          {cards.map((c) => (
            <li key={c.id} style={{ borderBottom: '1px solid var(--border, #2a2a2a)' }}>
              <button
                type="button"
                onClick={() => setOpenId((id) => (id === c.id ? null : c.id))}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  background: 'transparent',
                  border: 0,
                  padding: '12px 8px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  color: 'inherit',
                }}
              >
                <span style={{ fontSize: 20 }}>💳</span>
                <span style={{ flex: 1 }}>
                  <strong>{c.name}</strong>
                  {c.bank && <span className="muted"> · {c.bank}</span>}
                  {c.last4 && <span className="muted"> · ••{c.last4}</span>}
                </span>
                <span className="muted">{openId === c.id ? '▾' : '▸'}</span>
              </button>
              {openId === c.id && <CardDetails card={c} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CardDetails({ card }) {
  async function copyAll() {
    const lines = [
      `Card name: ${card.name}`,
      card.bank ? `Bank: ${card.bank}` : null,
      card.card_type ? `Type: ${card.card_type}` : null,
      card.network ? `Network: ${card.network}` : null,
      card.card_number ? `Card number: ${card.card_number}` : null,
      card.expiry ? `Expiry: ${card.expiry}` : null,
      card.cvv ? `CVV: ${card.cvv}` : null,
      card.next_statement_date ? `Next bill date: ${formatDate(card.next_statement_date)}` : null,
      card.next_due_date ? `Next due date: ${formatDate(card.next_due_date)}` : null,
    ].filter(Boolean);
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      toast({ message: 'Card details copied', placement: 'center', duration: 2000 });
    } catch (e) {
      toast({ message: 'Could not copy: ' + e.message, placement: 'center', duration: 3000 });
    }
  }

  return (
    <div
      style={{
        padding: '8px 8px 16px 40px',
        display: 'grid',
        gap: 6,
        fontSize: 14,
      }}
    >
      <Row label="Card name">{card.name}</Row>
      {card.bank && <Row label="Bank">{card.bank}</Row>}
      {card.card_type && <Row label="Type">{card.card_type}</Row>}
      {card.network && <Row label="Network">{card.network}</Row>}
      <Row label="Card number">
        {card.card_number ? formatPan(card.card_number) : <span className="muted">—</span>}
      </Row>
      <Row label="Expiry">
        {card.expiry || <span className="muted">—</span>}
      </Row>
      <Row label="CVV">{card.cvv || <span className="muted">—</span>}</Row>
      {card.next_statement_date && (
        <Row label="Next bill date">{formatDate(card.next_statement_date)}</Row>
      )}
      {card.next_due_date && (
        <Row label="Next due date">{formatDate(card.next_due_date)}</Row>
      )}

      <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
        <button type="button" className="btn" onClick={copyAll}>
          Copy all info
        </button>
      </div>
    </div>
  );
}

function Row({ label, children }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8 }}>
      <span className="muted">{label}</span>
      <span>{children}</span>
    </div>
  );
}

function formatPan(pan) {
  return String(pan).replace(/(.{4})/g, '$1 ').trim();
}
