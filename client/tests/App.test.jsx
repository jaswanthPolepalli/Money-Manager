import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import App from '../src/App.jsx';

/**
 * High-level smoke test: app fetches /api/me, gates on auth, and renders
 * the dashboard for authenticated users.
 */

function mockFetch(routes) {
  return vi.fn(async (url, opts = {}) => {
    const u = String(url);
    const method = (opts.method || 'GET').toUpperCase();
    for (const [pattern, handler] of routes) {
      const match = pattern.test ? pattern.test(`${method} ${u}`) : pattern === `${method} ${u}`;
      if (match) {
        const result = await handler({ url: u, method, body: opts.body });
        return {
          ok: result.status < 400,
          status: result.status,
          json: async () => result.body,
        };
      }
    }
    return {
      ok: false,
      status: 404,
      json: async () => ({ error: 'no_route' }),
    };
  });
}

describe('App', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('shows sign-in screen when unauthenticated', async () => {
    globalThis.fetch = mockFetch([
      [/^GET .*\/me$/, async () => ({ status: 200, body: { authenticated: false, user_id: null } })],
    ]);
    render(<App />);
    await waitFor(() => {
      expect(screen.getByText(/Sign in with Google/i)).toBeInTheDocument();
    });
  });

  it('shows dashboard with cards when authenticated', async () => {
    globalThis.fetch = mockFetch([
      [/^GET .*\/me$/, async () => ({ status: 200, body: { authenticated: true, user_id: 'u1' } })],
      [/^GET .*\/purchases/, async () => ({ status: 200, body: { purchases: [] } })],
      [/^GET .*\/incomes/, async () => ({ status: 200, body: { incomes: [] } })],
      [
        /^GET .*\/cards$/,
        async () => ({
          status: 200,
          body: {
            cards: [
              {
                id: '1',
                name: 'HDFC',
                bank: 'HDFC',
                card_type: 'credit',
                last4: '1234',
                pending_amount: 250000,
                available_limit: 750000,
                next_statement_date: '2026-05-15',
                next_due_date: '2026-06-05',
                days_to_next_statement: 15,
                days_to_next_due: 36,
                last_payment_date: null,
                last_payment_amount: null,
                credit_limit_amount: 1000000,
                statement_day: 15,
                due_day: 5,
                notes: null,
              },
            ],
          },
        }),
      ],
    ]);
    render(<App />);
    fireEvent.click(await screen.findByRole('tab', { name: /Cards Overview/i }));
    expect((await screen.findAllByText(/HDFC/)).length).toBeGreaterThan(0);
    // Pending displayed at the top and on the tile.
    const pendings = await screen.findAllByText(/2,500\.00/);
    expect(pendings.length).toBeGreaterThan(0);
    expect(screen.getByText(/Total pending/i)).toBeInTheDocument();
  });

  it('switches tabs', async () => {
    globalThis.fetch = mockFetch([
      [/^GET .*\/me$/, async () => ({ status: 200, body: { authenticated: true, user_id: 'u1' } })],
      [/^GET .*\/cards$/, async () => ({ status: 200, body: { cards: [] } })],
      [/^GET .*\/payments/, async () => ({ status: 200, body: { payments: [] } })],
      [/^GET .*\/purchases/, async () => ({ status: 200, body: { purchases: [] } })],
      [/^GET .*\/incomes/, async () => ({ status: 200, body: { incomes: [] } })],
      [/^GET .*\/drafts/, async () => ({ status: 200, body: { drafts: [] } })],
      [/^GET .*\/stats/, async () => ({ status: 200, body: { months: [] } })],
    ]);
    render(<App />);
    fireEvent.click(await screen.findByRole('tab', { name: /Cards Overview/i }));
    expect(await screen.findByText(/Total pending/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Best Card/i }));
    expect(screen.getByText(/Find best card/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Payments/i }));
    expect(screen.getByText(/Add a payment/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Reports/i }));
    expect(await screen.findByText(/Spending vs income trend/i)).toBeInTheDocument();
  });
});
