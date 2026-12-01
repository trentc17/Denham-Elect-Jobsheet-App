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
  in_review: 'In review',
  returned: 'Returned',
  approved: 'Approved',
  completed: 'Completed',
};

export const blankLabour = (date = todayISO(), name = '') =>
  ({ id: uid(), date, name, start: '', finish: '', travel: '', totalHours: '' });
export const blankMaterial = () => ({ id: uid(), quantity: '', description: '', supplier: '' });

export function newJob({ tradesperson = '' } = {}) {
  const today = todayISO();
  return normalizeJob({
    id: uid(),
    status: 'draft',
    details: { jobDate: today, tradesperson },
    labour: [blankLabour(today, tradesperson)],
    materials: [blankMaterial()],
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
    labour: (j.labour || []).map(l => ({ ...blankLabour(''), ...l, id: l.id || uid() })),
    materials: (j.materials || []).map(m => ({ ...blankMaterial(), ...m, id: m.id || uid() })),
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

const isBlank = obj => Object.entries(obj).every(([k, v]) => k === 'id' || k === 'date' || str(v).trim() === '');

/** Shape sent to save_job. Drops completely empty table rows. */
export function toSavePayload(job) {
  return {
    id: job.id,
    details: job.details,
    hours: job.hours,
    labour: job.labour.filter(l => !isBlank(l)),
    materials: job.materials.filter(m => !isBlank(m)),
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

export const isEditableStatus = status => status === 'draft' || status === 'returned';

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
  if (!job.signatures.denham.image) issues.push({ step: 2, field: 'denhamSig', message: 'Denham signature is missing' });
  if (!job.signatures.client.image) issues.push({ step: 2, field: 'clientSig', message: 'Client signature is missing', warning: true });
  if (!job.declaration) issues.push({ step: 2, field: 'declaration', message: 'Declaration has not been confirmed' });
  return issues;
}

export function jobTitle(job) {
  return job.details?.clientOrder?.trim() || job.details?.address?.trim() || 'Untitled job';
}
