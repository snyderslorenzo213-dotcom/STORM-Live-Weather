import { useEffect } from 'react';
import { Icon } from './Icons.jsx';

export function Sheet({ open, onClose, title, children, footer }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="sheet-backdrop" onClick={onClose} role="presentation">
      <div
        className="sheet"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="sheet__grabber" />
        <div className="sheet__head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="close" size={18} />
          </button>
        </div>
        <div className="sheet__body">{children}</div>
        {footer ? <div className="sheet__footer">{footer}</div> : null}
      </div>
    </div>
  );
}

export function Toggle({ checked, onChange, label, hint, disabled }) {
  return (
    <label className={`toggle-row${disabled ? ' is-disabled' : ''}`}>
      <span className="toggle-row__text">
        <span className="toggle-row__label">{label}</span>
        {hint ? <span className="toggle-row__hint">{hint}</span> : null}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={Boolean(checked)}
        aria-label={label}
        className={`switch${checked ? ' is-on' : ''}`}
        onClick={() => !disabled && onChange(!checked)}
        disabled={disabled}
      >
        <span className="switch__dot" />
      </button>
    </label>
  );
}

export function Slider({ label, value, onChange, min = 0, max = 100, hint }) {
  return (
    <label className="slider">
      <span className="slider__top">
        <span>{label}</span>
        <span className="slider__value">{value}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        style={{ '--fill': ((value - min) / (max - min)) * 100 }}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      {hint ? <span className="slider__hint">{hint}</span> : null}
    </label>
  );
}

export function Chip({ active, onClick, children, tone = 'default' }) {
  return (
    <button
      type="button"
      className={`chip${active ? ' is-active' : ''}${tone === 'accent' ? ' chip--accent' : ''}`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function Field({ label, hint, ...props }) {
  return (
    <label className="field">
      {label ? <span className="field__label">{label}</span> : null}
      <input {...props} />
      {hint ? <span className="field__hint">{hint}</span> : null}
    </label>
  );
}

export function Card({ title, action, children, className = '' }) {
  return (
    <section className={`card ${className}`.trim()}>
      {title || action ? (
        <header className="card__head">
          <h3>{title}</h3>
          {action}
        </header>
      ) : null}
      {children}
    </section>
  );
}

export function EmptyState({ icon, title, children }) {
  return (
    <div className="empty">
      <span className="empty__icon">
        <Icon name={icon} size={22} />
      </span>
      <p className="empty__title">{title}</p>
      {children ? <p className="empty__body">{children}</p> : null}
    </div>
  );
}
