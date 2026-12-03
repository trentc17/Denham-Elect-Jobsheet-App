import { useId, useState } from 'react';
import { maskTime } from '../../lib/format';
import { splitTime as split, combineTime as combine, guessPeriod as guess } from '../../lib/time';

/**
 * Time typed with the number pad (730 → 7:30) with an am/pm switch beside it.
 * Stores the time as "HH:MM" (24-hour). A 24-hour time typed directly
 * (e.g. 1545) also works and sets the switch.
 */
export default function TimeField({ label, value, onChange, readOnly, className = '' }) {
  const id = useId();
  const init = split(value);
  const [text, setText] = useState(init.text);
  const [period, setPeriod] = useState(init.period);
  const [chosen, setChosen] = useState(Boolean(value)); // the user (or saved data) picked am/pm
  const [prev, setPrev] = useState(value);
  if (value !== prev) { // changed elsewhere (sync, another device)
    setPrev(value);
    if (combine(text, period) !== value) {
      const s = split(value);
      setText(s.text); setPeriod(s.period); setChosen(Boolean(value));
    }
  }

  const emit = (t, p) => {
    const v = combine(t, p);
    if (v || t === '') { setPrev(v); onChange(v); }
  };

  function type(raw) {
    const t = maskTime(raw);
    let p = period;
    const m = /^(\d{1,2}):(\d{2})$/.exec(t);
    if (m) {
      const h = Number(m[1]);
      if (h === 0 || h > 12) { p = h >= 12 ? 'pm' : 'am'; } // typed as 24-hour
      else if (!chosen) p = guess(h);
    }
    setText(t); setPeriod(p);
    emit(t, p);
  }

  function pick(p) {
    if (readOnly) return;
    setPeriod(p); setChosen(true);
    const m = /^(\d{1,2}):(\d{2})$/.exec(text);
    // A 24-hour time typed earlier becomes 12-hour once am/pm is chosen
    const t = m && (Number(m[1]) > 12 || Number(m[1]) === 0) ? `${Number(m[1]) % 12 || 12}:${m[2]}` : text;
    setText(t);
    emit(t, p);
  }

  const m = /^(\d{1,2}):(\d{2})$/.exec(text);
  const bad = text.length >= 3 && (!m || Number(m[2]) > 59 || Number(m[1]) > 23);
  return (
    <div className={`field time-field ${bad ? 'field-error' : ''} ${className}`}>
      <label htmlFor={id}>{label}</label>
      <div className="time-row">
        <input
          id={id}
          value={text}
          inputMode="numeric"
          autoComplete="off"
          placeholder="e.g. 730"
          maxLength={5}
          readOnly={readOnly}
          aria-invalid={bad || undefined}
          onChange={e => type(e.target.value)}
          onBlur={() => {
            const mm = /^(\d{1,2}):(\d{2})$/.exec(text);
            if (mm && Number(mm[1]) >= 1 && Number(mm[1]) <= 12) setText(`${Number(mm[1])}:${mm[2]}`);
          }}
        />
        <div className="seg seg-time" role="group" aria-label="am or pm">
          {['am', 'pm'].map(p => (
            <button key={p} type="button" className={`seg-btn ${period === p ? 'on on-time' : ''}`}
              aria-pressed={period === p} disabled={readOnly} onClick={() => pick(p)}>{p}</button>
          ))}
        </div>
      </div>
      {bad && <p className="field-msg error">Check the time, e.g. 730 or 1215</p>}
    </div>
  );
}

