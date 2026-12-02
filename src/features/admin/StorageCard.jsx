import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Section, Button, Modal, StatusBadge } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { friendlyError } from '../../api/errors';
import { storageDetails, removeLeftoverFiles, freeJobStorage } from '../../api/admin';
import { formatBytes } from '../../lib/format';

export const STORAGE_ALLOWANCE = 1024 ** 3; // Supabase Free plan: 1 GB

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Settings → Cloud storage: what's stored, per job, and buttons to clear what isn't needed. */
export default function StorageCard() {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [showJobs, setShowJobs] = useState(false);
  const [modal, setModal] = useState(null); // 'leftover' | 'finished'
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => storageDetails().then(setD).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);

  if (!d) return null;
  const pct = Math.min(100, (d.totalBytes / STORAGE_ALLOWANCE) * 100);
  const tone = pct >= 85 ? 'danger' : pct >= 65 ? 'warn' : 'ok';
  const finished = d.jobs.filter(j => j.freeableFiles > 0);
  const finishedBytes = finished.reduce((s, j) => s + Number(j.freeableBytes), 0);
  const finishedFiles = finished.reduce((s, j) => s + Number(j.freeableFiles), 0);

  async function run(fn, message) {
    setBusy(true);
    try {
      await fn();
      toast.success(message);
      setModal(null);
      setSaved(false);
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setBusy(false);
      load();
    }
  }

  return (
    <Section title="Cloud storage" subtitle="Photos, signatures, site maps and PDFs. The Supabase Free plan includes 1 GB.">
      <div className={`usage usage-${tone}`}>
        <div className="progress"><div className="progress-bar" style={{ width: `${Math.max(pct, 1)}%` }} /></div>
        <p><strong>{formatBytes(d.totalBytes)}</strong> of 1 GB used ({pct.toFixed(pct < 10 ? 1 : 0)}%)</p>
      </div>

      <p className="small">
        {plural(d.fileCount, 'file')}
        {d.jobCount > 0 && <> from {plural(d.jobCount, 'job')}</>}
        {d.leftover.count > 0 && <>, including {plural(d.leftover.count, 'leftover file')} from deleted jobs</>}.
        {' '}A job usually has several files – each photo, signature, the site map and each PDF is one.
        {d.jobs.length > 0 && (
          <button type="button" className="link-btn small" style={{ marginLeft: 6 }} onClick={() => setShowJobs(v => !v)}>
            {showJobs ? 'Hide' : 'Show'} files by job
          </button>
        )}
      </p>

      {showJobs && (
        <ul className="storage-jobs">
          {d.jobs.map(j => (
            <li key={j.id}>
              <Link to={`/admin/jobs/${j.id}`}><strong>{j.jobNumber}</strong> {j.title}</Link>
              <StatusBadge status={j.status} />
              <span className="muted small">{plural(Number(j.files), 'file')} · {formatBytes(j.bytes)}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="toolbar">
        {d.leftover.count > 0 && (
          <Button icon="trash" onClick={() => setModal('leftover')}>Remove leftover files ({formatBytes(d.leftover.bytes)})</Button>
        )}
        {finished.length > 0 && (
          <Button icon="trash" onClick={() => setModal('finished')}>Free up space on finished jobs ({formatBytes(finishedBytes)})</Button>
        )}
      </div>
      {d.leftover.count === 0 && finished.length === 0 && (
        <p className="muted small">Nothing to clear at the moment. Files for jobs that aren't approved yet are still needed; to remove one of those jobs completely, open it and use <em>Delete job</em>.</p>
      )}
      {tone !== 'ok' && <p className="small"><strong>Storage is getting full.</strong> Free up space on finished jobs, or move to the Supabase Pro plan (100 GB).</p>}

      <Modal open={modal === 'leftover'} title="Remove leftover files?" onClose={() => setModal(null)} size="sm"
        footer={<>
          <Button onClick={() => setModal(null)}>No</Button>
          <Button variant="danger" icon="trash" loading={busy}
            onClick={() => run(() => removeLeftoverFiles(d.leftover.paths), 'Leftover files removed.')}>Yes, remove</Button>
        </>}>
        <p>{plural(d.leftover.count, 'file')} ({formatBytes(d.leftover.bytes)}) belong to jobs that have already been deleted. Nothing in the app uses them.</p>
      </Modal>

      <Modal open={modal === 'finished'} title="Free up space on finished jobs?" onClose={() => { setModal(null); setSaved(false); }}
        footer={<>
          <Button onClick={() => { setModal(null); setSaved(false); }}>No</Button>
          <Button variant="danger" icon="trash" loading={busy} disabled={!saved}
            onClick={() => run(async () => { for (const j of finished) await freeJobStorage(j.id); }, 'Space freed on finished jobs.')}>Yes, free up space</Button>
        </>}>
        <p>Removes the photos and PDFs ({plural(finishedFiles, 'file')}, {formatBytes(finishedBytes)}) from {plural(finished.length, 'approved or completed job')}:</p>
        <ul className="small">{finished.map(j => <li key={j.id}>{j.jobNumber} · {j.title}</li>)}</ul>
        <p className="muted small">Kept: all job details, labour, materials, checks, signatures, the site map, pricing and history.</p>
        <label className={`confirm ${saved ? '' : 'confirm-pending'}`}>
          <input type="checkbox" checked={saved} onChange={e => setSaved(e.target.checked)} />
          <span>I've saved these jobs' approved PDFs to the office computer.</span>
        </label>
      </Modal>
    </Section>
  );
}
