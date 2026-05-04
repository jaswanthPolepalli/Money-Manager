import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { confirmDialog } from '../components/ConfirmDialog.jsx';
import { toast } from '../components/Toast.jsx';
import { formatINR, formatDate, todayISO, cardLabel, rupeesToPaise } from '../format.js';
import { parseBankSms, parseMany } from '../lib/sms-parser.js';

// 30 days back is enough for an "initial scan".
const HISTORY_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

// Returns { sinceMs, label } for the given preset key.
function rangeFor(preset, custom) {
  const now = new Date();
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  switch (preset) {
    case 'today':
      return { sinceMs: startOfDay(now), label: 'today' };
    case 'week': {
      // Monday start of week, IST-ish.
      const d = new Date(now);
      const dow = (d.getDay() + 6) % 7; // 0=Mon
      d.setDate(d.getDate() - dow);
      return { sinceMs: startOfDay(d), label: 'this week' };
    }
    case 'month':
      return {
        sinceMs: new Date(now.getFullYear(), now.getMonth(), 1).getTime(),
        label: 'this month',
      };
    case '30d':
      return { sinceMs: Date.now() - HISTORY_WINDOW_MS, label: 'last 30 days' };
    case '90d':
      return { sinceMs: Date.now() - 90 * 24 * 60 * 60 * 1000, label: 'last 90 days' };
    case 'custom': {
      const sinceMs = custom && custom.from ? new Date(custom.from + 'T00:00:00').getTime() : 0;
      const untilMs = custom && custom.to ? new Date(custom.to + 'T23:59:59').getTime() : Date.now();
      return { sinceMs, untilMs, label: `${custom.from || '…'} → ${custom.to || 'today'}` };
    }
    default:
      return { sinceMs: Date.now() - HISTORY_WINDOW_MS, label: 'last 30 days' };
  }
}

function isNative() {
  return !!(typeof window !== 'undefined' && window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
}

function smsReader() {
  if (!isNative()) return null;
  const plugins = window.Capacitor && window.Capacitor.Plugins;
  return (plugins && plugins.SmsReader) || null;
}

function sortDraftsNewestFirst(rows) {
  return [...rows].sort((a, b) => {
    const av = a.occurred_on || a.created_time || '';
    const bv = b.occurred_on || b.created_time || '';
    return bv.localeCompare(av);
  });
}

function cameFromImportDeepLink() {
  if (typeof window === 'undefined') return false;
  if (/[?&]tab=import\b/.test(window.location.search)) return true;
  if (/\bopen=import\b/.test(window.location.hash || '')) return true;
  try {
    if (localStorage.getItem('mm_pending_scan') === '1') return true;
  } catch (_e) { /* noop */ }
  return false;
}

function clearPendingScan() {
  try { localStorage.removeItem('mm_pending_scan'); } catch (_e) { /* noop */ }
}

export default function Import() {
  const [cards, setCards] = useState([]);
  const [drafts, setDrafts] = useState([]);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [listening, setListening] = useState(false);
  const [bgEnabled, setBgEnabled] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [expanded, setExpanded] = useState(() => new Set());
  const [rangePreset, setRangePreset] = useState('30d');
  const [customRange, setCustomRange] = useState({ from: '', to: '' });
  const listenerRef = useRef(null);
  const autoScannedRef = useRef(false);

  const native = useMemo(() => isNative(), []);

  useEffect(() => {
    api.cards.list().then(setCards).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    setLoading(true);
    api.drafts
      .list()
      .then((rows) => setDrafts(sortDraftsNewestFirst(rows || [])))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [refreshKey]);

  // Read background detection state on mount.
  useEffect(() => {
    if (!native) return;
    const reader = smsReader();
    if (!reader || !reader.getBackgroundDetection) return;
    reader.getBackgroundDetection()
      .then((res) => setBgEnabled(!!(res && res.enabled)))
      .catch(() => { /* noop */ });
  }, [native]);

  // Auto-match a card by last4 if the user has exactly one matching card.
  function matchCardId(last4) {
    if (!last4) return null;
    const matches = cards.filter((c) => c.last4 === last4);
    return matches.length === 1 ? matches[0].id : null;
  }

  async function uploadDrafts(parsed) {
    if (!parsed.length) {
      toast({ message: 'No new transactions found.' });
      return;
    }
    const enriched = parsed.map((d) => ({
      ...d,
      card_id: matchCardId(d.last4),
    }));
    try {
      const res = await api.drafts.bulkCreate(enriched);
      const created = (res && res.created && res.created.length) || 0;
      const skipped = (res && res.skipped && res.skipped.length) || 0;
      toast({
        message: `Imported ${created} new draft${created === 1 ? '' : 's'}${skipped ? ` (${skipped} skipped)` : ''}.`,
      });
      setRefreshKey((k) => k + 1);
    } catch (e) {
      setError(e.message);
    }
  }

  async function ensureSmsPermission(reader) {
    try {
      const res = await reader.requestPermission();
      if (res && res.granted) return true;
      setError('SMS permission denied. Enable it in Settings → Apps → Money Manager → Permissions → SMS.');
      return false;
    } catch (e) {
      setError(`Permission request failed: ${e.message || e}`);
      return false;
    }
  }

  async function ensureNotificationPermission(reader) {
    if (!reader || !reader.requestNotificationPermission) return true;
    try {
      const res = await reader.requestNotificationPermission();
      return !!(res && res.granted);
    } catch (_e) {
      return false;
    }
  }

  async function scanHistory() {
    const reader = smsReader();
    if (!reader) {
      setError('SMS reader is only available in the Android app.');
      return;
    }
    setScanning(true);
    setError(null);
    try {
      if (!(await ensureSmsPermission(reader))) return;
      const range = rangeFor(rangePreset, customRange);
      if (rangePreset === 'custom' && (!customRange.from || !range.sinceMs)) {
        setError('Pick a “from” date for the custom range.');
        return;
      }
      const result = await reader.readHistory({ sinceMs: range.sinceMs });
      let messages = (result && result.messages) || [];
      // Native plugin only honours sinceMs; clip the upper bound here.
      if (range.untilMs && range.untilMs < Date.now()) {
        messages = messages.filter((m) => Number(m.date || 0) <= range.untilMs);
      }
      const parsed = parseMany(messages);
      await uploadDrafts(parsed);
    } catch (e) {
      setError(e.message || String(e));
    } finally {
      setScanning(false);
    }
  }

  // If launched via the notification deep link, run a quick scan automatically.
  useEffect(() => {
    if (!native) return;

    function maybeAutoScan() {
      if (autoScannedRef.current) return;
      if (!cameFromImportDeepLink()) return;
      autoScannedRef.current = true;
      clearPendingScan();
      setTimeout(() => { scanHistory(); }, 100);
    }

    maybeAutoScan();
    function onDeepLink() {
      // The deep-link handler in App.jsx sets the localStorage flag before
      // dispatching this event, so re-running the same check is enough.
      autoScannedRef.current = false;
      maybeAutoScan();
    }
    window.addEventListener('mm:import-deeplink', onDeepLink);
    return () => window.removeEventListener('mm:import-deeplink', onDeepLink);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [native]);

  async function toggleListener() {
    const reader = smsReader();
    if (!reader) {
      setError('SMS reader is only available in the Android app.');
      return;
    }
    if (listening) {
      try {
        await reader.stopListening();
        if (listenerRef.current && listenerRef.current.remove) {
          listenerRef.current.remove();
        }
      } catch (_e) { /* noop */ }
      listenerRef.current = null;
      setListening(false);
      return;
    }
    try {
      if (!(await ensureSmsPermission(reader))) return;
      await reader.startListening();
      const handle = reader.addListener('smsReceived', async (evt) => {
        const draft = parseBankSms(evt && evt.body, {
          sender: evt && evt.address,
          receivedAt: evt && evt.date,
        });
        if (!draft) return;
        await uploadDrafts([draft]);
      });
      listenerRef.current = handle;
      setListening(true);
    } catch (e) {
      setError(e.message || String(e));
    }
  }

  async function toggleBackground() {
    const reader = smsReader();
    if (!reader || !reader.setBackgroundDetection) {
      setError('Background detection requires the latest Android app.');
      return;
    }
    setError(null);
    if (bgEnabled) {
      try {
        await reader.setBackgroundDetection({ enabled: false });
        setBgEnabled(false);
      } catch (e) {
        setError(e.message || String(e));
      }
      return;
    }
    if (!(await ensureSmsPermission(reader))) return;
    await ensureNotificationPermission(reader);
    try {
      await reader.setBackgroundDetection({ enabled: true });
      setBgEnabled(true);
      toast({ message: 'Background detection enabled.' });
    } catch (e) {
      setError(e.message || String(e));
    }
  }

  async function postTestNotification() {
    const reader = smsReader();
    if (!reader || !reader.testNotification) return;
    await ensureNotificationPermission(reader);
    try {
      await reader.testNotification();
      toast({ message: 'Posted a test notification — pull down the status bar.' });
    } catch (e) {
      setError(e.message || String(e));
    }
  }

  // Cleanup listener on unmount.
  useEffect(() => {
    return () => {
      const reader = smsReader();
      try {
        if (reader && listenerRef.current && listenerRef.current.remove) {
          listenerRef.current.remove();
          if (reader.stopListening) reader.stopListening();
        }
      } catch (_e) { /* noop */ }
    };
  }, []);

  async function importPasted() {
    const lines = pasteText
      .split(/\n{2,}|\n---+\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!lines.length) return;
    const parsed = lines.map((t) => parseBankSms(t)).filter(Boolean);
    await uploadDrafts(parsed);
    setPasteText('');
  }

  async function saveDraft(d) {
    const overrides = {
      card_id: d.card_id || null,
      amount: d.amount,
      merchant: d.merchant,
      occurred_on: d.occurred_on || todayISO(),
      tags: d.tags || [],
      description: d.description || null,
    };
    if (!overrides.card_id) {
      setError('Pick a card before saving.');
      return;
    }
    if (!Number.isFinite(overrides.amount) || overrides.amount <= 0) {
      setError('Enter a valid amount.');
      return;
    }
    try {
      await api.drafts.save(d.id, overrides);
      toast({ message: 'Saved as purchase.' });
      setRefreshKey((k) => k + 1);
    } catch (e) {
      setError(e.message);
    }
  }

  async function dismissDraft(d) {
    const ok = await confirmDialog({
      title: 'Dismiss draft?',
      message: 'This SMS will not be re-imported.',
      confirmLabel: 'Dismiss',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.drafts.remove(d.id);
      setRefreshKey((k) => k + 1);
    } catch (e) {
      setError(e.message);
    }
  }

  async function clearAllDrafts() {
    if (!drafts.length) return;
    const ok = await confirmDialog({
      title: `Clear all ${drafts.length} drafts?`,
      message: 'All pending drafts will be dismissed. This cannot be undone, but the original SMS messages remain on your phone.',
      confirmLabel: 'Clear all',
      danger: true,
    });
    if (!ok) return;
    try {
      const res = await api.drafts.clearAll();
      toast({ message: `Cleared ${(res && res.removed) || 0} drafts.` });
      setExpanded(new Set());
      setRefreshKey((k) => k + 1);
    } catch (e) {
      setError(e.message);
    }
  }

  function expandAll() {
    setExpanded(new Set(drafts.map((d) => d.id)));
  }
  function collapseAll() {
    setExpanded(new Set());
  }

  function patchDraft(id, patch) {
    setDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  }

  function toggleExpanded(id) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <section>
      <header className="section-head">
        <h2>Import</h2>
        <p className="muted">
          {native
            ? 'Auto-detect bank SMS and turn them into purchases. Newest first.'
            : 'Paste a bank SMS below to convert it into a purchase. Install the Android app to read SMS automatically.'}
        </p>
      </header>

      {error && <div className="error" style={{ marginBottom: 12 }}>{error}</div>}

      {native ? (
        <>
          <div
            style={{
              display: 'grid',
              gap: 8,
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              marginBottom: 8,
            }}
          >
            <button onClick={scanHistory} disabled={scanning}>
              {scanning ? 'Scanning…' : `Scan ${rangeFor(rangePreset, customRange).label}`}
            </button>
            <button onClick={toggleListener}>
              {listening ? 'Stop foreground listen' : 'Listen while open'}
            </button>
            <button
              onClick={toggleBackground}
              style={bgEnabled ? { background: '#16a34a', color: '#fff' } : undefined}
            >
              {bgEnabled ? '✓ Background ON' : 'Enable background detection'}
            </button>
          </div>
          <div
            className="row"
            style={{ gap: 6, flexWrap: 'wrap', marginBottom: 16, alignItems: 'center' }}
          >
            <span className="muted" style={{ fontSize: 12 }}>Scan range:</span>
            {[
              ['today', 'Today'],
              ['week', 'This week'],
              ['month', 'This month'],
              ['30d', '30 days'],
              ['90d', '90 days'],
              ['custom', 'Custom…'],
            ].map(([key, label]) => (
              <button
                key={key}
                onClick={() => setRangePreset(key)}
                style={{
                  padding: '4px 10px',
                  fontSize: 12,
                  border: '1px solid var(--border, #e5e7eb)',
                  borderRadius: 999,
                  background: rangePreset === key ? 'var(--accent, #2563eb)' : 'transparent',
                  color: rangePreset === key ? '#fff' : 'inherit',
                  cursor: 'pointer',
                }}
              >
                {label}
              </button>
            ))}
            {rangePreset === 'custom' && (
              <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center', marginLeft: 8 }}>
                <input
                  type="date"
                  value={customRange.from}
                  onChange={(e) => setCustomRange((r) => ({ ...r, from: e.target.value }))}
                  style={{ fontSize: 12, padding: 4 }}
                />
                <span className="muted" style={{ fontSize: 12 }}>to</span>
                <input
                  type="date"
                  value={customRange.to}
                  onChange={(e) => setCustomRange((r) => ({ ...r, to: e.target.value }))}
                  style={{ fontSize: 12, padding: 4 }}
                />
              </span>
            )}
          </div>
        </>
      ) : (
        <div style={{ marginBottom: 16 }}>
          <label htmlFor="paste-sms">Paste SMS text</label>
          <textarea
            id="paste-sms"
            rows={6}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder="Paste one or more SMS messages (separate multiple with a blank line)"
            style={{ width: '100%' }}
          />
          <div className="row" style={{ marginTop: 8 }}>
            <button onClick={importPasted} disabled={!pasteText.trim()}>
              Parse &amp; import
            </button>
          </div>
        </div>
      )}

      {native && bgEnabled && (
        <div
          style={{
            background: 'rgba(22, 163, 74, 0.1)',
            border: '1px solid rgba(22, 163, 74, 0.3)',
            borderRadius: 8,
            padding: 10,
            fontSize: 12,
            marginBottom: 12,
          }}
        >
          <div style={{ marginBottom: 6 }}>
            <strong>Background detection is on.</strong> New bank SMS will create drafts and post a notification — tap it to review.
          </div>
          <div className="muted">
            Not seeing notifications?{' '}
            <a
              href="#"
              onClick={(e) => { e.preventDefault(); postTestNotification(); }}
            >
              Send a test notification
            </a>
            . If it doesn't appear, check Settings → Apps → Money Manager → Notifications and Battery → Unrestricted.
          </div>
        </div>
      )}

      <div
        className="row"
        style={{
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 8,
          gap: 8,
          flexWrap: 'wrap',
        }}
      >
        <h3 style={{ margin: 0 }}>
          Pending drafts{' '}
          {drafts.length ? (
            <span className="muted" style={{ fontSize: 14, fontWeight: 'normal' }}>
              ({drafts.length})
            </span>
          ) : null}
        </h3>
        {drafts.length > 0 && (
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <button
              onClick={expanded.size === drafts.length ? collapseAll : expandAll}
              style={{ padding: '4px 10px', fontSize: 12 }}
            >
              {expanded.size === drafts.length ? 'Collapse all' : 'Expand all'}
            </button>
            <button
              className="danger"
              onClick={clearAllDrafts}
              style={{ padding: '4px 10px', fontSize: 12 }}
            >
              Clear all
            </button>
          </div>
        )}
      </div>
      {loading ? (
        <p className="muted">Loading…</p>
      ) : drafts.length === 0 ? (
        <div className="muted" style={{ padding: '24px 0', textAlign: 'center' }}>
          No pending drafts. {native ? 'Pick a range above and tap Scan.' : 'Paste an SMS above to get started.'}
        </div>
      ) : (
        <ul className="list" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
          {drafts.map((d) => {
            const isOpen = expanded.has(d.id);
            const matchedCard = cards.find((c) => c.id === d.card_id);
            const cardName = matchedCard ? cardLabel(matchedCard) : null;
            return (
              <li key={d.id} className="card" style={{ marginBottom: 8, padding: 12 }}>
                <div
                  className="row"
                  style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, cursor: 'pointer' }}
                  onClick={() => toggleExpanded(d.id)}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {d.merchant || '(unknown merchant)'}
                      </strong>
                      {!d.card_id && (
                        <span
                          style={{
                            fontSize: 10,
                            padding: '2px 6px',
                            borderRadius: 4,
                            background: '#fde68a',
                            color: '#92400e',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          needs card
                        </span>
                      )}
                    </div>
                    <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                      {d.occurred_on ? formatDate(d.occurred_on) : '—'}
                      {d.last4 ? ` · ••${d.last4}` : ''}
                      {cardName ? ` · ${cardName}` : ''}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontWeight: 600 }}>{formatINR(d.amount || 0)}</div>
                    <div className="muted" style={{ fontSize: 11 }}>{isOpen ? '▲' : '▼'}</div>
                  </div>
                </div>

                {isOpen && (
                  <div style={{ marginTop: 12, borderTop: '1px solid var(--border, #e5e7eb)', paddingTop: 12 }}>
                    <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                      <label>
                        Card
                        <select
                          value={d.card_id || ''}
                          onChange={(e) => patchDraft(d.id, { card_id: e.target.value || null })}
                        >
                          <option value="">-- pick a card --</option>
                          {cards.map((c) => (
                            <option key={c.id} value={c.id}>
                              {cardLabel(c)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Amount (₹)
                        <input
                          type="text"
                          inputMode="decimal"
                          defaultValue={(d.amount / 100).toFixed(2)}
                          onBlur={(e) => {
                            const paise = rupeesToPaise(e.target.value);
                            if (Number.isFinite(paise)) patchDraft(d.id, { amount: paise });
                          }}
                        />
                      </label>
                      <label>
                        Merchant
                        <input
                          type="text"
                          value={d.merchant || ''}
                          onChange={(e) => patchDraft(d.id, { merchant: e.target.value })}
                        />
                      </label>
                      <label>
                        Date
                        <input
                          type="date"
                          value={d.occurred_on || todayISO()}
                          onChange={(e) => patchDraft(d.id, { occurred_on: e.target.value })}
                        />
                      </label>
                      <label style={{ gridColumn: '1 / span 2' }}>
                        Tags (comma-separated)
                        <input
                          type="text"
                          value={(d.tags || []).join(', ')}
                          onChange={(e) =>
                            patchDraft(d.id, {
                              tags: e.target.value
                                .split(',')
                                .map((s) => s.trim())
                                .filter(Boolean),
                            })
                          }
                        />
                      </label>
                      <label style={{ gridColumn: '1 / span 2' }}>
                        Note
                        <input
                          type="text"
                          value={d.description || ''}
                          onChange={(e) => patchDraft(d.id, { description: e.target.value })}
                        />
                      </label>
                    </div>
                    <details style={{ marginTop: 8 }}>
                      <summary className="muted" style={{ fontSize: 12 }}>Original SMS</summary>
                      <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, marginTop: 4 }}>{d.raw_text}</pre>
                    </details>
                    <div className="row" style={{ gap: 8, marginTop: 12 }}>
                      <button onClick={() => saveDraft(d)}>Save as purchase</button>
                      <button className="danger" onClick={() => dismissDraft(d)}>
                        Dismiss
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
