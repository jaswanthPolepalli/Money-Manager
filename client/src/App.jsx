import { useEffect, useState } from 'react';
import { api } from './api.js';
import Dashboard from './tabs/Dashboard.jsx';
import Suggest from './tabs/Suggest.jsx';
import Payments from './tabs/Payments.jsx';
import Reports from './tabs/Reports.jsx';

const TABS = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'suggest', label: 'New Purchase' },
  { id: 'payments', label: 'Payments' },
  { id: 'reports', label: 'Reports' },
];

export default function App() {
  const [me, setMe] = useState({ loading: true, authenticated: false, user_id: null });
  const [tab, setTab] = useState('dashboard');

  useEffect(() => {
    api
      .me()
      .then((b) => setMe({ loading: false, ...b }))
      .catch(() => setMe({ loading: false, authenticated: false, user_id: null }));
  }, []);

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
      <header className="topbar">
        <div className="brand">
          <span className="logo">₹</span> Money Manager
        </div>
        <div className="who">
          <span>Signed in</span>
          <a href="/__catalyst/auth/signout">Sign out</a>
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
      {tab === 'dashboard' && <Dashboard />}
      {tab === 'suggest' && <Suggest />}
      {tab === 'payments' && <Payments />}
      {tab === 'reports' && <Reports />}
    </div>
  );
}

function SignIn() {
  return (
    <div className="center">
      <div className="signin">
        <div className="brand" style={{ justifyContent: 'center', marginBottom: 12 }}>
          <span className="logo">₹</span> Money Manager
        </div>
        <p className="muted">Track your credit cards, plan smart purchases, and pay down debt.</p>
        <p style={{ marginTop: 24 }}>
          <a className="btn" href="/__catalyst/auth/signin">
            Sign in with Google
          </a>
        </p>
        <p className="muted" style={{ fontSize: 12, marginTop: 24 }}>
          Sign-in is provided by Zoho Catalyst Authentication.
        </p>
      </div>
    </div>
  );
}
