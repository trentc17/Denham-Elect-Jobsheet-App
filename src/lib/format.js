const aud = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' });

/** Parse user-entered money/number text ("$1,234.50") into a number, or null. */
export function parseNumber(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const cleaned = String(value).replace(/[$,\s]/g, '');
  if (cleaned === '' || cleaned === '.' || cleaned === '-') return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/** Whole cents from a number or text, rounding half away from zero. */
export function toCents(value) {
  const n = parseNumber(value);
  if (n === null) return null;
  return Math.sign(n) * Math.round(Math.abs(n) * 100 + 1e-9);
}

export function formatAUD(value, { blankIfEmpty = true } = {}) {
  const n = parseNumber(value);
  if (n === null) return blankIfEmpty ? '' : aud.format(0);
  return aud.format(n);
}

export function formatCents(cents) {
  if (cents === null || cents === undefined) return '';
  return aud.format(cents / 100);
}

/** ISO yyyy-mm-dd → dd/mm/yyyy (Australian). */
export function formatDate(value) {
  if (!value) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleDateString('en-AU');
}

export function formatDateTime(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-AU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function todayISO() {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Keep only characters valid in a decimal number while typing. */
export function sanitizeDecimal(value) {
  let v = String(value ?? '').replace(/[^0-9.]/g, '');
  const i = v.indexOf('.');
  if (i !== -1) v = v.slice(0, i + 1) + v.slice(i + 1).replace(/\./g, '');
  return v;
}

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${Math.round(n / 1024)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(n < 10 * 1024 ** 2 ? 1 : 0)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

/** "14:30" → "2:30 pm", "09:05" → "9:05 am". Anything else is returned unchanged. */
export function formatTime12(value) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(value ?? '').trim());
  if (!m) return String(value ?? '');
  const h = Number(m[1]);
  if (h > 23 || Number(m[2]) > 59) return String(value);
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'am' : 'pm'}`;
}

/**
 * Typed time entry: digits only, colon added automatically.
 * "7" → "7", "73" → "7:3", "730" → "7:30", "1530" → "15:30" (24-hour).
 */
export function maskTime(raw) {
  const d = String(raw ?? '').replace(/\D/g, '').slice(0, 4);
  if (d.length <= 2) return d;
  return `${d.slice(0, d.length - 2)}:${d.slice(-2)}`;
}

/** A finished time as "HH:MM" (24-hour), or '' if it isn't a valid time yet. */
export function normalizeTime(value) {
  const m = /^(\d{1,2}):?(\d{2})$/.exec(String(value ?? '').trim());
  if (!m) return '';
  const h = Number(m[1]), min = Number(m[2]);
  if (h > 23 || min > 59) return '';
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}
