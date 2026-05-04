import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { confirmDialog } from '../components/ConfirmDialog.jsx';

function shareUrl(token) {
  return `${window.location.origin}/app/index.html#share=${encodeURIComponent(token)}`;
}

export default function Share() {
  const [shares, setShares] = useState(null);
  const [error, setError] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [label, setLabel] = useState('');
  const [creating, setCreating] = useState(false);
  const [copiedId, setCopiedId] = useState(null);

  useEffect(() => {
    api.shares
      .list()
      .then(setShares)
      .catch((e) => setError(e.message));
  }, [refreshKey]);

  async function create(e) {
    e.preventDefault();
    setError(null);
    setCreating(true);
    try {
      const r = await api.shares.create(label.trim() || null);
      // Catalyst's zcql list is eventually consistent; insert the new
      // share into local state immediately so the user sees it.
      if (r && r.share) {
        setShares((prev) => [r.share, ...(prev || [])]);
      } else {
        setRefreshKey((k) => k + 1);
      }
      setLabel('');
    } catch (e2) {
      setError(e2.message);
    } finally {
      setCreating(false);
    }
  }

  async function revoke(id) {
    const ok = await confirmDialog({
      title: 'Revoke this share link?',
      message: 'Anyone with the URL will lose access immediately. This cannot be undone.',
      confirmLabel: 'Revoke link',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.shares.revoke(id);
      // Optimistically mark revoked locally so it disappears from the
      // active list without waiting for a re-fetch.
      setShares((prev) =>
        (prev || []).map((s) => (s.id === id ? { ...s, revoked: true } : s)),
      );
    } catch (e) {
      alert(e.message);
    }
  }

  async function copy(id, token) {
    try {
      await navigator.clipboard.writeText(shareUrl(token));
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch (e) {
      alert('Could not copy. Long-press to copy the link manually.');
    }
  }

  if (error) return <div className="panel"><p className="error">{error}</p></div>;
  if (!shares) return <div className="panel"><p className="muted">Loading…</p></div>;

  const active = shares.filter((s) => !s.revoked);

  return (
    <div>
      <div className="panel">
        <h2>Read-only share links</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Anyone with the link can view your cards, balances, and due dates.
          They cannot edit anything. Revoke a link any time to disable it.
        </p>
        <form onSubmit={create}>
          <div className="form-row">
            <label style={{ gridColumn: '1 / -1' }}>
              <span>Label (optional, e.g. "Spouse", "Accountant")</span>
              <input
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                maxLength={80}
              />
            </label>
          </div>
          <button className="btn" type="submit" disabled={creating}>
            {creating ? 'Creating…' : '+ New share link'}
          </button>
        </form>
      </div>

      <div className="panel">
        <h2>
          Active links
          <span className="muted">{active.length}</span>
        </h2>
        {active.length === 0 ? (
          <div className="empty">
            <div className="icon">🔗</div>
            <div>No active share links.</div>
            <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>
              Requires a <code>ShareTokens</code> table in Catalyst Data Store.
            </div>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Label</th>
                  <th>URL</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {active.map((s) => (
                  <tr key={s.id}>
                    <td>{s.label || <span className="muted">(no label)</span>}</td>
                    <td>
                      <code style={{ fontSize: 12, wordBreak: 'break-all' }}>
                        {shareUrl(s.token)}
                      </code>
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <button
                        className="btn small secondary"
                        onClick={() => copy(s.id, s.token)}
                      >
                        {copiedId === s.id ? '✓ Copied' : 'Copy'}
                      </button>{' '}
                      <button
                        className="btn small danger"
                        onClick={() => revoke(s.id)}
                      >
                        Revoke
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
