import { fileAsDataUrl } from '../../lib/storage';

async function safe(path) {
  if (!path) return null;
  try { return await fileAsDataUrl(path); } catch { return null; }
}

/** Fetch every image the PDF needs as a data URL (works for local drafts too). */
async function collectImages(job) {
  const [map, denham, client, ...photos] = await Promise.all([
    safe(job.map.image),
    safe(job.signatures.denham.image),
    safe(job.signatures.client.image),
    ...job.photos.map(p => safe(p.path)),
  ]);
  const byId = {};
  job.photos.forEach((p, i) => { byId[p.id] = photos[i]; });
  return { map, denham, client, photos: byId };
}

/**
 * Build the job sheet PDF in the browser and return it as a Blob.
 * The PDF library is loaded on demand so it doesn't slow down start-up.
 * variant: 'draft' (preview, watermarked) | 'submitted' (no pricing) | 'approved' (with pricing)
 */
export async function generateJobPdf({ job, settings, totals = null, variant = 'submitted' }) {
  const [{ pdf }, { default: JobSheetDocument }, images] = await Promise.all([
    import('@react-pdf/renderer'),
    import('./JobSheetDocument'),
    collectImages(job),
  ]);
  const { createElement } = await import('react');
  const label = {
    draft: 'Preview – not yet submitted',
    submitted: `Submitted version ${Math.max(1, job.submissionVersion || 1)}`,
    approved: 'Approved',
  }[variant];
  const doc = createElement(JobSheetDocument, {
    job,
    settings,
    images,
    totals: variant === 'approved' ? totals : null,
    variantLabel: label,
    watermark: variant === 'draft' ? 'PREVIEW' : '',
  });
  return pdf(doc).toBlob();
}

/** e.g. "INV-1042 Smith Renovations 2026-12-03 approved.pdf" (invoice number when there is one). */
export function pdfFileName(job, variant, invoiceNumber = '') {
  const clean = v => String(v || '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
  const who = clean(job.details.clientOrder || job.details.address || 'Job sheet').slice(0, 40);
  return [clean(invoiceNumber).slice(0, 30), who, job.details.jobDate, variant].filter(Boolean).join(' ') + '.pdf';
}

/** Save/open a PDF Blob. Works on iPhone Safari (opens the share/preview sheet). */
export function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
