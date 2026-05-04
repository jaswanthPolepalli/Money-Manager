import { useEffect, useState } from 'react';
import { api, getMobileToken, setMobileToken } from './api.js';
import Dashboard from './tabs/Dashboard.jsx';
import Suggest from './tabs/Suggest.jsx';
import Payments from './tabs/Payments.jsx';
import Reports from './tabs/Reports.jsx';
import Activity from './tabs/Activity.jsx';
import Share from './tabs/Share.jsx';
import SharedView from './tabs/SharedView.jsx';
import Trash from './tabs/Trash.jsx';
import Cards from './tabs/Cards.jsx';
import Home from './tabs/Home.jsx';
import Import from './tabs/Import.jsx';
import Mobile from './tabs/Mobile.jsx';
import ConfirmDialogHost from './components/ConfirmDialog.jsx';
import ToastHost from './components/Toast.jsx';

const TABS = [
  { id: 'home', label: 'Home' },
  { id: 'import', label: 'Import' },
  { id: 'dashboard', label: 'Cards Overview' },
  { id: 'suggest', label: 'Best Card' },
  { id: 'payments', label: 'Payments' },
  { id: 'cards', label: 'Cards' },
  { id: 'reports', label: 'Reports' },
  { id: 'share', label: 'Share' },
  { id: 'mobile', label: 'Mobile' },
  { id: 'activity', label: 'Activity' },
  { id: 'trash', label: 'Trash' },
];

function readShareTokenFromHash() {
  const m = (window.location.hash || '').match(/share=([\w-]+)/);
  return m ? m[1] : null;
}

function isNativeApp() {
  return !!(typeof window !== 'undefined' && window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
}

// When the web app is opened with ?pair=mobile, jump straight to the Mobile
// tab once the user is signed in. The dedicated tab is the source of truth
// for the pairing flow — no auto-redirects, no clever state tricks.
function shouldOpenMobileTab() {
  if (typeof window === 'undefined') return false;
  return /[?&]pair=mobile\b/.test(window.location.search);
}

export default function App() {
  const [me, setMe] = useState({ loading: true, authenticated: false, user_id: null });
  const [tab, setTab] = useState(() => (shouldOpenMobileTab() ? 'mobile' : 'home'));
  const [shareToken] = useState(readShareTokenFromHash);

  // Listen for deep links from the Android APK (moneymanager://auth?token=...).
  // When running natively, capture the token, store it, and reload so all
  // subsequent API calls use the Bearer header.
  useEffect(() => {
    if (!isNativeApp()) return;
    const plugins = window.Capacitor && window.Capacitor.Plugins;
    const AppPlugin = plugins && plugins.App;
    const Browser = plugins && plugins.Browser;
    if (!AppPlugin) return;

    function consumeUrl(url) {
      if (!url) return false;
      const s = String(url);
      // moneymanager://import — jump to Import tab and auto-scan.
      if (/^moneymanager:\/\/import\b/i.test(s)) {
        try { localStorage.setItem('mm_pending_scan', '1'); } catch (_e) { /* noop */ }
        setTab('import');
        try { Browser && Browser.close && Browser.close(); } catch (_e) { /* noop */ }
        // Notify any mounted Import view to refresh + scan.
        try {
          window.dispatchEvent(new CustomEvent('mm:import-deeplink'));
        } catch (_e) { /* noop */ }
        return true;
      }
      const m = s.match(/[?&]token=([^&#]+)/);
      if (!m) return false;
      const token = decodeURIComponent(m[1]);
      if (!token) return false;
      setMobileToken(token);
      try { Browser && Browser.close && Browser.close(); } catch (_e) { /* noop */ }
      // Small delay so Browser.close finishes before reload.
      setTimeout(() => window.location.reload(), 50);
      return true;
    }

    // 1) The APK may have been launched (or resumed) by the deep link itself,
    //    in which case the URL is available via getLaunchUrl().
    if (AppPlugin.getLaunchUrl) {
      AppPlugin.getLaunchUrl().then((res) => {
        if (res && res.url) consumeUrl(res.url);
      }).catch(() => { /* noop */ });
    }

    // 2) For deep links received while the app is already alive, listen.
    let listenerHandle = null;
    if (AppPlugin.addListener) {
      const result = AppPlugin.addListener('appUrlOpen', (event) => {
        consumeUrl(event && event.url);
      });
      // addListener returns a Promise<PluginListenerHandle> in newer versions
      // and a handle directly in older ones.
      if (result && typeof result.then === 'function') {
        result.then((h) => { listenerHandle = h; });
      } else {
        listenerHandle = result;
      }
    }

    return () => {
      try {
        if (listenerHandle && listenerHandle.remove) listenerHandle.remove();
      } catch (_e) { /* noop */ }
    };
  }, []);

  useEffect(() => {
    if (shareToken) return; // shared view doesn't need auth
    api
      .me()
      .then((b) => setMe({ loading: false, ...b }))
      .catch(() => setMe({ loading: false, authenticated: false, user_id: null }));
  }, [shareToken]);

  // After sign-out, hitting Back can restore the cached page from the
  // browser's bfcache without re-running effects. Force a hard reload when
  // that happens so the Sign In screen shows.
  useEffect(() => {
    function onPageShow(e) {
      if (e.persisted) window.location.reload();
    }
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);

  if (shareToken) {
    return <SharedView token={shareToken} />;
  }

  if (me.loading) {
    return (
      <div className="center">
        <div className="muted">Loading…</div>
      </div>
    );
  }

  if (!me.authenticated) {
    return <SignIn />;
  }

  return (
    <div className="app">
      <div className="app-header">
        <header className="topbar">
        <div className="brand">
          <span className="logo">₹</span> Money Manager
        </div>
        <div className="who">
          <span>Signed in</span>
          <a
            href="#"
            onClick={(e) => {
              e.preventDefault();
              const home = window.location.origin + window.location.pathname;
              // Preferred path: Catalyst Web SDK. It's initialized in
              // index.html and knows the project's allowed redirect URL.
              try {
                const c = window.catalyst;
                if (c && c.auth && typeof c.auth.signOut === 'function') {
                  // No-arg form uses Catalyst's configured "home" URL.
                  c.auth.signOut(home);
                  return;
                }
              } catch (_e) {
                /* fall through */
              }
              // Fallback: end the IAM session via Zoho Accounts. Zoho will
              // ignore serviceurl unless it's allow-listed for this project,
              // so we just navigate home afterwards via opener-less reload.
              const win = window.open(
                'https://accounts.zoho.in/logout?servicename=AaaServer',
                '_blank',
                'noopener',
              );
              setTimeout(() => {
                if (win) {
                  try { win.close(); } catch (_e) { /* noop */ }
                }
                window.location.replace(home);
              }, 800);
            }}
          >
            Sign out
          </a>
        </div>
      </header>
      <nav className="tabs" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            className={tab === t.id ? 'active' : ''}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>
      </div>
      {tab === 'home' && <Home />}
      {tab === 'import' && <Import />}
      {tab === 'dashboard' && <Dashboard />}
      {tab === 'suggest' && <Suggest />}
      {tab === 'payments' && <Payments />}
      {tab === 'cards' && <Cards />}
      {tab === 'reports' && <Reports />}
      {tab === 'share' && <Share />}
      {tab === 'mobile' && <Mobile />}
      {tab === 'activity' && <Activity />}
      {tab === 'trash' && <Trash />}
      <ConfirmDialogHost />
      <ToastHost />
    </div>
  );
}

function SignIn() {
  const native = isNativeApp();
  const [pasted, setPasted] = useState('');
  const [verify, setVerify] = useState({ status: 'idle', error: null });
  // Open the Mobile tab directly so the user lands on the Generate-token
  // screen instead of having to hunt for it.
  const WEB_URL =
    'https://money-management-60070830470.development.catalystserverless.in/app/index.html?pair=mobile';

  function openWebSignIn(e) {
    e.preventDefault();
    const plugins = window.Capacitor && window.Capacitor.Plugins;
    const Browser = plugins && plugins.Browser;
    if (Browser && Browser.open) {
      Browser.open({ url: WEB_URL });
    } else {
      window.open(WEB_URL, '_blank');
    }
  }

  async function applyPasted() {
    const t = pasted.trim();
    if (!t) return;
    setVerify({ status: 'verifying', error: null });
    setMobileToken(t);
    try {
      const res = await api.me();
      if (res && res.authenticated) {
        window.location.reload();
        return;
      }
      setMobileToken(null);
      setVerify({
        status: 'error',
        error: `Token rejected by server (got authenticated=${res && res.authenticated}). Generate a new token on web and try again.`,
      });
    } catch (e) {
      setMobileToken(null);
      setVerify({
        status: 'error',
        error: `${e.message || 'Request failed'}${e.status ? ` (HTTP ${e.status})` : ''}`,
      });
    }
  }

  if (!native) {
    // Plain web sign-in — original Catalyst flow.
    return (
      <div className="center">
        <div className="signin">
          <div className="brand">
            <span className="logo">₹</span> Money Manager
          </div>
          <h1>Welcome back</h1>
          <p className="muted">Track your credit cards, plan smart purchases, and pay down debt.</p>
          <p style={{ marginTop: 28 }}>
            <a className="btn" href="/__catalyst/auth/login">Sign in with Google</a>
          </p>
          <p className="muted" style={{ fontSize: 12, marginTop: 24 }}>
            Sign-in is provided by Zoho Catalyst Authentication.
          </p>
        </div>
      </div>
    );
  }

  // Native (APK) sign-in — explicit two-step flow.
  return (
    <div className="center">
      <div className="signin">
        <div className="brand">
          <span className="logo">₹</span> Money Manager
        </div>
        <h1>Connect your account</h1>
        <p className="muted" style={{ marginBottom: 16 }}>
          Sign in with Google in your browser, then paste the app token below.
        </p>

        <ol style={{ textAlign: 'left', fontSize: 14, lineHeight: 1.5 }}>
          <li>Tap <strong>Open web app</strong> and sign in with Google.</li>
          <li>Open the <strong>Mobile</strong> tab.</li>
          <li>Tap <strong>Generate token</strong> and copy it.</li>
          <li>Return here and paste it below.</li>
        </ol>

        <p style={{ marginTop: 16 }}>
          <a className="btn" href="#" onClick={openWebSignIn}>
            Open web app
          </a>
        </p>

        <div style={{ marginTop: 24, textAlign: 'left' }}>
          <label htmlFor="paste-token" className="muted">App token</label>
          <textarea
            id="paste-token"
            rows={3}
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            placeholder="Paste the token from the Mobile tab"
            style={{ width: '100%', fontFamily: 'monospace', fontSize: 13 }}
          />
          <button
            className="btn"
            onClick={applyPasted}
            disabled={!pasted.trim() || verify.status === 'verifying'}
            style={{ marginTop: 8 }}
          >
            {verify.status === 'verifying' ? 'Verifying…' : 'Use token'}
          </button>
          {verify.status === 'error' && (
            <p className="error" style={{ marginTop: 8, fontSize: 13 }}>
              {verify.error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
