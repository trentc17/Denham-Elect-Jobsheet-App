import { supabase } from '../lib/supabase';
import { uploadFile } from '../lib/storage';
import { STORAGE_BUCKET } from '../lib/supabase';

function unwrap({ data, error }) {
  if (error) throw error;
  return data;
}

const clean = s => s.replace(/[,()"'%*\\]/g, ' ').trim();

export async function listJobs({ status, search, electrician, from, to } = {}) {
  let q = supabase
    .from('jobs')
    .select('id, status, client_order, address, job_date, created_at, updated_at, submitted_at, approved_at, edited_after_submit_at, created_by, creator:profiles!jobs_created_by_fkey(full_name, email), pricing:job_pricing(invoice_number)')
    .order('updated_at', { ascending: false })
    .limit(500);
  // "New submissions" covers jobs the office has opened but not finished too.
  if (status === 'submitted') q = q.in('status', ['submitted', 'in_review']);
  else if (status && status !== 'all') q = q.eq('status', status);
  if (status === 'all' || !status) q = q.neq('status', 'draft');
  if (electrician) q = q.eq('created_by', electrician);
  if (from) q = q.gte('job_date', from);
  if (to) q = q.lte('job_date', to);
  const s = search ? clean(search) : '';
  if (s) {
    // Invoice numbers live with the pricing; find matching jobs there too.
    const { data: inv } = await supabase.from('job_pricing').select('job_id').ilike('invoice_number', `%${s}%`).limit(200);
    const ids = (inv || []).map(r => r.job_id);
    q = q.or([`client_order.ilike.%${s}%`, `address.ilike.%${s}%`, `tradesperson.ilike.%${s}%`, ids.length ? `id.in.(${ids.join(',')})` : null].filter(Boolean).join(','));
  }
  const rows = unwrap(await q);
  return rows.map(r => ({ ...r, invoice_number: (Array.isArray(r.pricing) ? r.pricing[0] : r.pricing)?.invoice_number || '' }));
}

export async function statusCounts() {
  const rows = unwrap(await supabase.from('jobs').select('status'));
  // Opened-but-unfinished jobs count as new submissions.
  return rows.reduce((acc, r) => {
    const k = r.status === 'in_review' ? 'submitted' : r.status;
    return { ...acc, [k]: (acc[k] || 0) + 1 };
  }, {});
}

export async function listProfiles() {
  return unwrap(await supabase.from('profiles').select('*').order('full_name'));
}

export async function updateProfile(id, patch) {
  return unwrap(await supabase.from('profiles').update(patch).eq('id', id).select().single());
}

export async function inviteUser({ email, fullName, role }) {
  const { data, error } = await supabase.functions.invoke('admin-users', {
    body: { action: 'invite', email, full_name: fullName, role, redirect_to: window.location.origin },
  });
  if (error) {
    // FunctionsHttpError carries the response; relay/fetch errors don't.
    const res = error.context instanceof Response ? error.context : null;
    let body = null;
    try { body = res ? await res.clone().json() : null; } catch { /* not JSON */ }
    if (body?.error) throw new Error(body.error); // a message from our own function
    if (res?.status === 404) throw new Error('The invite function isn\'t set up on Supabase yet. Deploy the "admin-users" edge function (see docs/DEPLOYMENT.md, step 5).');
    if (res?.status === 401) throw new Error('Supabase rejected the request before it reached the invite function. In Supabase → Edge Functions → admin-users → Details, turn OFF "Verify JWT with legacy secret" and save (the function checks the administrator itself). (401' + (body?.message ? `: ${body.message}` : '') + ')');
    const why = res ? `${res.status}${body?.message ? `: ${body.message}` : ''}` : (error.message || 'no response');
    throw new Error(`The invite function couldn't be reached (${why}). Check it is deployed as "admin-users" on Supabase (docs/DEPLOYMENT.md, step 5).`);
  }
  return data;
}

export async function sendPasswordReset(email) {
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
  if (error) throw error;
}

export async function getPricingSettings() {
  return unwrap(await supabase.from('pricing_settings').select('*').single());
}

export async function savePricingSettings(patch) {
  return unwrap(await supabase.from('pricing_settings').update(patch).eq('id', true).select().single());
}

export async function saveAppSettings(patch) {
  return unwrap(await supabase.from('app_settings').update(patch).eq('id', true).select().single());
}

export async function getJobPricing(jobId) {
  const [pricing, prices] = await Promise.all([
    supabase.from('job_pricing').select('*').eq('job_id', jobId).maybeSingle(),
    supabase.from('job_material_prices').select('*').eq('job_id', jobId),
  ]);
  if (pricing.error) throw pricing.error;
  if (prices.error) throw prices.error;
  const byId = {};
  for (const p of prices.data) byId[p.material_id] = p;
  return { pricing: pricing.data, materialPrices: byId };
}

const num = v => {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(String(v).replace(/[$,\s]/g, ''));
  return Number.isFinite(n) ? n : null;
};

export async function saveJobPricing(jobId, pricing, materialPrices, totals, materialIds) {
  const row = {
    job_id: jobId,
    tradesman_rate: num(pricing.tradesman_rate),
    senior_apprentice_rate: num(pricing.senior_apprentice_rate),
    apprentice_rate: num(pricing.apprentice_rate),
    disposal_fee: null, // no longer used: disposal is charged as a material line
    gst_rate: num(pricing.gst_rate) ?? 0.1,
    total_ex_gst: totals.totalExGstCents / 100,
    gst: totals.gstCents / 100,
    total_inc_gst: totals.totalIncGstCents / 100,
    sundries_total: totals.sundriesCents / 100,
    invoice_number: String(pricing.invoice_number || '').trim(),
    notes: pricing.notes || '',
  };
  unwrap(await supabase.from('job_pricing').upsert(row));
  // Per-item cost (ex GST) is what the office enters; the line total is stored
  // alongside it for reporting. The old inc-GST "cost" column is no longer used.
  const rows = materialIds.map(id => {
    const line = totals.materialLines.find(l => l.id === id);
    const unit = num(materialPrices[id]?.unit_cost_ex_gst);
    return {
      material_id: id,
      job_id: jobId,
      unit_cost_ex_gst: unit,
      cost: unit === null ? num(materialPrices[id]?.cost) : null,
      cost_ex_gst: line?.exCents != null ? line.exCents / 100 : null,
    };
  });
  if (rows.length) unwrap(await supabase.from('job_material_prices').upsert(rows));
}

export const startReview = id => supabase.rpc('start_review', { p_job_id: id }).then(unwrap);
export const returnJob = (id, comments) => supabase.rpc('return_job', { p_job_id: id, p_comments: comments }).then(unwrap);
export const completeJob = id => supabase.rpc('complete_job', { p_job_id: id }).then(unwrap);
export const reopenJob = (id, comments) => supabase.rpc('reopen_job', { p_job_id: id, p_comments: comments || '' }).then(unwrap);

async function uploadApprovedPdf(jobId, blob) {
  const path = `${jobId}/approved/approved-${Date.now()}.pdf`;
  await uploadFile(path, blob, 'application/pdf');
  return path;
}

export async function approveJob(id, comments, pdfBlob) {
  const path = pdfBlob ? await uploadApprovedPdf(id, pdfBlob) : null;
  return unwrap(await supabase.rpc('approve_job', { p_job_id: id, p_comments: comments || '', p_pdf_path: path }));
}

export async function addApprovedPdf(id, pdfBlob) {
  const path = await uploadApprovedPdf(id, pdfBlob);
  return unwrap(await supabase.rpc('add_approved_pdf', { p_job_id: id, p_pdf_path: path }));
}

export async function getSubmissions(jobId) {
  return unwrap(await supabase
    .from('job_submissions')
    .select('id, version, submitted_at, snapshot')
    .eq('job_id', jobId)
    .order('version', { ascending: false }));
}

export async function getAudit(jobId) {
  const rows = unwrap(await supabase
    .from('audit_log')
    .select('*')
    .eq('job_id', jobId)
    .order('changed_at', { ascending: false })
    .limit(300));
  const ids = [...new Set(rows.map(r => r.changed_by).filter(Boolean))];
  const names = {};
  if (ids.length) {
    const people = unwrap(await supabase.from('profiles').select('id, full_name, email').in('id', ids));
    for (const p of people) names[p.id] = p.full_name || p.email;
  }
  return rows.map(r => ({ ...r, actorName: names[r.changed_by] || 'System' }));
}

export async function importLegacyJobs() {
  return unwrap(await supabase.rpc('import_legacy_jobs'));
}

// ---------------------------------------------------------------- storage
export const storageUsage = () => supabase.rpc('storage_usage').then(unwrap);
export const jobFilesSummary = id => supabase.rpc('job_files_summary', { p_job_id: id }).then(unwrap);

export async function getFilesRemovedAt(id) {
  const row = unwrap(await supabase.from('jobs').select('files_removed_at').eq('id', id).single());
  return row.files_removed_at;
}

/**
 * "Free up space": delete a finished job's photos and PDFs from cloud storage,
 * then remove their records. Files go first so that a failure part-way leaves
 * nothing pointing at missing files, and pressing the button again finishes it.
 * Job details, checks, readings, signatures and the site map are kept.
 */
export async function freeJobStorage(jobId) {
  const bucket = supabase.storage.from(STORAGE_BUCKET);
  const paths = [];
  for (const folder of ['photos', 'submitted', 'approved']) {
    const { data, error } = await bucket.list(`${jobId}/${folder}`, { limit: 1000 });
    if (error) throw error;
    for (const f of data) paths.push(`${jobId}/${folder}/${f.name}`);
  }
  for (let i = 0; i < paths.length; i += 100) {
    const { error } = await bucket.remove(paths.slice(i, i + 100));
    if (error) throw error;
  }
  return unwrap(await supabase.rpc('free_job_storage', { p_job_id: jobId }));
}

/**
 * Permanently delete a job (any status): every stored file (photos, map,
 * signatures, submitted and approved PDFs), then the job and all its sections,
 * history and pricing. A copy of the job row is kept in the change log.
 */
export async function deleteJob(jobId) {
  const bucket = supabase.storage.from(STORAGE_BUCKET);
  const paths = [];
  for (const folder of ['photos', 'map', 'signatures', 'submitted', 'approved']) {
    const { data, error } = await bucket.list(`${jobId}/${folder}`, { limit: 1000 });
    if (error) throw error;
    for (const f of data) paths.push(`${jobId}/${folder}/${f.name}`);
  }
  for (let i = 0; i < paths.length; i += 100) {
    const { error } = await bucket.remove(paths.slice(i, i + 100));
    if (error) throw error;
  }
  const rows = unwrap(await supabase.from('jobs').delete().eq('id', jobId).select('id'));
  if (!rows.length) throw new Error('The job could not be deleted.');
}

export const lastMaterialPrices = () => supabase.rpc('last_material_prices').then(unwrap);
export const dashboardSummary = () => supabase.rpc('dashboard_summary').then(unwrap);

export const storageDetails = () => supabase.rpc('storage_details').then(unwrap);

/** Remove files left behind by jobs that no longer exist. */
export async function removeLeftoverFiles(paths) {
  const bucket = supabase.storage.from(STORAGE_BUCKET);
  for (let i = 0; i < paths.length; i += 100) {
    const { error } = await bucket.remove(paths.slice(i, i + 100));
    if (error) throw error;
  }
}
