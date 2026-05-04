import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { formatDate } from '../format.js';

export default function Activity() {
  const [logs, setLogs] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    api.audit
      .list(200)
      .then(setLogs)
      .catch((e) => setError(e.message));
  }, []);

  if (error) return <div className="panel"><p className="error">{error}</p></div>;
  if (!logs) return <div className="panel"><p className="muted">Loading…</p></div>;

  return (
    <div className="panel">
      <h2>
        Activity log
        <span className="muted">{logs.length} {logs.length === 1 ? 'entry' : 'entries'}</span>
      </h2>
      {logs.length === 0 ? (
        <div className="empty">
          <div className="icon">📜</div>
          <div>No activity yet.</div>
          <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>
            Audit logging requires an <code>AuditLogs</code> table in Catalyst Data Store.
          </div>
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th>Action</th>
                <th>Entity</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id}>
                  <td>{l.created_time ? formatDateTime(l.created_time) : '—'}</td>
                  <td>
                    <span className={`badge ${actionColor(l.action)}`}>{l.action}</span>
                  </td>
                  <td>
                    {l.entity}
                    {l.entity_id && <span className="muted"> · {l.entity_id.slice(-6)}</span>}
                  </td>
                  <td className="muted" style={{ fontSize: 12 }}>{l.details || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function actionColor(a) {
  if (a.endsWith('.delete')) return 'red';
  if (a.endsWith('.create')) return 'green';
  if (a.endsWith('.update')) return 'amber';
  return 'indigo';
}

function formatDateTime(s) {
  try {
    const d = new Date(s);
    return d.toLocaleString('en-IN', {
      day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
    });
  } catch {
    return s;
  }
}
