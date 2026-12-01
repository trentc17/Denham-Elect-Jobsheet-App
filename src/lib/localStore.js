// Tiny IndexedDB key/value store for offline drafts (photos and signatures
// can exceed localStorage limits). Falls back to memory if unavailable.
const DB = 'denham-jobsheet';
const STORE = 'drafts';
let dbPromise;
const memory = new Map();

function open() {
  if (!('indexedDB' in globalThis)) return Promise.reject(new Error('no idb'));
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function tx(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(req?.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export async function getLocal(key) {
  try { return await tx('readonly', s => s.get(key)); } catch { return memory.get(key); }
}
export async function setLocal(key, value) {
  try { await tx('readwrite', s => s.put(value, key)); } catch { memory.set(key, value); }
}
export async function deleteLocal(key) {
  try { await tx('readwrite', s => s.delete(key)); } catch { memory.delete(key); }
}
export async function localKeys() {
  try { return await tx('readonly', s => s.getAllKeys()); } catch { return [...memory.keys()]; }
}

export const draftKey = (userId, jobId) => `job:${userId}:${jobId}`;
