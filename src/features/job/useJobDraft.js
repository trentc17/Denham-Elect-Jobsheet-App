import { useCallback, useEffect, useRef, useState } from 'react';
import { getJob, saveJobRemote, applyUploads } from '../../api/jobs';
import { isNetworkError, friendlyError } from '../../api/errors';
import { normalizeJob, isEditableStatus } from '../../lib/jobModel';
import { getLocal, setLocal, deleteLocal, draftKey } from '../../lib/localStore';

const SAVE_DELAY = 1200;
const RETRY_DELAYS = [3000, 8000, 20000, 45000, 90000];

/**
 * Loads a job and keeps it saved:
 *  - every change is written to this device straight away (IndexedDB)
 *  - changes are synced to Supabase shortly after typing stops
 *  - failed syncs (poor signal) retry with back-off and when the device
 *    comes back online; nothing is lost if the app is closed meanwhile
 *
 * saveState: 'idle' | 'pending' | 'saving' | 'saved' | 'offline' | 'error' | 'locked'
 */
export function useJobDraft({ jobId, userId, initialJob = null, editable: editableOverride }) {
  const [job, setJobState] = useState(null);
  const [loadState, setLoadState] = useState('loading');
  const [loadError, setLoadError] = useState('');
  const [saveState, setSaveState] = useState('idle');
  const [saveError, setSaveError] = useState('');
  const [lastSavedAt, setLastSavedAt] = useState(null);

  const jobRef = useRef(null);
  const editVersion = useRef(0);
  const savedVersion = useRef(0);
  const saving = useRef(null);
  const timer = useRef(null);
  const retry = useRef({ attempt: 0, timer: null });
  const key = draftKey(userId, jobId);
  const keyRef = useRef(key);
  keyRef.current = key;

  const persistLocal = useCallback((j, dirty) => {
    setLocal(keyRef.current, { job: j, dirty, savedLocallyAt: new Date().toISOString() }).catch(() => {});
  }, []);

  // ---- load -------------------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    setLoadState('loading');
    (async () => {
      const local = await getLocal(key).catch(() => null);
      let remote = null;
      let offline = false;
      try {
        remote = await getJob(jobId);
      } catch (e) {
        if (isNetworkError(e)) offline = true;
        else { if (!cancelled) { setLoadError(friendlyError(e)); setLoadState('error'); } return; }
      }
      if (cancelled) return;

      let next;
      let dirty = false;
      if (remote) {
        const server = normalizeJob(remote);
        if (local?.dirty && local.job && isEditableStatus(server.status)) {
          // Unsynced edits made on this device win; keep the server's workflow fields.
          next = normalizeJob({ ...local.job, status: server.status, jobNumber: server.jobNumber,
            returnComments: server.returnComments, submissionVersion: server.submissionVersion,
            pdfs: server.pdfs, creatorName: server.creatorName, createdBy: server.createdBy });
          dirty = true;
        } else {
          next = server;
          // Keep a clean copy so the job can be opened on site without signal.
          persistLocal(server, false);
        }
      } else if (local?.job && (offline || local.dirty)) {
        next = normalizeJob(local.job);
        dirty = local.dirty !== false;
      } else if (initialJob) {
        // Brand-new job: nothing is stored until the first change, so backing
        // out of "New job sheet" doesn't leave empty drafts behind.
        next = normalizeJob(initialJob);
        jobRef.current = next;
        setJobState(next);
        setSaveState('idle');
        setLoadState('ready');
        return;
      } else {
        if (local && !offline) deleteLocal(key).catch(() => {}); // deleted elsewhere
        setLoadState(offline ? 'error' : 'notfound');
        setLoadError(offline ? 'You are offline and this job has not been saved on this device.' : '');
        return;
      }

      jobRef.current = next;
      setJobState(next);
      editVersion.current = dirty ? 1 : 0;
      savedVersion.current = 0;
      setLoadState('ready');
      if (dirty) {
        persistLocal(next, true);
        setSaveState(offline ? 'offline' : 'pending');
        schedule(offline ? RETRY_DELAYS[0] : 50);
      } else {
        setSaveState('saved');
        setLastSavedAt(next.updatedAt);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId, userId]);

  const editable = editableOverride ?? (job ? isEditableStatus(job.status) : false);

  // ---- save -------------------------------------------------------------
  const doSave = useCallback(async () => {
    if (saving.current) return saving.current;
    if (editVersion.current <= savedVersion.current) return null;
    const startVersion = editVersion.current;
    const snapshot = jobRef.current;
    setSaveState('saving');
    const p = (async () => {
      try {
        const { result, replacements } = await saveJobRemote(snapshot);
        savedVersion.current = startVersion;
        retry.current.attempt = 0;
        const merged = applyUploads(jobRef.current, replacements);
        const next = { ...merged, jobNumber: result.jobNumber, status: result.status, updatedAt: result.updatedAt };
        jobRef.current = next;
        setJobState(next);
        setLastSavedAt(result.updatedAt);
        setSaveError('');
        const stillDirty = editVersion.current > savedVersion.current;
        persistLocal(next, stillDirty);
        if (stillDirty) { setSaveState('pending'); schedule(SAVE_DELAY); }
        else setSaveState('saved');
        return result;
      } catch (e) {
        if (e?.hint === 'job_locked' || /can no longer be edited/i.test(e?.message || '')) {
          setSaveState('locked');
          setSaveError(friendlyError(e));
        } else if (isNetworkError(e) || !navigator.onLine) {
          setSaveState('offline');
          setSaveError(friendlyError(e));
          scheduleRetry();
        } else {
          setSaveState('error');
          setSaveError(friendlyError(e));
          scheduleRetry();
        }
        throw e;
      } finally {
        saving.current = null;
      }
    })();
    saving.current = p;
    return p;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function schedule(delay) {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { doSave().catch(() => {}); }, delay);
  }

  function scheduleRetry() {
    const r = retry.current;
    clearTimeout(r.timer);
    const delay = RETRY_DELAYS[Math.min(r.attempt, RETRY_DELAYS.length - 1)];
    r.attempt += 1;
    r.timer = setTimeout(() => { doSave().catch(() => {}); }, delay);
  }

  const update = useCallback(updater => {
    const prev = jobRef.current;
    if (!prev) return;
    const next = typeof updater === 'function' ? updater(prev) : updater;
    if (next === prev) return;
    jobRef.current = next;
    editVersion.current += 1;
    setJobState(next);
    persistLocal(next, true);
    setSaveState(s => (s === 'offline' ? 'offline' : 'pending'));
    schedule(SAVE_DELAY);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Save immediately and wait (e.g. before submitting). Throws on failure. */
  const saveNow = useCallback(async () => {
    clearTimeout(timer.current);
    if (saving.current) await saving.current.catch(() => {});
    if (editVersion.current > savedVersion.current) await doSave();
    return jobRef.current;
  }, [doSave]);

  /** Replace local state with fresh server data (e.g. after workflow changes). */
  const reload = useCallback(async () => {
    const remote = await getJob(jobId);
    if (!remote) return null;
    const next = normalizeJob(remote);
    jobRef.current = next;
    editVersion.current = 0;
    savedVersion.current = 0;
    setJobState(next);
    setSaveState('saved');
    setLastSavedAt(next.updatedAt);
    persistLocal(next, false);
    return next;
  }, [jobId, persistLocal]);

  // ---- resilience: retry when back online; save when the app is hidden ----
  useEffect(() => {
    const retryState = retry.current;
    const online = () => { if (editVersion.current > savedVersion.current) doSave().catch(() => {}); };
    const hide = () => {
      if (document.visibilityState === 'hidden' && editVersion.current > savedVersion.current) {
        persistLocal(jobRef.current, true);
        doSave().catch(() => {});
      }
    };
    window.addEventListener('online', online);
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', hide);
    return () => {
      window.removeEventListener('online', online);
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', hide);
      clearTimeout(timer.current);
      clearTimeout(retryState.timer);
    };
  }, [doSave, persistLocal]);

  return { job, update, saveNow, reload, loadState, loadError, saveState, saveError, lastSavedAt, editable };
}
