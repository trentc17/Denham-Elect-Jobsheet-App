import { useId, useMemo, useState } from 'react';

/**
 * Client name / order # with suggestions from past jobs. Picking one fills in
 * the address and email too.
 */
export default function CustomerField({ value, onChange, onPick, customers, readOnly, error }) {
  const id = 'clientOrder';
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const q = value.trim().toLowerCase();
  const matches = useMemo(() => {
    if (q.length < 2) return [];
    return customers
      .filter(c => c.client_order.toLowerCase().includes(q) && c.client_order.toLowerCase() !== q)
      .sort((a, b) => Number(b.client_order.toLowerCase().startsWith(q)) - Number(a.client_order.toLowerCase().startsWith(q)))
      .slice(0, 6);
  }, [customers, q]);
  const show = open && !readOnly && matches.length > 0;

  const pick = c => { onPick(c); setOpen(false); setActive(-1); };

  return (
    <div className={`field suggest-field ${error ? 'field-error' : ''}`}>
      <label htmlFor={id}>Client name / Order #<span className="req" aria-hidden> *</span></label>
      <input
        id={id}
        value={value}
        readOnly={readOnly}
        autoComplete="off"
        role="combobox"
        aria-expanded={show}
        aria-controls={listId}
        aria-invalid={error ? true : undefined}
        onChange={e => { onChange(e.target.value); setOpen(true); setActive(-1); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={e => {
          if (!show) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(a + 1, matches.length - 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
          if (e.key === 'Enter' && active >= 0) { e.preventDefault(); pick(matches[active]); }
          if (e.key === 'Escape') setOpen(false);
        }}
      />
      {show && (
        <ul className="suggest-list" id={listId} role="listbox" aria-label="Past customers">
          {matches.map((c, i) => (
            <li key={c.client_order} role="option" aria-selected={i === active}>
              <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => pick(c)}>
                <strong>{c.client_order}</strong>
                {(c.address || c.email) && <span className="muted small">{[c.address, c.email].filter(Boolean).join(' · ')}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="field-msg error">{error}</p>}
    </div>
  );
}
