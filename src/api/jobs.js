import { supabase } from '../lib/supabase';
import { toSavePayload, uid } from '../lib/jobModel';
import { isDataUrl } from '../lib/images';
import { uploadDataUrl, uploadFile, removeJobFiles } from '../lib/storage';

function unwrap({ data, error }) {
  if (error) throw error;
  return data;
}

export async function getJob(id) {
  return unwrap(await supabase.rpc('get_job', { p_job_id: id }));
}

export async function listMyJobs(userId) {
  return unwrap(await supabase
    .from('jobs')
    .select('id, job_number, status, client_order, address, job_date, updated_at, submitted_at, return_comments')
    .eq('created_by', userId)
    .order('updated_at', { ascending: false }));
}

/** Every draft on the team (anyone's), newest first. */
export async function listTeamDrafts() {
  return unwrap(await supabase.rpc('team_drafts'));
}

/** Become the owner of someone else's draft so you can finish and submit it. */
export async function takeOverDraft(id) {
  return unwrap(await supabase.rpc('take_over_draft', { p_job_id: id }));
}

export async function deleteDraft(id) {
  await removeJobFiles(id).catch(() => {}); // must run while the draft still exists
  const rows = unwrap(await supabase.from('jobs').delete().eq('id', id).eq('status', 'draft').select('id'));
  if (!rows.length) throw new Error('Only drafts can be deleted.');
}

const TEAM_CACHE = 'denham-team';

/** Active team members with their trade roles (for the labour picker). Cached for offline use. */
export async function listTeam() {
  try {
    const team = unwrap(await supabase.rpc('team_members'));
    try { localStorage.setItem(TEAM_CACHE, JSON.stringify(team)); } catch { /* storage unavailable */ }
    return team;
  } catch (e) {
    try {
      const cached = JSON.parse(localStorage.getItem(TEAM_CACHE) || 'null');
      if (Array.isArray(cached)) return cached;
    } catch { /* storage unavailable */ }
    throw e;
  }
}

/** Call a list-returning function, caching the result on the device for offline use. */
async function cachedRpc(fn, cacheKey) {
  try {
    const rows = unwrap(await supabase.rpc(fn));
    try { localStorage.setItem(cacheKey, JSON.stringify(rows)); } catch { /* storage unavailable */ }
    return rows;
  } catch (e) {
    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
      if (Array.isArray(cached)) return cached;
    } catch { /* storage unavailable */ }
    throw e;
  }
}

/** Remembered site details per address (address, meter_number, email), for suggestions while typing. */
export const customerSuggestions = () => cachedRpc('customer_suggestions', 'denham-customers');
/** Materials used before (description, supplier, uses), most used first. */
export const materialSuggestions = () => cachedRpc('material_suggestions', 'denham-materials');

export async function getAppSettings() {
  const { data } = await supabase.from('app_settings').select('*').maybeSingle();
  return data || { company_name: 'Denham Electrical Pty Ltd', licence_number: 'EC15143', abn: '', terms_text: '' };
}

/** Collect every image still held only on this device (as a data URL). */
function pendingAssets(job) {
  const list = [];
  for (const p of job.photos) if (isDataUrl(p.path)) list.push({ dataUrl: p.path, path: `${job.id}/photos/${p.id}.jpg` });
  if (isDataUrl(job.map.image)) list.push({ dataUrl: job.map.image, path: `${job.id}/map/${uid()}.png` });
  for (const party of ['denham', 'client']) {
    const img = job.signatures[party].image;
    if (isDataUrl(img)) list.push({ dataUrl: img, path: `${job.id}/signatures/${party}-${uid()}.png` });
  }
  return list;
}

/** Replace data URLs that have been uploaded with their storage paths. */
export function applyUploads(job, replacements) {
  if (!replacements.size) return job;
  const swap = v => (replacements.has(v) ? replacements.get(v) : v);
  return {
    ...job,
    photos: job.photos.map(p => ({ ...p, path: swap(p.path) })),
    map: { ...job.map, image: swap(job.map.image) },
    signatures: {
      denham: { ...job.signatures.denham, image: swap(job.signatures.denham.image) },
      client: { ...job.signatures.client, image: swap(job.signatures.client.image) },
    },
  };
}

/**
 * Save the whole job to the cloud. The job row is written first (storage
 * rules need it to exist), then any new images are uploaded and the job is
 * saved again with their paths. Returns { result, replacements }.
 */
export async function saveJobRemote(job) {
  let result = unwrap(await supabase.rpc('save_job', { p_job: toSavePayload(job) }));
  const assets = pendingAssets(job);
  const replacements = new Map();
  if (assets.length) {
    for (const a of assets) {
      await uploadDataUrl(a.path, a.dataUrl);
      replacements.set(a.dataUrl, a.path);
    }
    const updated = applyUploads(job, replacements);
    result = unwrap(await supabase.rpc('save_job', { p_job: toSavePayload(updated) }));
  }
  return { result, replacements };
}

export async function submitJob(job, pdfBlob) {
  let pdfPath = null;
  if (pdfBlob) {
    pdfPath = `${job.id}/submitted/v${(job.submissionVersion || 0) + 1}-${Date.now()}.pdf`;
    await uploadFile(pdfPath, pdfBlob, 'application/pdf');
  }
  const res = unwrap(await supabase.rpc('submit_job', { p_job_id: job.id, p_pdf_path: pdfPath }));
  // Let the office know (phone notification). Never holds up or fails a submission.
  if (!res.alreadySubmitted) {
    supabase.functions.invoke('push-notify', { body: { action: 'submitted', job_id: job.id } }).catch(() => {});
  }
  return res;
}

export async function getReviews(jobId) {
  return unwrap(await supabase
    .from('job_reviews')
    .select('id, action, comments, created_at, actor:profiles!job_reviews_actor_fkey(full_name, email)')
    .eq('job_id', jobId)
    .order('created_at', { ascending: true }));
}
