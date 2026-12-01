import { useEffect, useId, useRef } from 'react';
import Icon from './Icon';
import { STATUS_LABELS } from '../lib/jobModel';

export function Button({ variant = 'secondary', size, icon, iconRight, loading, disabled, children, className = '', ...props }) {
  // `disabled` is taken out of props and applied last so a caller's
  // disabled={false} can never re-enable a button while it is loading.
  return (
    <button
      type="button"
      className={`btn btn-${variant} ${size ? `btn-${size}` : ''} ${className}`}
      {...props}
      disabled={Boolean(loading || disabled)}
      aria-busy={loading ? true : undefined}
    >
      {loading ? <span className="spinner spinner-sm" aria-hidden /> : icon && <Icon name={icon} />}
      {children && <span>{children}</span>}
      {iconRight && !loading && <Icon name={iconRight} />}
    </button>
  );
}

export function Field({
  label, value, onChange, type = 'text', multiline = false, rows = 3, hint, error,
  wide = false, inputMode, placeholder, readOnly, required, autoComplete, className = '', id: idProp, ...rest
}) {
  const autoId = useId();
  const id = idProp || autoId;
  const common = {
    id,
    value: value ?? '',
    onChange: e => onChange?.(e.target.value),
    placeholder,
    readOnly,
    required,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': hint || error ? `${id}-msg` : undefined,
    ...rest,
  };
  return (
    <div className={`field ${wide ? 'field-wide' : ''} ${error ? 'field-error' : ''} ${className}`}>
      {label && <label htmlFor={id}>{label}{required && <span className="req" aria-hidden> *</span>}</label>}
      {multiline
        ? <textarea rows={rows} {...common} />
        : <input type={type} inputMode={inputMode} autoComplete={autoComplete} {...common} />}
      {(error || hint) && <p id={`${id}-msg`} className={error ? 'field-msg error' : 'field-msg'}>{error || hint}</p>}
    </div>
  );
}

export function Section({ title, subtitle, actions, children, className = '', id, tone }) {
  return (
    <section className={`card ${tone ? `card-${tone}` : ''} ${className}`} id={id}>
      {(title || actions) && (
        <header className="card-head">
          <div>
            {title && <h3>{title}</h3>}
            {subtitle && <p>{subtitle}</p>}
          </div>
          {actions && <div className="card-actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export function StatusBadge({ status }) {
  return <span className={`badge badge-${status}`}>{STATUS_LABELS[status] || status}</span>;
}

export function Spinner({ label = 'Loading…' }) {
  return (
    <div className="loading" role="status">
      <span className="spinner" aria-hidden />
      <span>{label}</span>
    </div>
  );
}

export function EmptyState({ icon = 'file', title, children, action }) {
  return (
    <div className="empty">
      <div className="empty-icon"><Icon name={icon} size={26} /></div>
      <h4>{title}</h4>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function Notice({ tone = 'info', icon, title, children, action }) {
  return (
    <div className={`notice notice-${tone}`} role={tone === 'danger' ? 'alert' : undefined}>
      {icon && <Icon name={icon} size={20} />}
      <div className="notice-body">
        {title && <strong>{title}</strong>}
        {children && <div>{children}</div>}
      </div>
      {action}
    </div>
  );
}

export function Modal({ open, title, onClose, children, footer, size = 'md', dismissable = true }) {
  const ref = useRef(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={`modal modal-${size}`}
      onCancel={e => { e.preventDefault(); if (dismissable) onClose?.(); }}
      onClick={e => { if (dismissable && e.target === ref.current) onClose?.(); }}
    >
      {open && (
        <div className="modal-inner">
          <header className="modal-head">
            <h3>{title}</h3>
            {dismissable && <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="x" /></button>}
          </header>
          <div className="modal-body">{children}</div>
          {footer && <footer className="modal-foot">{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}

export function ConfirmDialog({ open, title, children, confirmLabel = 'Confirm', tone = 'primary', onConfirm, onCancel, loading }) {
  return (
    <Modal
      open={open}
      title={title}
      onClose={onCancel}
      size="sm"
      footer={<>
        <Button onClick={onCancel} disabled={loading}>Cancel</Button>
        <Button variant={tone} onClick={onConfirm} loading={loading}>{confirmLabel}</Button>
      </>}
    >
      {children}
    </Modal>
  );
}

const SAVE_TEXT = {
  idle: '',
  pending: 'Saving…',
  saving: 'Saving…',
  saved: 'All changes saved',
  offline: 'Offline – saved on this device',
  error: 'Not synced yet – retrying',
  locked: 'Locked – submitted',
};

export function SaveIndicator({ state, error }) {
  if (!state || state === 'idle') return null;
  const icon = state === 'offline' || state === 'error' ? 'cloudOff' : state === 'saved' ? 'cloud' : null;
  return (
    <span className={`save-indicator save-${state}`} title={error || undefined} aria-live="polite">
      {icon ? <Icon name={icon} size={15} /> : <span className="spinner spinner-xs" aria-hidden />}
      {SAVE_TEXT[state]}
    </span>
  );
}
