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

export function pdfFileName(job, variant) {
  const who = (job.details.clientOrder || job.details.address || 'job').replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  return `${job.jobNumber || 'Job'}-${who}-${variant}.pdf`;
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
