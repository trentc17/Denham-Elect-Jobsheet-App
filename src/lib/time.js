// 12-hour time entry with am/pm, stored as 24-hour "HH:MM".

/** "14:30" → { text: '2:30', period: 'pm' } */
export function splitTime(value) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value || '');
  if (!m) return { text: '', period: null };
  const h = Number(m[1]);
  return { text: `${h % 12 || 12}:${m[2]}`, period: h >= 12 ? 'pm' : 'am' };
}

/** Typed hours/minutes (+ am/pm) → "HH:MM" 24-hour, or '' if not a full time yet. */
export function combineTime(text, period) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(text || '');
  if (!m) return '';
  let h = Number(m[1]);
  const min = Number(m[2]);
  if (min > 59 || h > 23) return '';
  if (h >= 1 && h <= 12 && period) h = period === 'am' ? (h === 12 ? 0 : h) : (h === 12 ? 12 : h + 12);
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}

// Working hours guess for a new time: 6–11 → am, 12 and 1–5 → pm.
export const guessPeriod = h => (h >= 6 && h <= 11 ? 'am' : 'pm');

