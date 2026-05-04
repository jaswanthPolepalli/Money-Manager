import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import {
  formatINR,
  formatDate,
  rupeesToPaise,
  todayISO,
  cardLabel,
} from '../format.js';
import { confirmDialog } from '../components/ConfirmDialog.jsx';
import { toast } from '../components/Toast.jsx';

function isCashCard(c) {
  return (
    c &&
    c.name === 'Cash' &&
    (c.last4 == null || c.last4 === '') &&
    c.credit_limit_amount == null
  );
}

const CASH_VALUE = '__cash__';

const COLORS = [
  '#818cf8',
  '#f59e0b',
  '#f43f5e',
  '#22d3ee',
  '#a78bfa',
  '#fbbf24',
  '#fb7185',
  '#4ade80',
  '#60a5fa',
  '#e879f9',
  '#fcd34d',
];

const UNTAGGED = '(untagged)';

export default function Home() {
  const [cards, setCards] = useState([]);
  const [purchases, setPurchases] = useState(null);
  const [incomes, setIncomes] = useState([]);
  const [error, setError] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [showAdd, setShowAdd] = useState(false);
  const [showAddIncome, setShowAddIncome] = useState(false);

  useEffect(() => {
    api.cards.list().then(setCards).catch((e) => setError(e.message));
    api.purchases
      .list()
      .then(setPurchases)
      .catch((e) => setError(e.message));
    api.incomes.list().then(setIncomes).catch(() => setIncomes([]));
  }, [refreshKey]);

  const monthInfo = useMemo(() => {
    const today = todayISO();
    const ym = today.slice(0, 7); // YYYY-MM
    const inMonth = (purchases || []).filter((p) =>
      String(p.purchased_on || '').startsWith(ym),
    );
    const total = inMonth.reduce((s, p) => s + (p.amount || 0), 0);
    // Group by tag (purchases with multiple tags contribute to each tag's
    // share proportionally; untagged purchases land in "(untagged)").
    const byTag = new Map();
    for (const p of inMonth) {
      const tags = p.tags && p.tags.length ? p.tags : [UNTAGGED];
      const share = (p.amount || 0) / tags.length;
      for (const t of tags) {
        byTag.set(t, (byTag.get(t) || 0) + share);
      }
    }
    const slices = Array.from(byTag.entries())
      .map(([tag, amount]) => ({ tag, amount: Math.round(amount) }))
      .sort((a, b) => b.amount - a.amount);
    const sortedTxns = inMonth
      .slice()
      .sort((a, b) =>
        (b.purchased_on || '').localeCompare(a.purchased_on || '') ||
        (b.created_time || '').localeCompare(a.created_time || ''),
      );
    return { ym, total, slices, transactions: sortedTxns };
  }, [purchases]);

  const monthIncome = useMemo(() => {
    const ym = monthInfo.ym;
    return (incomes || [])
      .filter((i) => i.ym === ym)
      .reduce((s, i) => s + (i.amount || 0), 0);
  }, [incomes, monthInfo.ym]);
  const net = monthIncome - monthInfo.total;

  const cardName = (id) => {
    const c = cards.find((c) => c.id === String(id));
    if (!c) return `Card #${id}`;
    if (isCashCard(c)) return 'Cash';
    return cardLabel(c) || c.name;
  };

  async function removePurchase(id) {
    const ok = await confirmDialog({
      title: 'Move purchase to trash?',
      message: 'You can restore it from the Trash tab within 30 days.',
      confirmLabel: 'Move to trash',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.purchases.remove(id);
      setRefreshKey((k) => k + 1);
      toast({
        message: 'Purchase moved to trash.',
        action: 'Undo',
        onAction: async () => {
          try {
            await api.purchases.restore(id);
            setRefreshKey((k) => k + 1);
          } catch (e) {
            toast({ message: e.message });
          }
        },
      });
    } catch (e) {
      toast({ message: e.message });
    }
  }

  if (error) return <div className="panel"><p className="error">{error}</p></div>;
  if (!purchases) return <div className="panel"><p className="muted">Loading…</p></div>;

  const monthLabel = new Date(monthInfo.ym + '-01').toLocaleString('en-IN', {
    month: 'long',
    year: 'numeric',
  });

  return (
    <div>
      <div className="total" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div className="label">{monthLabel} spending</div>
          <div className="v">{formatINR(monthInfo.total)}</div>
        </div>
        <div>
          <div className="label">Income</div>
          <div className="v">{formatINR(monthIncome)}</div>
        </div>
        <div>
          <div className="label">Net</div>
          <div className="v" style={{ color: net < 0 ? 'var(--danger, #f43f5e)' : undefined }}>
            {formatINR(net)}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn" onClick={() => setShowAdd(true)} aria-label="Add purchase">
            + Add purchase
          </button>
          <button
            className="btn secondary"
            onClick={() => setShowAddIncome(true)}
            aria-label="Add income"
          >
            + Add income
          </button>
        </div>
      </div>

      <div className="panel">
        <h2>
          By tag
          <span className="muted">
            {monthInfo.slices.length} {monthInfo.slices.length === 1 ? 'tag' : 'tags'}
          </span>
        </h2>
        {monthInfo.total === 0 ? (
          <div className="empty">
            <div className="icon">📊</div>
            <div>No purchases yet this month.</div>
          </div>
        ) : (
          <PieChart data={monthInfo.slices} />
        )}
      </div>

      <div className="panel">
        <h2>
          This month's purchases
          <span className="muted">
            {monthInfo.transactions.length}{' '}
            {monthInfo.transactions.length === 1 ? 'entry' : 'entries'}
          </span>
        </h2>
        {monthInfo.transactions.length === 0 ? (
          <div className="empty">
            <div className="icon">🧾</div>
            <div>No transactions this month.</div>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Card</th>
                  <th>Description</th>
                  <th>Tags</th>
                  <th style={{ textAlign: 'right' }}>Amount</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {monthInfo.transactions.map((p) => (
                  <tr key={p.id}>
                    <td>{formatDate(p.purchased_on)}</td>
                    <td>{cardName(p.card_id)}</td>
                    <td>{p.description || <span className="muted">—</span>}</td>
                    <td>
                      {(p.tags || []).length === 0 ? (
                        <span className="muted">—</span>
                      ) : (
                        <span style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                          {p.tags.map((t) => (
                            <span key={t} className="badge indigo">{t}</span>
                          ))}
                        </span>
                      )}
                    </td>
                    <td style={{ textAlign: 'right' }}>{formatINR(p.amount)}</td>
                    <td>
                      <button
                        type="button"
                        className="btn small ghost"
                        onClick={() => removePurchase(p.id)}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showAdd && (
        <AddPurchaseModal
          cards={cards}
          purchases={purchases}
          onClose={() => setShowAdd(false)}
          onSaved={() => {
            setShowAdd(false);
            setRefreshKey((k) => k + 1);
          }}
        />
      )}

      {showAddIncome && (
        <AddIncomeModal
          defaultYm={monthInfo.ym}
          onClose={() => setShowAddIncome(false)}
          onSaved={() => {
            setShowAddIncome(false);
            setRefreshKey((k) => k + 1);
          }}
        />
      )}

      <button
        type="button"
        className="fab"
        aria-label="Add purchase"
        title="Add purchase"
        onClick={() => setShowAdd(true)}
      >
        +
      </button>
    </div>
  );
}

function AddPurchaseModal({ cards, purchases, onClose, onSaved }) {
  const realCards = cards.filter((c) => !isCashCard(c));
  const allTags = useMemo(() => {
    const s = new Set();
    for (const p of purchases || []) for (const t of p.tags || []) s.add(t);
    return Array.from(s).sort();
  }, [purchases]);
  const [form, setForm] = useState({
    card_id: '',
    amount: '',
    purchased_on: todayISO(),
    description: '',
    tags: '',
  });
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError(null);
    if (!form.card_id) return setError('Select a card or "Cash"');
    const paise = rupeesToPaise(form.amount);
    if (!Number.isFinite(paise) || paise <= 0) return setError('Enter a valid amount');
    const tags = form.tags.split(',').map((t) => t.trim()).filter(Boolean);
    const isCash = form.card_id === CASH_VALUE;
    const payload = {
      amount: paise,
      purchased_on: form.purchased_on,
      description: form.description || null,
      tags,
    };
    if (isCash) payload.is_cash = true;
    else payload.card_id = form.card_id;
    setSubmitting(true);
    try {
      await api.purchases.create(payload);
      onSaved();
    } catch (e2) {
      setError(e2.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="modal">
        <h2>Add a purchase</h2>
        <form onSubmit={submit}>
          <div className="form-row">
            <label>
              <span>Card</span>
              <select
                value={form.card_id}
                onChange={(e) => setForm({ ...form, card_id: e.target.value })}
              >
                <option value="">Select…</option>
                <option value={CASH_VALUE}>💵 Cash</option>
                {realCards.map((c) => (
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
                value={form.purchased_on}
                onChange={(e) => setForm({ ...form, purchased_on: e.target.value })}
              />
            </label>
            <label>
              <span>Description</span>
              <input
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </label>
            <label style={{ gridColumn: '1 / -1' }}>
              <span>Tags (comma-separated)</span>
              <input
                value={form.tags}
                list="home-tag-suggestions"
                onChange={(e) => setForm({ ...form, tags: e.target.value })}
              />
              <datalist id="home-tag-suggestions">
                {allTags.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </label>
          </div>
          {error && <p className="error">{error}</p>}
          <div className="form-actions">
            <button className="btn" type="submit" disabled={submitting}>
              {submitting ? 'Saving…' : 'Add purchase'}
            </button>
            <button
              type="button"
              className="btn secondary"
              onClick={onClose}
              disabled={submitting}
            >
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function AddIncomeModal({ defaultYm, onClose, onSaved }) {
  const [form, setForm] = useState({
    ym: defaultYm,
    amount: '',
    note: '',
  });
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError(null);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(form.ym))
      return setError('Month must be yyyy-mm');
    const paise = rupeesToPaise(form.amount);
    if (!Number.isFinite(paise) || paise <= 0) return setError('Enter a valid amount');
    setSubmitting(true);
    try {
      await api.incomes.create({
        ym: form.ym,
        amount: paise,
        note: form.note || null,
      });
      onSaved();
    } catch (e2) {
      setError(e2.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="modal">
        <h2>Add income</h2>
        <form onSubmit={submit}>
          <div className="form-row">
            <label>
              <span>Month</span>
              <input
                type="month"
                value={form.ym}
                onChange={(e) => setForm({ ...form, ym: e.target.value })}
              />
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
            <label style={{ gridColumn: '1 / -1' }}>
              <span>Note</span>
              <input
                value={form.note}
                onChange={(e) => setForm({ ...form, note: e.target.value })}
              />
            </label>
          </div>
          {error && <p className="error">{error}</p>}
          <div className="form-actions">
            <button className="btn" type="submit" disabled={submitting}>
              {submitting ? 'Saving…' : 'Add income'}
            </button>
            <button
              type="button"
              className="btn secondary"
              onClick={onClose}
              disabled={submitting}
            >
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function PieChart({ data, size = 220 }) {
  const total = data.reduce((s, d) => s + d.amount, 0);
  if (!total) return <p className="empty">No data.</p>;
  const r = size / 2 - 4;
  const cx = size / 2;
  const cy = size / 2;
  let cumulative = 0;
  const slices = data.map((d, i) => {
    const fraction = d.amount / total;
    const start = cumulative;
    cumulative += fraction;
    const a0 = start * 2 * Math.PI - Math.PI / 2;
    const a1 = cumulative * 2 * Math.PI - Math.PI / 2;
    const x0 = cx + r * Math.cos(a0);
    const y0 = cy + r * Math.sin(a0);
    const x1 = cx + r * Math.cos(a1);
    const y1 = cy + r * Math.sin(a1);
    const large = fraction > 0.5 ? 1 : 0;
    const path =
      fraction >= 0.999
        ? `M ${cx - r} ${cy} a ${r} ${r} 0 1 0 ${r * 2} 0 a ${r} ${r} 0 1 0 ${-r * 2} 0`
        : `M ${cx} ${cy} L ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1} Z`;
    return { path, color: COLORS[i % COLORS.length], item: d, fraction };
  });
  return (
    <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {slices.map((s, i) => (
          <path key={i} d={s.path} fill={s.color} stroke="var(--panel)" strokeWidth="1" />
        ))}
        <circle cx={cx} cy={cy} r={r * 0.55} fill="var(--panel)" />
        <text x={cx} y={cy - 4} textAnchor="middle" fontSize="11" fill="var(--muted)">
          Total
        </text>
        <text
          x={cx}
          y={cy + 14}
          textAnchor="middle"
          fontSize="14"
          fontWeight="700"
          fill="var(--text)"
        >
          {formatINR(total)}
        </text>
      </svg>
      <div style={{ flex: 1, minWidth: 200 }}>
        {slices.map((s, i) => (
          <div
            key={i}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '4px 0',
              fontSize: 13,
            }}
          >
            <span
              style={{
                width: 12,
                height: 12,
                borderRadius: 3,
                background: s.color,
                flexShrink: 0,
              }}
            />
            <span style={{ flex: 1 }}>{s.item.tag}</span>
            <span className="muted">{Math.round(s.fraction * 100)}%</span>
            <span style={{ minWidth: 90, textAlign: 'right' }}>
              {formatINR(s.item.amount)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
