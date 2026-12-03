// Saving PDFs to a chosen folder on this device.
//
// Computers (Chrome / Edge): pick a folder once in Settings; PDFs are written
// straight into it (the browser asks to confirm access once per visit).
// iPhone / iPad: websites can't pick folders, so downloads open the share
// sheet, where "Save to Files" lets you choose the folder (it remembers the
// last one). Everything else: a normal download.
import { getLocal, setLocal, deleteLocal } from './localStore';

const KEY = 'settings:pdf-folder';

export const folderPickerSupported = () => typeof window !== 'undefined' && 'showDirectoryPicker' in window;
export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** The chosen folder (a FileSystemDirectoryHandle), or null. */
export async function getSaveFolder() {
  if (!folderPickerSupported()) return null;
  try { return (await getLocal(KEY)) || null; } catch { return null; }
}

export async function chooseSaveFolder() {
  const handle = await window.showDirectoryPicker({ id: 'denham-job-sheets', mode: 'readwrite', startIn: 'documents' });
  await setLocal(KEY, handle);
  return handle;
}

export async function clearSaveFolder() {
  await deleteLocal(KEY);
}

async function canWrite(handle) {
  const opts = { mode: 'readwrite' };
  if (!handle.queryPermission) return true; // handles without a permission model are always writable
  if ((await handle.queryPermission(opts)) === 'granted') return true;
  try { return (await handle.requestPermission?.(opts)) === 'granted'; } catch { return false; }
}

function download(blob, fileName) {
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

/**
 * Save a PDF: into the chosen folder if there is one, otherwise via the
 * iPhone share sheet (Save to Files) or a normal download.
 * Returns { method: 'folder' | 'share' | 'download', folder? }.
 */
export async function savePdf(blob, fileName) {
  const folder = await getSaveFolder();
  if (folder && await canWrite(folder)) {
    try {
      const file = await folder.getFileHandle(fileName, { create: true });
      const w = await file.createWritable();
      await w.write(blob);
      await w.close();
      return { method: 'folder', folder: folder.name };
    } catch { /* folder moved or access removed: fall back to a download */ }
  }
  if (isIOS() && navigator.canShare) {
    const file = new File([blob], fileName, { type: 'application/pdf' });
    if (navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: fileName });
        return { method: 'share' };
      } catch (e) {
        if (e?.name === 'AbortError') return { method: 'share', cancelled: true };
        /* share not allowed here: fall back to a download */
      }
    }
  }
  download(blob, fileName);
  return { method: 'download' };
}

/** Fetch a stored file (by signed URL) and save it. */
export async function saveFromUrl(url, fileName) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('The PDF could not be downloaded.');
  return savePdf(await res.blob(), fileName);
}
