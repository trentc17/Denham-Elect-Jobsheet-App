import { useState } from 'react';
import { Field } from '../../components/ui';
import { maskTime, normalizeTime, formatTime12 } from '../../lib/format';

/**
 * Time typed with the number pad (24-hour): 0730 → 07:30, 1545 → 15:45.
 * Shows the am/pm time underneath so it's easy to check.
 */
export default function TimeField({ label, value, onChange, readOnly, className }) {
  const [text, setText] = useState(value || '');
  const [prev, setPrev] = useState(value);
  if (value !== prev) { // changed elsewhere (sync, another device)
    setPrev(value);
    if (normalizeTime(text) !== value) setText(value || '');
  }
  const done = normalizeTime(text);
  const bad = text.length >= 3 && !done;
  return (
    <Field
      label={label}
      value={text}
      inputMode="numeric"
      autoComplete="off"
      placeholder="e.g. 0730"
      readOnly={readOnly}
      className={className}
      maxLength={5}
      error={bad ? 'Use 24-hour time, e.g. 0730 or 1545' : undefined}
      hint={!bad && done ? formatTime12(done) : undefined}
      onChange={v => {
        const masked = maskTime(v);
        setText(masked);
        const t = normalizeTime(masked);
        if (t || masked === '') { setPrev(t); onChange(t); }
      }}
      onBlur={() => { if (done && done !== text) setText(done); }}
    />
  );
}
