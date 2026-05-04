import { useEffect, useRef, useState } from 'react';

// Global imperative toast manager. Call `toast({ message, action, onAction, duration })`
// — returns a dismiss fn. Mount <ToastHost /> once near the app root.
let _emit = null;
let _seq = 1;

export function toast(options = {}) {
  const id = _seq++;
  if (_emit) _emit({ ...options, id });
  return () => _emit && _emit({ id, _dismiss: true });
}

export default function ToastHost() {
  const [items, setItems] = useState([]);
  const timers = useRef({});

  useEffect(() => {
    _emit = (m) => {
      if (m._dismiss) {
        setItems((prev) => prev.filter((x) => x.id !== m.id));
        if (timers.current[m.id]) {
          clearTimeout(timers.current[m.id]);
          delete timers.current[m.id];
        }
        return;
      }
      setItems((prev) => [...prev, m]);
      const dur = m.duration ?? 6000;
      if (dur > 0) {
        timers.current[m.id] = setTimeout(() => {
          setItems((prev) => prev.filter((x) => x.id !== m.id));
          delete timers.current[m.id];
        }, dur);
      }
    };
    return () => {
      _emit = null;
      Object.values(timers.current).forEach(clearTimeout);
      timers.current = {};
    };
  }, []);

  function dismiss(id) {
    setItems((prev) => prev.filter((x) => x.id !== id));
    if (timers.current[id]) {
      clearTimeout(timers.current[id]);
      delete timers.current[id];
    }
  }

  const centerItems = items.filter((t) => t.placement === 'center');
  const bottomItems = items.filter((t) => t.placement !== 'center');

  const cardStyle = {
    background: 'var(--panel)',
    border: '1px solid var(--border-strong)',
    borderRadius: 12,
    padding: '12px 16px',
    boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    color: 'var(--text)',
    minWidth: 280,
    maxWidth: 480,
    pointerEvents: 'auto',
    fontSize: 14,
    animation: 'fadeIn 0.15s ease',
  };

  return (
    <>
    {centerItems.length > 0 && (
      <div
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 110,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          pointerEvents: 'none',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {centerItems.map((t) => (
            <div key={t.id} style={cardStyle} role="status">
              <span style={{ flex: 1 }}>{t.message}</span>
              {t.action && (
                <button
                  type="button"
                  className="btn small"
                  onClick={() => {
                    if (t.onAction) t.onAction();
                    dismiss(t.id);
                  }}
                  style={{ padding: '4px 10px' }}
                >
                  {t.action}
                </button>
              )}
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                aria-label="Dismiss"
                style={{
                  background: 'transparent',
                  color: 'var(--muted)',
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: 18,
                  lineHeight: 1,
                  padding: 0,
                }}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      </div>
    )}
    <div
      style={{
        position: 'fixed',
        bottom: 16,
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 100,
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        pointerEvents: 'none',
      }}
    >
      {bottomItems.map((t) => (
        <div
          key={t.id}
          style={cardStyle}
          role="status"
        >
          <span style={{ flex: 1 }}>{t.message}</span>
          {t.action && (
            <button
              type="button"
              className="btn small"
              onClick={() => {
                if (t.onAction) t.onAction();
                dismiss(t.id);
              }}
              style={{ padding: '4px 10px' }}
            >
              {t.action}
            </button>
          )}
          <button
            type="button"
            onClick={() => dismiss(t.id)}
            aria-label="Dismiss"
            style={{
              background: 'transparent',
              color: 'var(--muted)',
              border: 'none',
              cursor: 'pointer',
              fontSize: 18,
              lineHeight: 1,
              padding: 0,
            }}
          >
            ×
          </button>
        </div>
      ))}
    </div>
    </>
  );
}
