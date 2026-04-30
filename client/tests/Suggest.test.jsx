import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import Suggest from '../src/tabs/Suggest.jsx';

describe('Suggest tab', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('shows ranked suggestions and highlights best pick', async () => {
    globalThis.fetch = vi.fn(async (url) => {
      if (String(url).includes('/api/suggest-card')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            amount: 100000,
            suggestions: [
              {
                card_id: '2',
                name: 'Axis Magnus',
                last4: '5678',
                next_statement_date: '2026-05-28',
                next_due_date: '2026-06-15',
                interest_free_days: 28,
                available_limit: 5000000,
                pending_amount: 0,
                over_limit: false,
              },
              {
                card_id: '1',
                name: 'HDFC',
                last4: '1234',
                next_statement_date: '2026-05-05',
                next_due_date: '2026-05-25',
                interest_free_days: 5,
                available_limit: 50000,
                pending_amount: 0,
                over_limit: true,
              },
            ],
          }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    });

    render(<Suggest />);
    fireEvent.change(screen.getByLabelText(/Amount/i), { target: { value: '1000' } });
    fireEvent.click(screen.getByRole('button', { name: /Suggest card/i }));

    expect(await screen.findByText(/Axis Magnus/)).toBeInTheDocument();
    expect(screen.getByText(/Best pick/)).toBeInTheDocument();
    expect(screen.getByText(/Exceeds available limit/)).toBeInTheDocument();
    // Best pick (28 days) should appear before the alternative (5 days)
    const list = screen.getAllByText(/days interest-free/i);
    expect(list[0].textContent).toMatch(/28/);
  });

  it('rejects invalid amounts', async () => {
    globalThis.fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) }));
    render(<Suggest />);
    fireEvent.change(screen.getByLabelText(/Amount/i), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: /Suggest card/i }));
    await waitFor(() => {
      expect(screen.getByText(/Enter a valid amount/i)).toBeInTheDocument();
    });
  });
});
