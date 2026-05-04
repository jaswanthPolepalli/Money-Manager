import { useEffect, useState } from 'react';

// Global imperative confirm dialog. Call `confirmDialog({ title, message, confirmLabel, danger })`
// — returns a Promise<boolean>. Mount <ConfirmDialogHost /> once near the app root.
let _emit = null;

export function confirmDialog(options = {}) {
  return new Promise((resolve) => {
    if (!_emit) {
      // Fallback to native confirm if host isn't mounted yet.
      // eslint-disable-next-line no-alert
      resolve(window.confirm(options.message || options.title || 'Are you sure?'));
      return;
    }
    _emit({ ...options, resolve });
  });
}

export default function ConfirmDialogHost() {
  const [state, setState] = useState(null);

  useEffect(() => {
    _emit = (s) => setState(s);
    return () => {
      _emit = null;
    };
  }, []);

  // Close on Escape.
  useEffect(() => {
    if (!state) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') close(false);
      if (e.key === 'Enter') close(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  function close(value) {
    if (!state) return;
    state.resolve(value);
    setState(null);
  }

  if (!state) return null;
  const {
    title = 'Are you sure?',
    message,
    confirmLabel = 'Confirm',
    cancelLabel = 'Cancel',
    danger = false,
  } = state;

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => e.target === e.currentTarget && close(false)}
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-title"
    >
      <div className="modal" style={{ maxWidth: 440 }}>
        <h2 id="confirm-title" style={{ marginTop: 0 }}>
          {title}
        </h2>
        {message && (
          <p style={{ color: 'var(--muted)', lineHeight: 1.5, marginTop: 4 }}>
            {message}
          </p>
        )}
        <div className="form-actions" style={{ marginTop: 18 }}>
          <button
            type="button"
            className={'btn' + (danger ? ' danger' : '')}
            onClick={() => close(true)}
            autoFocus
          >
            {confirmLabel}
          </button>
          <button
            type="button"
            className="btn secondary"
            onClick={() => close(false)}
          >
            {cancelLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
