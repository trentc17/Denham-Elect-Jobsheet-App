import { useId, useMemo, useState } from 'react';

/**
 * Job address with suggestions from past jobs (customers are remembered by
 * address). Picking one fills in the address, meter number and client email –
 * never the client name / order number, which changes from job to job.
 */
export default function AddressField({ value, onChange, onPick, customers, readOnly, error }) {
  const id = 'address';
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const norm = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const q = norm(value);
  const matches = useMemo(() => {
    if (q.length < 2) return [];
    return customers
      .filter(c => norm(c.address).includes(q) && norm(c.address) !== q)
      .sort((a, b) => Number(norm(b.address).startsWith(q)) - Number(norm(a.address).startsWith(q)))
      .slice(0, 6);
  }, [customers, q]);
  const show = open && !readOnly && matches.length > 0;
  const pick = c => { onPick(c); setOpen(false); setActive(-1); };

  return (
    <div className={`field field-wide suggest-field ${error ? 'field-error' : ''}`}>
      <label htmlFor={id}>Job address<span className="req" aria-hidden> *</span></label>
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
        <ul className="suggest-list" id={listId} role="listbox" aria-label="Past job addresses">
          {matches.map((c, i) => (
            <li key={c.address} role="option" aria-selected={i === active}>
              <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => pick(c)}>
                <strong>{c.address}</strong>
                {(c.meter_number || c.email) && <span className="muted small">{[c.meter_number && `Meter ${c.meter_number}`, c.email].filter(Boolean).join(' · ')}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="field-msg error">{error}</p>}
    </div>
  );
}
