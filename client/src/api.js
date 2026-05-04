/**
 * Tiny fetch wrapper. All requests are same-origin so the Catalyst session
 * cookie flows automatically. The Android APK additionally stores a bearer
 * token in localStorage which is sent as `Authorization: Bearer ...`.
 */

// Catalyst serves the client under /app/ and the function under /server/api/.
// In dev the Vite proxy maps /api -> http://localhost:3000.
// In the Android APK we ship the client as static assets so import.meta.env.DEV
// is false; we still target the live Catalyst function URL.
const NATIVE_API_BASE = 'https://money-management-60070830470.development.catalystserverless.in/server/api/api';

function isNative() {
  return !!(typeof window !== 'undefined' && window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
}

const BASE = import.meta.env.DEV
  ? '/api'
  : isNative()
    ? NATIVE_API_BASE
    : '/server/api/api';

const TOKEN_KEY = 'mm_mobile_token';

export function getMobileToken() {
  try {
    return (typeof localStorage !== 'undefined' && localStorage.getItem(TOKEN_KEY)) || null;
  } catch (_e) {
    return null;
  }
}

export function setMobileToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch (_e) { /* noop */ }
}

async function request(path, opts = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(opts.headers || {}),
  };
  const token = getMobileToken();
  // Use a custom header (not Authorization) because the Catalyst gateway
  // intercepts `Authorization: Bearer ...` and tries to validate it as a
  // Zoho OAuth token, returning 401 before our function runs.
  if (token) headers['X-MM-Token'] = token;
  const res = await fetch(`${BASE}${path}`, {
    credentials: 'same-origin',
    headers,
    ...opts,
  });
  if (res.status === 204) return null;
  let body = null;
  try {
    body = await res.json();
  } catch {
    /* ignore */
  }
  if (!res.ok) {
    const err = new Error(body?.error || `HTTP ${res.status}`);
    err.status = res.status;
    err.details = body?.details ?? null;
    throw err;
  }
  return body;
}

export const api = {
  me: () => request('/me'),

  cards: {
    list: () => request('/cards').then((b) => b.cards),
    create: (data) => request('/cards', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, patch) =>
      request(`/cards/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
    remove: (id) => request(`/cards/${id}`, { method: 'DELETE' }),
    restore: (id) => request(`/cards/${id}/restore`, { method: 'POST' }),
  },

  purchases: {
    list: (params = {}) => {
      const qs = new URLSearchParams(
        Object.entries(params).filter(([, v]) => v != null && v !== ''),
      ).toString();
      return request(`/purchases${qs ? `?${qs}` : ''}`).then((b) => b.purchases);
    },
    create: (data) =>
      request('/purchases', { method: 'POST', body: JSON.stringify(data) }),
    remove: (id) => request(`/purchases/${id}`, { method: 'DELETE' }),
    restore: (id) => request(`/purchases/${id}/restore`, { method: 'POST' }),
  },

  payments: {
    list: (params = {}) => {
      const qs = new URLSearchParams(
        Object.entries(params).filter(([, v]) => v != null && v !== ''),
      ).toString();
      return request(`/payments${qs ? `?${qs}` : ''}`).then((b) => b.payments);
    },
    create: (data) =>
      request('/payments', { method: 'POST', body: JSON.stringify(data) }),
    remove: (id) => request(`/payments/${id}`, { method: 'DELETE' }),
    restore: (id) => request(`/payments/${id}/restore`, { method: 'POST' }),
  },

  suggest: (amount) => request(`/suggest-card?amount=${encodeURIComponent(amount)}`),

  audit: {
    list: (limit = 100) => request(`/audit?limit=${limit}`).then((b) => b.logs),
  },

  stats: {
    monthly: () => request('/stats/monthly').then((b) => b.months),
  },

  incomes: {
    list: () => request('/incomes').then((b) => b.incomes),
    create: (data) =>
      request('/incomes', { method: 'POST', body: JSON.stringify(data) }),
    remove: (id) => request(`/incomes/${id}`, { method: 'DELETE' }),
    restore: (id) => request(`/incomes/${id}/restore`, { method: 'POST' }),
  },

  drafts: {
    list: () => request('/drafts').then((b) => b.drafts),
    bulkCreate: (drafts) =>
      request('/drafts', { method: 'POST', body: JSON.stringify({ drafts }) }),
    update: (id, patch) =>
      request(`/drafts/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
    save: (id, overrides = {}) =>
      request(`/drafts/${id}/save`, { method: 'POST', body: JSON.stringify(overrides) }),
    remove: (id) => request(`/drafts/${id}`, { method: 'DELETE' }),
    clearAll: () => request('/drafts', { method: 'DELETE' }),
  },

  auth: {
    mintMobileToken: (label) =>
      request('/auth/mobile-token', {
        method: 'POST',
        body: JSON.stringify({ label: label || null }),
      }),
    listMobileTokens: () => request('/auth/mobile-tokens').then((b) => b.tokens),
    revokeMobileToken: (id) =>
      request(`/auth/mobile-tokens/${id}`, { method: 'DELETE' }),
  },

  trash: {
    list: () => request('/trash'),
  },

  shares: {
    list: () => request('/shares').then((b) => b.shares),
    create: (label) =>
      request('/shares', { method: 'POST', body: JSON.stringify({ label }) }),
    revoke: (id) => request(`/shares/${id}`, { method: 'DELETE' }),
  },

  shared: (token) => request(`/shared/${encodeURIComponent(token)}`),
};
