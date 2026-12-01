import { supabase, STORAGE_BUCKET } from './supabase';
import { dataUrlToBlob, isDataUrl } from './images';

const signedCache = new Map(); // path -> { url, expires }

export async function uploadFile(path, blob, contentType) {
  const { error } = await supabase.storage
    .from(STORAGE_BUCKET)
    .upload(path, blob, { contentType: contentType || blob.type, upsert: true, cacheControl: '3600' });
  if (error) throw error;
  signedCache.delete(path);
  return path;
}

export async function uploadDataUrl(path, dataUrl) {
  const blob = dataUrlToBlob(dataUrl);
  return uploadFile(path, blob, blob.type);
}

/** Signed URL for displaying a private file; data URLs pass straight through. */
export async function fileUrl(path) {
  if (!path) return null;
  if (isDataUrl(path)) return path;
  const hit = signedCache.get(path);
  if (hit && hit.expires > Date.now()) return hit.url;
  const { data, error } = await supabase.storage.from(STORAGE_BUCKET).createSignedUrl(path, 3600);
  if (error) throw error;
  signedCache.set(path, { url: data.signedUrl, expires: Date.now() + 50 * 60 * 1000 });
  return data.signedUrl;
}

/** Download a private file as a data URL (used to embed images in PDFs). */
export async function fileAsDataUrl(path) {
  if (!path) return null;
  if (isDataUrl(path)) return path;
  const { data, error } = await supabase.storage.from(STORAGE_BUCKET).download(path);
  if (error) throw error;
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(data);
  });
}

/** Delete every stored file for a job (used when a draft is deleted). */
export async function removeJobFiles(jobId) {
  const bucket = supabase.storage.from(STORAGE_BUCKET);
  const paths = [];
  for (const folder of ['photos', 'map', 'signatures', 'submitted']) {
    const { data } = await bucket.list(`${jobId}/${folder}`, { limit: 1000 });
    for (const f of data || []) paths.push(`${jobId}/${folder}/${f.name}`);
  }
  if (paths.length) await bucket.remove(paths);
}

export async function removeFiles(paths) {
  const list = paths.filter(p => p && !isDataUrl(p));
  if (!list.length) return;
  await supabase.storage.from(STORAGE_BUCKET).remove(list);
}
