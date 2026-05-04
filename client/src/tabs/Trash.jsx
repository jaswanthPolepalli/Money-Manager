import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { formatINR, formatDate, cardLabel } from '../format.js';
import { toast } from '../components/Toast.jsx';
import { confirmDialog } from '../components/ConfirmDialog.jsx';

function relTime(iso) {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return '';
  const diff = Date.now() - t;
  const d = Math.floor(diff / 86400000);
  if (d <= 0) {
    const h = Math.floor(diff / 3600000);
    if (h <= 0) return 'just now';
    return `${h}h ago`;
  }
  if (d < 30) return `${d}d ago`;
  return formatDate(iso.slice(0, 10));
}

const RESTORE_INFO = {
  cards: {
    title: 'Restore this card?',
    message:
      'The card will reappear in Dashboard, Purchases, Payments and Reports. Any purchases and payments that were deleted together with this card will also be restored, so its outstanding balance and statement totals will return to their previous values.',
    label: 'Card',
  },
  purchases: {
    title: 'Restore this purchase?',
    message:
      'This purchase will reappear in the card\'s activity and statement. Card outstanding, monthly spend totals and Reports will be recalculated to include it.',
    label: 'Purchase',
  },
  payments: {
    title: 'Restore this payment?',
    message:
      'This payment will reappear against the card and reduce its outstanding balance. Statement and Reports totals will reflect it again.',
    label: 'Payment',
  },
  incomes: {
    title: 'Restore this income?',
    message:
      'The monthly income entry will reappear in Dashboard and Reports, changing your savings rate and net cash flow for that month.',
    label: 'Income',
  },
};

export default function Trash() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    api.trash
      .list()
      .then(setData)
      .catch((e) => setError(e.message));
  }, [refreshKey]);

  async function restore(kind, id) {
    const info = RESTORE_INFO[kind] || { title: 'Restore?', message: '', label: 'Item' };
    const ok = await confirmDialog({
      title: info.title,
      message: info.message,
      confirmLabel: 'Restore',
    });
    if (!ok) return;
    try {
      await api[kind].restore(id);
      setRefreshKey((k) => k + 1);
      toast({
        message: `${info.label} restored.`,
        placement: 'center',
        duration: 3000,
      });
    } catch (e) {
      toast({
        message: `Could not restore: ${e.message}`,
        placement: 'center',
        duration: 5000,
      });
    }
  }

  if (error) return <div className="panel"><p className="error">{error}</p></div>;
  if (!data) return <div className="panel"><p className="muted">Loading…</p></div>;

  const cards = data.cards || [];
  const purchases = data.purchases || [];
  const payments = data.payments || [];
  const incomes = data.incomes || [];
  const empty = !cards.length && !purchases.length && !payments.length && !incomes.length;

  // Build a lookup so we can show card names for purchases/payments.
  const allCardLabels = new Map();
  for (const c of cards) {
    allCardLabels.set(String(c.id), cardLabel(c) || c.name);
  }

  return (
    <div>
      <div className="panel">
        <h2>Trash</h2>
        <p className="muted" style={{ fontSize: 13 }}>
          Items you delete are kept here so you can restore them. Permanent purge happens after 30 days.
        </p>
        {empty && <p className="empty">Trash is empty.</p>}
      </div>

      {cards.length > 0 && (
        <div className="panel">
          <h2>Cards <span className="muted">({cards.length})</span></h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Card</th>
                  <th>Deleted</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {cards.map((c) => (
                  <tr key={c.id}>
                    <td><strong>{cardLabel(c) || c.name}</strong></td>
                    <td className="muted">{relTime(c.deleted_at)}</td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        className="btn small"
                        onClick={() => restore('cards', c.id)}
                      >
                        Restore
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted" style={{ fontSize: 12, marginTop: 6 }}>
            Restoring a card also restores the purchases & payments deleted with it.
          </p>
        </div>
      )}

      {purchases.length > 0 && (
        <div className="panel">
          <h2>Purchases <span className="muted">({purchases.length})</span></h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Card</th>
                  <th>Description</th>
                  <th style={{ textAlign: 'right' }}>Amount</th>
                  <th>Deleted</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {purchases.map((p) => (
                  <tr key={p.id}>
                    <td>{formatDate(p.purchased_on)}</td>
                    <td>{allCardLabels.get(String(p.card_id)) || `Card #${p.card_id}`}</td>
                    <td>{p.description || '—'}</td>
                    <td style={{ textAlign: 'right' }}>{formatINR(p.amount)}</td>
                    <td className="muted">{relTime(p.deleted_at)}</td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        className="btn small"
                        onClick={() => restore('purchases', p.id)}
                      >
                        Restore
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {payments.length > 0 && (
        <div className="panel">
          <h2>Payments <span className="muted">({payments.length})</span></h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Card</th>
                  <th style={{ textAlign: 'right' }}>Amount</th>
                  <th>Note</th>
                  <th>Deleted</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td>{formatDate(p.paid_on)}</td>
                    <td>{allCardLabels.get(String(p.card_id)) || `Card #${p.card_id}`}</td>
                    <td style={{ textAlign: 'right' }}>{formatINR(p.amount)}</td>
                    <td>{p.note || '—'}</td>
                    <td className="muted">{relTime(p.deleted_at)}</td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        className="btn small"
                        onClick={() => restore('payments', p.id)}
                      >
                        Restore
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {incomes.length > 0 && (
        <div className="panel">
          <h2>Incomes <span className="muted">({incomes.length})</span></h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Month</th>
                  <th style={{ textAlign: 'right' }}>Amount</th>
                  <th>Note</th>
                  <th>Deleted</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {incomes.map((i) => (
                  <tr key={i.id}>
                    <td>{i.ym}</td>
                    <td style={{ textAlign: 'right' }}>{formatINR(i.amount)}</td>
                    <td>{i.note || '—'}</td>
                    <td className="muted">{relTime(i.deleted_at)}</td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        className="btn small"
                        onClick={() => restore('incomes', i.id)}
                      >
                        Restore
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
