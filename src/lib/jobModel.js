import { todayISO } from './format';
import { ALL_CHECK_ITEMS } from '../data/checklist';

export const uid = () =>
  (globalThis.crypto?.randomUUID?.() ??
    'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const r = (Math.random() * 16) | 0;
      return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
    }));

export const STATUS_LABELS = {
  draft: 'Draft',
  submitted: 'Submitted',
  in_review: 'Submitted', // opened by the office – shown the same as a new submission
  returned: 'Returned',
  approved: 'Approved',
  completed: 'Completed',
};

/** "Sam Sparks" → "Sam S." (labour rows show first name and last initial). */
export function shortName(name) {
  const parts = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return parts[0] || '';
  return `${parts[0]} ${parts[parts.length - 1].charAt(0).toUpperCase()}.`;
}

export const blankLabour = (date = todayISO(), name = '', workerId = '') =>
  ({ id: uid(), date, name, workerId, start: '', finish: '', travel: '', totalHours: '' });
/** The day after a YYYY-MM-DD date (calendar arithmetic, no time zones). */
export function nextDay(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return todayISO();
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1));
  return d.toISOString().slice(0, 10);
}

/**
 * Rows for the next day of a multi-day job: the same people as on the latest
 * day so far (start/finish/travel left blank), dated the day after it.
 */
export function labourForNextDay(labour, fallbackDate) {
  const dates = labour.map(l => l.date).filter(Boolean).sort();
  const last = dates[dates.length - 1] || fallbackDate || todayISO();
  const date = nextDay(last);
  const seen = new Set();
  const rows = [];
  for (const l of labour.filter(r => r.date === last)) {
    const key = l.workerId || l.name.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    rows.push(blankLabour(date, l.name, l.workerId));
  }
  return rows.length ? rows : [blankLabour(date)];
}

/** Day number (1, 2, 3…) for each date, in date order. */
export function labourDayNumbers(labour) {
  const dates = [...new Set(labour.map(l => l.date).filter(Boolean))].sort();
  return new Map(dates.map((d, i) => [d, i + 1]));
}

export const blankMaterial = () => ({ id: uid(), quantity: '', description: '', supplier: '' });
export const blankSundry = () => ({ id: uid(), description: '', amount: '' });

/** Trade roles (set by an administrator on each user) and the labour line each one charges to. */
export const TRADE_ROLES = [
  { value: 'tradesman', label: 'Tradesman', hoursKey: 'tradesman' },
  { value: 'senior_apprentice', label: 'Senior Apprentice', hoursKey: 'seniorApprentice' },
  { value: 'apprentice', label: 'Junior Apprentice', hoursKey: 'apprentice' },
];

/**
 * Labour-line hours worked out from the labour rows, using each linked team
 * member's trade role. Returns null when no row is linked to someone with a
 * trade role (the hours are then left for the electrician to fill in).
 */
export function hoursFromLabour(labour, team = []) {
  const roleOf = new Map(team.map(t => [t.id, t.trade_role]));
  const sums = { tradesman: 0, seniorApprentice: 0, apprentice: 0 };
  let any = false;
  for (const row of labour) {
    const role = TRADE_ROLES.find(r => r.value === roleOf.get(row.workerId));
    if (!role) continue;
    any = true;
    const h = Number(String(row.totalHours || '').replace(/[^0-9.]/g, ''));
    if (Number.isFinite(h)) sums[role.hoursKey] += h;
  }
  if (!any) return null;
  const fmt = n => (n > 0 ? String(Math.round(n * 100) / 100) : '');
  return { tradesman: fmt(sums.tradesman), seniorApprentice: fmt(sums.seniorApprentice), apprentice: fmt(sums.apprentice) };
}

/** Apply hoursFromLabour() to a job, leaving hours alone if nothing is linked. */
export function withAutoHours(job, team) {
  const hours = hoursFromLabour(job.labour, team);
  return hours ? { ...job, hours } : job;
}

export function newJob({ tradesperson = '', workerId = '' } = {}) {
  const today = todayISO();
  return normalizeJob({
    id: uid(),
    status: 'draft',
    details: { jobDate: today, tradesperson },
    labour: [blankLabour(today, shortName(tradesperson), workerId)],
    materials: [blankMaterial()],
    sundries: [],
    signatures: { denham: { date: today }, client: { date: today } },
  });
}

const str = v => (v === null || v === undefined ? '' : String(v));

/** Fill in every field so the editor never sees undefined. */
export function normalizeJob(j = {}) {
  const d = j.details || {};
  const c = j.checks || {};
  const r = c.readings || {};
  const sig = s => ({ namePosition: str(s?.namePosition), date: str(s?.date), image: s?.image || null });
  return {
    id: j.id,
    jobNumber: j.jobNumber || '',
    status: j.status || 'draft',
    createdBy: j.createdBy || null,
    creatorName: j.creatorName || '',
    createdAt: j.createdAt || null,
    updatedAt: j.updatedAt || null,
    submittedAt: j.submittedAt || null,
    editedAfterSubmitAt: j.editedAfterSubmitAt || null,
    submissionVersion: j.submissionVersion || 0,
    approvedAt: j.approvedAt || null,
    completedAt: j.completedAt || null,
    returnComments: j.returnComments || '',
    details: {
      meterNumber: str(d.meterNumber), tradesperson: str(d.tradesperson),
      clientOrder: str(d.clientOrder), safetyCertificate: str(d.safetyCertificate),
      address: str(d.address), jobDate: str(d.jobDate), description: str(d.description),
      email: str(d.email),
    },
    hours: {
      tradesman: str(j.hours?.tradesman), seniorApprentice: str(j.hours?.seniorApprentice),
      apprentice: str(j.hours?.apprentice),
    },
    labour: (j.labour || []).map(l => ({ ...blankLabour(''), ...l, workerId: l.workerId || '', id: l.id || uid() })),
    materials: (j.materials || []).map(m => ({ ...blankMaterial(), ...m, id: m.id || uid() })),
    sundries: (j.sundries || []).map(x => ({ ...blankSundry(), ...x, amount: str(x.amount), id: x.id || uid() })),
    checks: {
      results: { ...(c.results || {}) },
      readings: {
        earthResistance: str(r.earthResistance), earthFaultLoop: str(r.earthFaultLoop),
        rcdTripTime: str(r.rcdTripTime), menAN: str(r.menAN), menAE: str(r.menAE), menNE: str(r.menNE),
      },
      comments: str(c.comments),
    },
    map: { notes: str(j.map?.notes), image: j.map?.image || null },
    photos: (j.photos || []).map(p => ({ id: p.id || uid(), path: p.path, caption: str(p.caption) })),
    signatures: { denham: sig(j.signatures?.denham), client: sig(j.signatures?.client) },
    declaration: Boolean(j.declaration),
    pdfs: j.pdfs || [],
  };
}

const isBlank = obj => Object.entries(obj).every(([k, v]) => k === 'id' || k === 'date' || k === 'workerId' || str(v).trim() === '');

/** Shape sent to save_job. Drops completely empty table rows. */
export function toSavePayload(job) {
  return {
    id: job.id,
    details: job.details,
    hours: job.hours,
    labour: job.labour.filter(l => !isBlank(l)),
    materials: job.materials.filter(m => !isBlank(m)),
    sundries: job.sundries.filter(x => !isBlank(x)),
    checks: job.checks,
    map: { notes: job.map.notes, image: storedOnly(job.map.image) },
    photos: job.photos.filter(p => p.path && !p.path.startsWith('data:')),
    signatures: {
      denham: { ...job.signatures.denham, image: storedOnly(job.signatures.denham.image) },
      client: { ...job.signatures.client, image: storedOnly(job.signatures.client.image) },
    },
    declaration: job.declaration,
  };
}

function storedOnly(v) {
  return v && !String(v).startsWith('data:') ? v : null;
}

/** Electricians can keep editing their job until the office approves it. */
export const isEditableStatus = status => ['draft', 'returned', 'submitted', 'in_review'].includes(status);

export function checkProgress(job) {
  const results = job.checks.results;
  const marked = ALL_CHECK_ITEMS.filter(i => results[i.id] === 'OK' || results[i.id] === 'N/A').length;
  const ok = ALL_CHECK_ITEMS.filter(i => results[i.id] === 'OK').length;
  return { marked, ok, na: marked - ok, total: ALL_CHECK_ITEMS.length };
}

/** Problems that should be fixed (or acknowledged) before submitting. */
export function validateForSubmit(job) {
  const issues = [];
  const d = job.details;
  if (!d.address.trim()) issues.push({ step: 0, field: 'address', message: 'Job address is missing' });
  if (!d.clientOrder.trim()) issues.push({ step: 0, field: 'clientOrder', message: 'Client name / order # is missing' });
  if (!d.tradesperson.trim()) issues.push({ step: 0, field: 'tradesperson', message: 'Tradesman is missing' });
  if (!d.description.trim()) issues.push({ step: 0, field: 'description', message: 'Job description is missing' });
  if (!job.labour.some(l => !isBlank(l))) issues.push({ step: 0, field: 'labour', message: 'No labour has been recorded' });
  const { marked, total } = checkProgress(job);
  if (marked < total) issues.push({ step: 1, field: 'checks', message: `${total - marked} installation check${total - marked === 1 ? '' : 's'} not marked OK or N/A`, warning: true });
  if (!job.signatures.client.image) issues.push({ step: 2, field: 'clientSig', message: 'Client signature is missing', warning: true });
  if (!job.declaration) issues.push({ step: 2, field: 'declaration', message: 'Declaration has not been confirmed' });
  return issues;
}

export function jobTitle(job) {
  return job.details?.clientOrder?.trim() || job.details?.address?.trim() || 'Untitled job';
}
