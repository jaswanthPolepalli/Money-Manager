import { useEffect, useState } from 'react';
import { api } from '../api.js';

export default function Mobile() {
  const [state, setState] = useState({ status: 'idle', token: null, error: null });

  // If the page was opened from the APK via ?pair=mobile, mint a token
  // automatically so the user lands on a ready-to-copy screen.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!/[?&]pair=mobile\b/.test(window.location.search)) return;
    mint();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function mint() {
    setState({ status: 'minting', token: null, error: null });
    try {
      const res = await api.auth.mintMobileToken('Android APK');
      setState({ status: 'ready', token: res.token, error: null });
    } catch (e) {
      setState({ status: 'error', token: null, error: e.message });
    }
  }

  async function copy() {
    if (!state.token) return;
    try {
      await navigator.clipboard.writeText(state.token);
      // best-effort hint
      const el = document.getElementById('mobile-copied-hint');
      if (el) {
        el.style.display = 'inline';
        setTimeout(() => { el.style.display = 'none'; }, 1500);
      }
    } catch (_e) {
      /* clipboard unavailable — user can long-press the textarea */
    }
  }

  return (
    <div className="panel">
      <h2>Connect the Android app</h2>
      <p className="muted">
        The Android APK signs in with a one-time token instead of a password.
        Generate a token here, then paste it in the app.
      </p>

      <ol style={{ marginTop: 12 }}>
        <li>Tap <strong>Generate token</strong> below.</li>
        <li>Copy the token (or tap <strong>Open in app</strong> if you’re already on your phone).</li>
        <li>Open the Money Manager app and tap <strong>Paste token manually</strong> on its sign-in screen.</li>
        <li>Paste the token and tap <strong>Use token</strong>.</li>
      </ol>

      <div style={{ marginTop: 16 }}>
        <button onClick={mint} disabled={state.status === 'minting'}>
          {state.status === 'minting' ? 'Generating…' : 'Generate token'}
        </button>
        <span id="mobile-copied-hint" className="muted" style={{ display: 'none', marginLeft: 12 }}>
          Copied!
        </span>
      </div>

      {state.status === 'error' && (
        <p className="error" style={{ marginTop: 12 }}>
          Could not generate token: {state.error}
          {/mobile_tokens_unavailable/i.test(state.error || '') && (
            <>
              <br />
              <span className="muted">
                The <code>MobileTokens</code> table is missing in Catalyst. Create it
                using the schema in <code>docs/SCHEMA.md</code> and try again.
              </span>
            </>
          )}
        </p>
      )}

      {state.status === 'ready' && state.token && (
        <div style={{ marginTop: 16 }}>
          <label htmlFor="mm-token" className="muted">Your token</label>
          <textarea
            id="mm-token"
            readOnly
            value={state.token}
            rows={3}
            onFocus={(e) => e.target.select()}
            style={{
              width: '100%',
              fontFamily: 'monospace',
              fontSize: 13,
              padding: 8,
              wordBreak: 'break-all',
            }}
          />
          <div className="row" style={{ gap: 8, marginTop: 8 }}>
            <button onClick={copy}>Copy token</button>
            <a
              className="btn"
              href={`moneymanager://auth?token=${encodeURIComponent(state.token)}`}
            >
              Open in app
            </a>
          </div>
          <p className="muted" style={{ fontSize: 12, marginTop: 12 }}>
            Treat this token like a password. Anyone with it can access your data.
            You can revoke it later from this page.
          </p>
        </div>
      )}
    </div>
  );
}
