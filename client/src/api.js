/**
 * Tiny fetch wrapper. All requests are same-origin so the Catalyst session
 * cookie flows automatically.
 */

const BASE = '/api';

async function request(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(opts.headers || {}),
    },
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
  },

  suggest: (amount) => request(`/suggest-card?amount=${encodeURIComponent(amount)}`),
};
