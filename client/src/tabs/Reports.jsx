import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { formatINR, formatDate, todayISO, cardLabel } from '../format.js';

// ----- date helpers (Asia/Kolkata-friendly: we use ISO yyyy-mm-dd strings) -----
function parseISO(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
function formatISO(date) {
  return date.toISOString().slice(0, 10);
}
function addDays(iso, n) {
  const d = parseISO(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return formatISO(d);
}
function daysInRange(from, to) {
  return Math.round((parseISO(to) - parseISO(from)) / 86400000) + 1;
}
function daysInMonth(ym) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
function ymOf(iso) {
  return iso.slice(0, 7);
}
function startOfWeekISO(iso) {
  // Monday-start week.
  const d = parseISO(iso);
  const dow = (d.getUTCDay() + 6) % 7; // 0=Mon
  d.setUTCDate(d.getUTCDate() - dow);
  return formatISO(d);
}
function startOfMonthISO(iso) {
  return iso.slice(0, 7) + '-01';
}
function endOfMonthISO(iso) {
  const ym = iso.slice(0, 7);
  return ym + '-' + String(daysInMonth(ym)).padStart(2, '0');
}
function endOfYearISO(iso) {
  return iso.slice(0, 4) + '-12-31';
}
function startOfYearISO(iso) {
  return iso.slice(0, 4) + '-01-01';
}

// ----- presets -----
const PRESETS = [
  { id: 'this-week', label: 'This week' },
  { id: 'last-week', label: 'Last week' },
  { id: 'this-month', label: 'This month' },
  { id: 'last-month', label: 'Last month' },
  { id: 'last-30', label: 'Last 30 days' },
  { id: 'last-90', label: 'Last 90 days' },
  { id: 'this-year', label: 'This year' },
  { id: 'custom', label: 'Custom' },
];

function rangeForPreset(preset, today) {
  switch (preset) {
    case 'this-week': {
      const from = startOfWeekISO(today);
      return { from, to: today };
    }
    case 'last-week': {
      const thisStart = startOfWeekISO(today);
      const from = addDays(thisStart, -7);
      const to = addDays(thisStart, -1);
      return { from, to };
    }
    case 'this-month':
      return { from: startOfMonthISO(today), to: today };
    case 'last-month': {
      const thisStart = startOfMonthISO(today);
      const lastEnd = addDays(thisStart, -1);
      return { from: startOfMonthISO(lastEnd), to: lastEnd };
    }
    case 'last-30':
      return { from: addDays(today, -29), to: today };
    case 'last-90':
      return { from: addDays(today, -89), to: today };
    case 'this-year':
      return { from: startOfYearISO(today), to: today };
    default:
      return { from: addDays(today, -29), to: today };
  }
}

function previousRange({ from, to }) {
  const len = daysInRange(from, to);
  const prevTo = addDays(from, -1);
  const prevFrom = addDays(prevTo, -(len - 1));
  return { from: prevFrom, to: prevTo };
}

// ----- filter & aggregate -----
function inRange(iso, { from, to }) {
  return iso >= from && iso <= to;
}

function tagsMatch(p, selectedTags) {
  if (selectedTags.size === 0) return true;
  const ptags = (p.tags && p.tags.length ? p.tags : ['__untagged__']);
  for (const t of ptags) if (selectedTags.has(t)) return true;
  return false;
}

function filterPurchases(all, range, { selectedTags, cardId }) {
  return all.filter(
    (p) =>
      inRange(p.purchased_on, range) &&
      (!cardId || String(p.card_id) === String(cardId)) &&
      tagsMatch(p, selectedTags),
  );
}

// Income is monthly. Prorate by overlap with range.
function incomeForRange(incomes, range) {
  const fromMs = parseISO(range.from).getTime();
  const toMs = parseISO(range.to).getTime();
  let total = 0;
  for (const inc of incomes) {
    const ym = inc.ym;
    const monthStart = parseISO(ym + '-01').getTime();
    const monthEnd = parseISO(
      ym + '-' + String(daysInMonth(ym)).padStart(2, '0'),
    ).getTime();
    const overlapStart = Math.max(fromMs, monthStart);
    const overlapEnd = Math.min(toMs, monthEnd);
    if (overlapEnd < overlapStart) continue;
    const overlapDays = Math.round((overlapEnd - overlapStart) / 86400000) + 1;
    total += Math.round((inc.amount * overlapDays) / daysInMonth(ym));
  }
  return total;
}

function aggregateByTag(purchases) {
  const map = new Map();
  for (const p of purchases) {
    const tags = p.tags && p.tags.length ? p.tags : ['__untagged__'];
    // Split amount evenly across tags (mirrors backend behaviour).
    const share = Math.round(p.amount / tags.length);
    for (const t of tags) map.set(t, (map.get(t) || 0) + share);
  }
  return Array.from(map, ([tag, amount]) => ({ tag, amount })).sort(
    (a, b) => b.amount - a.amount,
  );
}

function aggregateByCard(purchases, cards) {
  const map = new Map();
  for (const p of purchases) {
    const id = String(p.card_id);
    map.set(id, (map.get(id) || 0) + p.amount);
  }
  const cardName = (id) => {
    const c = cards.find((c) => String(c.id) === id);
    return c ? cardLabel(c) || c.name : `Card #${id}`;
  };
  return Array.from(map, ([id, amount]) => ({
    id,
    name: cardName(id),
    amount,
  })).sort((a, b) => b.amount - a.amount);
}

// Return list of buckets {label, from, to} that span the range.
// Auto-pick granularity: <=14 days = day, <=90 days = week, else = month.
function bucketsForRange(range) {
  const len = daysInRange(range.from, range.to);
  const buckets = [];
  if (len <= 14) {
    let d = range.from;
    while (d <= range.to) {
      buckets.push({
        key: d,
        label: d.slice(8) + '/' + d.slice(5, 7),
        from: d,
        to: d,
      });
      d = addDays(d, 1);
    }
  } else if (len <= 95) {
    let d = startOfWeekISO(range.from);
    while (d <= range.to) {
      const end = addDays(d, 6);
      const fromClamped = d < range.from ? range.from : d;
      const toClamped = end > range.to ? range.to : end;
      buckets.push({
        key: d,
        label: fromClamped.slice(8) + ' – ' + toClamped.slice(8) + '/' + toClamped.slice(5, 7),
        from: fromClamped,
        to: toClamped,
      });
      d = addDays(d, 7);
    }
  } else {
    let ym = ymOf(range.from);
    const lastYm = ymOf(range.to);
    while (ym <= lastYm) {
      const monthFrom = ym + '-01';
      const monthEnd = ym + '-' + String(daysInMonth(ym)).padStart(2, '0');
      const fromClamped = monthFrom < range.from ? range.from : monthFrom;
      const toClamped = monthEnd > range.to ? range.to : monthEnd;
      const [y, m] = ym.split('-').map(Number);
      buckets.push({
        key: ym,
        label: new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', {
          month: 'short',
          year: '2-digit',
          timeZone: 'UTC',
        }),
        from: fromClamped,
        to: toClamped,
      });
      // advance ym
      const nextDate = new Date(Date.UTC(y, m, 1));
      ym = nextDate.toISOString().slice(0, 7);
    }
  }
  return buckets;
}

function bucketSeries(buckets, purchases, incomes) {
  return buckets.map((b) => {
    const range = { from: b.from, to: b.to };
    const spent = purchases
      .filter((p) => inRange(p.purchased_on, range))
      .reduce((s, p) => s + p.amount, 0);
    const income = incomeForRange(incomes, range);
    return { ...b, spent, income };
  });
}

// ----- chart components -----
const COLORS = [
  '#34d399',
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
    // For a single 100% slice, draw a circle instead.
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
        <text
          x={cx}
          y={cy - 4}
          textAnchor="middle"
          fontSize="11"
          fill="var(--muted)"
        >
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
              }}
            />
            <span style={{ flex: 1 }}>
              {s.item.tag === '__untagged__' ? (
                <span className="muted">(untagged)</span>
              ) : (
                s.item.tag
              )}
            </span>
            <span className="muted" style={{ fontVariantNumeric: 'tabular-nums' }}>
              {(s.fraction * 100).toFixed(1)}%
            </span>
            <strong style={{ fontVariantNumeric: 'tabular-nums', minWidth: 80, textAlign: 'right' }}>
              {formatINR(s.item.amount)}
            </strong>
          </div>
        ))}
      </div>
    </div>
  );
}

function BarSeriesChart({ series, compareSeries, height = 180 }) {
  const all = [
    ...series.flatMap((s) => [s.spent, s.income]),
    ...(compareSeries ? compareSeries.flatMap((s) => [s.spent]) : []),
  ];
  const max = Math.max(1, ...all);
  const w = Math.max(series.length * 56, 320);
  const barGroupW = w / series.length;
  const barW = compareSeries ? barGroupW * 0.22 : barGroupW * 0.32;
  const innerH = height - 40;
  return (
    <div style={{ overflowX: 'auto' }}>
      <svg width={w} height={height} style={{ display: 'block' }}>
        {/* gridlines */}
        {[0.25, 0.5, 0.75, 1].map((t) => (
          <line
            key={t}
            x1="0"
            x2={w}
            y1={innerH - innerH * t}
            y2={innerH - innerH * t}
            stroke="var(--border)"
            strokeDasharray="3 3"
          />
        ))}
        {series.map((b, i) => {
          const x = i * barGroupW + barGroupW / 2;
          const prev = compareSeries?.[i];
          const spentH = (b.spent / max) * innerH;
          const incomeH = (b.income / max) * innerH;
          const prevH = prev ? (prev.spent / max) * innerH : 0;
          return (
            <g key={b.key}>
              {compareSeries && (
                <rect
                  x={x - barW * 1.6}
                  y={innerH - prevH}
                  width={barW}
                  height={prevH}
                  fill="rgba(148, 163, 184, 0.4)"
                  rx="2"
                >
                  <title>{`Previous spent: ${formatINR(prev.spent)}`}</title>
                </rect>
              )}
              <rect
                x={x - barW / 2 - (compareSeries ? barW * 0.2 : 0)}
                y={innerH - spentH}
                width={barW}
                height={spentH}
                fill="#f43f5e"
                rx="2"
              >
                <title>{`Spent: ${formatINR(b.spent)}`}</title>
              </rect>
              <rect
                x={x + barW / 2 - barW + barW * (compareSeries ? 1.1 : 0.7)}
                y={innerH - incomeH}
                width={barW}
                height={incomeH}
                fill="#34d399"
                rx="2"
              >
                <title>{`Income: ${formatINR(b.income)}`}</title>
              </rect>
              <text
                x={x}
                y={height - 6}
                fontSize="10"
                fill="var(--muted)"
                textAnchor="middle"
              >
                {b.label}
              </text>
            </g>
          );
        })}
      </svg>
      <div style={{ display: 'flex', gap: 16, fontSize: 12, paddingTop: 6 }}>
        {compareSeries && (
          <span>
            <span style={{ display: 'inline-block', width: 10, height: 10, background: 'rgba(148, 163, 184, 0.6)', marginRight: 6, borderRadius: 2 }} />
            Previous spent
          </span>
        )}
        <span>
          <span style={{ display: 'inline-block', width: 10, height: 10, background: '#f43f5e', marginRight: 6, borderRadius: 2 }} />
          Spent
        </span>
        <span>
          <span style={{ display: 'inline-block', width: 10, height: 10, background: '#34d399', marginRight: 6, borderRadius: 2 }} />
          Income
        </span>
      </div>
    </div>
  );
}

function HBarChart({ data, max }) {
  const m = max ?? Math.max(1, ...data.map((d) => d.amount));
  return (
    <div>
      {data.map((d, i) => (
        <div key={d.id || d.name || i} style={{ padding: '6px 0' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: 13,
              marginBottom: 4,
            }}
          >
            <span>{d.name}</span>
            <strong style={{ fontVariantNumeric: 'tabular-nums' }}>
              {formatINR(d.amount)}
            </strong>
          </div>
          <div
            style={{
              background: 'var(--panel-3)',
              height: 8,
              borderRadius: 4,
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                width: `${(d.amount / m) * 100}%`,
                height: '100%',
                background: COLORS[i % COLORS.length],
              }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

// ----- KPI -----
function pctChange(curr, prev) {
  if (!prev) return curr ? 100 : 0;
  return ((curr - prev) / prev) * 100;
}

function Kpi({ label, value, prev, invertColor = false }) {
  const change = prev != null ? pctChange(value, prev) : null;
  const up = change != null && change >= 0;
  // For spend, "up" is bad; for income/net, "up" is good.
  const good = invertColor ? !up : up;
  return (
    <div
      style={{
        background: 'var(--panel-2)',
        border: '1px solid var(--border)',
        borderRadius: 12,
        padding: 14,
        flex: '1 1 180px',
        minWidth: 180,
      }}
    >
      <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
        {formatINR(value)}
      </div>
      {prev != null && (
        <div
          style={{
            fontSize: 12,
            marginTop: 4,
            color: good ? 'var(--accent)' : 'var(--rose, #f43f5e)',
          }}
        >
          {up ? '▲' : '▼'} {Math.abs(change).toFixed(1)}%
          <span className="muted" style={{ marginLeft: 6 }}>
            vs {formatINR(prev)}
          </span>
        </div>
      )}
    </div>
  );
}

// ----- main component -----
export default function Reports() {
  const [cards, setCards] = useState([]);
  const [allPurchases, setAllPurchases] = useState([]);
  const [incomes, setIncomes] = useState([]);
  const [error, setError] = useState(null);

  const today = todayISO();
  const [preset, setPreset] = useState('this-month');
  const [customFrom, setCustomFrom] = useState(addDays(today, -29));
  const [customTo, setCustomTo] = useState(today);
  const [compare, setCompare] = useState(true);
  const [cardId, setCardId] = useState('');
  const [selectedTags, setSelectedTags] = useState(() => new Set());

  useEffect(() => {
    api.cards.list().then(setCards).catch((e) => setError(e.message));
    // Fetch a wide window of purchases (last 18 months) for client-side slicing.
    const farFrom = addDays(today, -550);
    api.purchases
      .list({ from: farFrom, to: today })
      .then(setAllPurchases)
      .catch((e) => setError(e.message));
    api.incomes
      .list()
      .then((rows) => setIncomes(rows || []))
      .catch(() => setIncomes([]));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const range = useMemo(() => {
    if (preset === 'custom') return { from: customFrom, to: customTo };
    return rangeForPreset(preset, today);
  }, [preset, customFrom, customTo, today]);

  const prevRange = useMemo(() => previousRange(range), [range]);

  const allTags = useMemo(() => {
    const set = new Set();
    let hasUntagged = false;
    for (const p of allPurchases) {
      if (!p.tags || !p.tags.length) hasUntagged = true;
      else p.tags.forEach((t) => set.add(t));
    }
    const list = Array.from(set).sort();
    if (hasUntagged) list.push('__untagged__');
    return list;
  }, [allPurchases]);

  const filterOpts = { selectedTags, cardId };
  const currentP = useMemo(
    () => filterPurchases(allPurchases, range, filterOpts),
    [allPurchases, range, selectedTags, cardId],
  );
  const prevP = useMemo(
    () => filterPurchases(allPurchases, prevRange, filterOpts),
    [allPurchases, prevRange, selectedTags, cardId],
  );

  const spent = useMemo(() => currentP.reduce((s, p) => s + p.amount, 0), [currentP]);
  const prevSpent = useMemo(() => prevP.reduce((s, p) => s + p.amount, 0), [prevP]);

  const income = useMemo(() => incomeForRange(incomes, range), [incomes, range]);
  const prevIncome = useMemo(() => incomeForRange(incomes, prevRange), [incomes, prevRange]);

  const tagBreakdown = useMemo(() => aggregateByTag(currentP), [currentP]);
  const cardBreakdown = useMemo(() => aggregateByCard(currentP, cards), [currentP, cards]);

  const buckets = useMemo(() => bucketsForRange(range), [range]);
  const series = useMemo(
    () => bucketSeries(buckets, currentP, incomes),
    [buckets, currentP, incomes],
  );
  const compareSeries = useMemo(() => {
    if (!compare) return null;
    const prevBuckets = bucketsForRange(prevRange);
    // Align lengths to current buckets — pair index by index.
    return buckets.map((_, i) => {
      const pb = prevBuckets[i];
      if (!pb) return { spent: 0, income: 0 };
      const r = { from: pb.from, to: pb.to };
      const sp = filterPurchases(allPurchases, r, filterOpts).reduce(
        (s, p) => s + p.amount,
        0,
      );
      return { spent: sp, income: incomeForRange(incomes, r) };
    });
  }, [compare, buckets, prevRange, allPurchases, incomes, selectedTags, cardId]);

  function toggleTag(t) {
    setSelectedTags((prev) => {
      const n = new Set(prev);
      if (n.has(t)) n.delete(t);
      else n.add(t);
      return n;
    });
  }

  const tagCompare = useMemo(() => {
    const curr = aggregateByTag(currentP);
    const prev = aggregateByTag(prevP);
    const prevMap = new Map(prev.map((x) => [x.tag, x.amount]));
    return curr.map((c) => ({ ...c, prev: prevMap.get(c.tag) || 0 }));
  }, [currentP, prevP]);

  const net = income - spent;
  const prevNet = prevIncome - prevSpent;

  return (
    <div>
      <div className="panel">
        <h2>Reports</h2>

        {/* Period selector */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={'btn ' + (preset === p.id ? '' : 'secondary')}
              style={{ padding: '6px 10px', fontSize: 13 }}
              onClick={() => setPreset(p.id)}
            >
              {p.label}
            </button>
          ))}
        </div>

        {preset === 'custom' && (
          <div className="form-row" style={{ marginBottom: 10 }}>
            <label>
              <span>From</span>
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
              />
            </label>
            <label>
              <span>To</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
              />
            </label>
          </div>
        )}

        <div className="form-row" style={{ marginBottom: 10 }}>
          <label>
            <span>Card</span>
            <select value={cardId} onChange={(e) => setCardId(e.target.value)}>
              <option value="">All cards (incl. cash)</option>
              {cards.map((c) => (
                <option key={c.id} value={c.id}>
                  {cardLabel(c) || c.name}
                </option>
              ))}
            </select>
          </label>
          <label style={{ alignSelf: 'end' }}>
            <span>&nbsp;</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <input
                type="checkbox"
                checked={compare}
                onChange={(e) => setCompare(e.target.checked)}
              />
              Compare with previous period
            </span>
          </label>
        </div>

        {/* Tag chips */}
        {allTags.length > 0 && (
          <div style={{ marginBottom: 10 }}>
            <div className="muted" style={{ fontSize: 12, marginBottom: 6 }}>
              Filter by tag {selectedTags.size > 0 && `(${selectedTags.size} selected)`}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {allTags.map((t) => {
                const active = selectedTags.has(t);
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => toggleTag(t)}
                    className={'badge ' + (active ? 'green' : 'indigo')}
                    style={{
                      cursor: 'pointer',
                      opacity: active ? 1 : 0.65,
                      border: 'none',
                    }}
                  >
                    {t === '__untagged__' ? '(untagged)' : t}
                  </button>
                );
              })}
              {selectedTags.size > 0 && (
                <button
                  type="button"
                  className="btn secondary"
                  style={{ padding: '2px 10px', fontSize: 11 }}
                  onClick={() => setSelectedTags(new Set())}
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        )}

        <p className="muted" style={{ fontSize: 12 }}>
          Showing <strong style={{ color: 'var(--text)' }}>{formatDate(range.from)}</strong>{' '}
          – <strong style={{ color: 'var(--text)' }}>{formatDate(range.to)}</strong> (
          {daysInRange(range.from, range.to)} days)
          {compare && (
            <>
              {' '}
              · vs {formatDate(prevRange.from)} – {formatDate(prevRange.to)}
            </>
          )}
        </p>

        {error && <p className="error">{error}</p>}
      </div>

      {/* KPIs */}
      <div className="panel">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
          <Kpi label="Spent" value={spent} prev={compare ? prevSpent : null} />
          <Kpi label="Income" value={income} prev={compare ? prevIncome : null} invertColor />
          <Kpi label="Net (income − spend)" value={net} prev={compare ? prevNet : null} invertColor />
          <Kpi
            label="Daily avg spend"
            value={Math.round(spent / Math.max(1, daysInRange(range.from, range.to)))}
            prev={
              compare
                ? Math.round(prevSpent / Math.max(1, daysInRange(prevRange.from, prevRange.to)))
                : null
            }
          />
        </div>
      </div>

      {/* Trend chart */}
      <div className="panel">
        <h2>Spending vs income trend</h2>
        {series.length === 0 ? (
          <p className="empty">No data.</p>
        ) : (
          <BarSeriesChart series={series} compareSeries={compareSeries} />
        )}
      </div>

      {/* Pie + cards */}
      <div className="panel">
        <h2>Spend by tag</h2>
        {tagBreakdown.length === 0 ? (
          <p className="empty">No purchases in this period.</p>
        ) : (
          <PieChart data={tagBreakdown} />
        )}
      </div>

      {cardBreakdown.length > 0 && (
        <div className="panel">
          <h2>Spend by card</h2>
          <HBarChart data={cardBreakdown} />
        </div>
      )}

      {/* Tag comparison table */}
      {compare && tagCompare.length > 0 && (
        <div className="panel">
          <h2>Tag comparison</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Tag</th>
                  <th style={{ textAlign: 'right' }}>Current</th>
                  <th style={{ textAlign: 'right' }}>Previous</th>
                  <th style={{ textAlign: 'right' }}>Δ</th>
                </tr>
              </thead>
              <tbody>
                {tagCompare.map((t) => {
                  const delta = t.amount - t.prev;
                  const pct = t.prev ? (delta / t.prev) * 100 : t.amount ? 100 : 0;
                  const up = delta >= 0;
                  return (
                    <tr key={t.tag}>
                      <td>
                        {t.tag === '__untagged__' ? (
                          <span className="muted">(untagged)</span>
                        ) : (
                          <span className="badge indigo">{t.tag}</span>
                        )}
                      </td>
                      <td style={{ textAlign: 'right' }}>{formatINR(t.amount)}</td>
                      <td style={{ textAlign: 'right' }} className="muted">
                        {formatINR(t.prev)}
                      </td>
                      <td
                        style={{
                          textAlign: 'right',
                          color: up ? 'var(--rose, #f43f5e)' : 'var(--accent)',
                          fontWeight: 600,
                        }}
                      >
                        {up ? '▲' : '▼'} {Math.abs(pct).toFixed(1)}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Transactions in range */}
      <div className="panel">
        <h2>
          Transactions in range <span className="muted">({currentP.length})</span>
        </h2>
        {currentP.length === 0 ? (
          <p className="empty">No matching purchases.</p>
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
                </tr>
              </thead>
              <tbody>
                {currentP
                  .slice()
                  .sort((a, b) => b.purchased_on.localeCompare(a.purchased_on))
                  .slice(0, 100)
                  .map((p) => {
                    const card = cards.find((c) => String(c.id) === String(p.card_id));
                    return (
                      <tr key={p.id}>
                        <td>{formatDate(p.purchased_on)}</td>
                        <td>{card ? cardLabel(card) || card.name : `Card #${p.card_id}`}</td>
                        <td>{p.description || '—'}</td>
                        <td>
                          {(p.tags || []).map((t) => (
                            <span key={t} className="badge indigo" style={{ marginRight: 4 }}>
                              {t}
                            </span>
                          ))}
                        </td>
                        <td style={{ textAlign: 'right' }}>{formatINR(p.amount)}</td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
            {currentP.length > 100 && (
              <p className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                Showing 100 of {currentP.length}.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
