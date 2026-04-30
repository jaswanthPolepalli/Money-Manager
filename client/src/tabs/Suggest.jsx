import { useState } from 'react';
import { api } from '../api.js';
import { formatINR, formatDate, rupeesToPaise, todayISO } from '../format.js';

export default function Suggest() {
  const [amount, setAmount] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [logging, setLogging] = useState(null); // suggestion being logged

  async function go(e) {
    e.preventDefault();
    setError(null);
    setResult(null);
    const paise = rupeesToPaise(amount);
    if (!Number.isFinite(paise) || paise <= 0) {
      setError('Enter a valid amount in rupees, e.g. 4500.50');
      return;
    }
    setLoading(true);
    try {
      const r = await api.suggest(paise);
      setResult(r);
    } catch (e2) {
      setError(e2.message);
    } finally {
      setLoading(false);
    }
  }

  async function logPurchase(s) {
    const paise = rupeesToPaise(amount);
    const description = prompt('Description (optional)?', '');
    setLogging(s.card_id);
    try {
      await api.purchases.create({
        card_id: s.card_id,
        amount: paise,
        purchased_on: todayISO(),
        description: description || '',
      });
      alert(`Logged ${formatINR(paise)} on ${s.name}.`);
    } catch (e) {
      alert(e.message);
    } finally {
      setLogging(null);
    }
  }

  return (
    <div>
      <div className="panel">
        <h2>Find best card for a new purchase</h2>
        <form className="form-row" onSubmit={go}>
          <label>
            <span>Amount (₹)</span>
            <input
              type="text"
              inputMode="decimal"
              placeholder="e.g. 4500"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          <div style={{ alignSelf: 'end' }}>
            <button className="btn" type="submit" disabled={loading}>
              {loading ? 'Suggesting…' : 'Suggest card'}
            </button>
          </div>
        </form>
        {error && <p className="error">{error}</p>}
      </div>

      {result && (
        <div className="panel">
          <h2>Best cards for {formatINR(result.amount)}</h2>
          {result.suggestions.length === 0 && (
            <p className="muted">No cards yet. Add one in the Dashboard tab.</p>
          )}
          {result.suggestions.map((s, idx) => (
            <div key={s.card_id} className="suggestion">
              <div>
                <div>
                  <strong>
                    #{idx + 1} {s.name}
                  </strong>{' '}
                  {s.last4 && <span className="muted">·••• {s.last4}</span>}
                </div>
                <div className="muted" style={{ fontSize: 13 }}>
                  Statement on {formatDate(s.next_statement_date)} (
                  <strong>{s.interest_free_days} days interest-free</strong>) · Due{' '}
                  {formatDate(s.next_due_date)}
                </div>
                <div style={{ marginTop: 6 }}>
                  <span className={`badge ${idx === 0 ? 'green' : 'amber'}`}>
                    {idx === 0 ? 'Best pick' : 'Alternative'}
                  </span>{' '}
                  {s.over_limit && (
                    <span className="badge red">Exceeds available limit</span>
                  )}
                </div>
              </div>
              <button
                className="btn small"
                disabled={logging === s.card_id}
                onClick={() => logPurchase(s)}
              >
                {logging === s.card_id ? '…' : 'Log purchase'}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
