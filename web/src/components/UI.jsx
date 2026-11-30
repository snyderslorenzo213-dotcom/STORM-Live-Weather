import React, { useEffect } from 'react';
import { XIcon } from './Icons';

export function Modal({ title, onClose, children, footer, wide }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal" style={wide ? { maxWidth: 760 } : undefined} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h3>{title}</h3>
          <div className="spacer" />
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close">
            <XIcon />
          </button>
        </div>
        {children}
        {footer ? <div style={{ marginTop: 18 }}>{footer}</div> : null}
      </div>
    </div>
  );
}

export function Toggle({ checked, onChange, label, hint, disabled }) {
  return (
    <label className="toggle" style={{ opacity: disabled ? 0.55 : 1 }}>
      <input type="checkbox" checked={!!checked} onChange={(e) => onChange?.(e.target.checked)} disabled={disabled} />
      <span className="track" />
      <span>
        <span style={{ fontSize: 13.5 }}>{label}</span>
        {hint ? <span className="tiny muted" style={{ display: 'block' }}>{hint}</span> : null}
      </span>
    </label>
  );
}

export function Field({ label, hint, children }) {
  return (
    <div className="field">
      <label>{label}</label>
      {children}
      {hint ? <span className="tiny muted">{hint}</span> : null}
    </div>
  );
}

export function StatusPill({ status }) {
  if (!status) return <span className="pill plain">Checking…</span>;
  if (status.status === 'ready') return <span className="pill ok"><span className="dot" />Ready</span>;
  if (status.status === 'needs_provider') return <span className="pill warn"><span className="dot" />Needs a provider</span>;
  if (status.status === 'needs_key') return <span className="pill warn"><span className="dot" />Needs an API key</span>;
  if (status.status === 'needs_runtime') return <span className="pill warn"><span className="dot" />No local runtime</span>;
  if (status.status === 'optional') return <span className="pill plain">Optional</span>;
  if (status.status === 'requires_android') return <span className="pill info">Android app</span>;
  if (status.status === 'ci_only') return <span className="pill plain">CI build</span>;
  if (status.status === 'offline') return <span className="pill bad"><span className="dot" />Offline</span>;
  return <span className="pill plain">{status.status}</span>;
}
