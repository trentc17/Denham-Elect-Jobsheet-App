import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/AuthProvider';
import { listMyJobs } from '../../api/jobs';
import { friendlyError } from '../../api/errors';
import { getLocal, localKeys } from '../../lib/localStore';
import { formatDate, formatDateTime } from '../../lib/format';
import { StatusBadge, Spinner, EmptyState, Notice } from '../../components/ui';
import Icon from '../../components/Icon';

const GROUPS = [
  { key: 'returned', title: 'Needs your attention', statuses: ['returned'] },
  { key: 'draft', title: 'Drafts', statuses: ['draft'] },
  { key: 'office', title: 'With the office', statuses: ['submitted', 'in_review'] },
  { key: 'done', title: 'Approved & completed', statuses: ['approved', 'completed'] },
];

function JobRow({ job }) {
  return (
    <li>
      <Link to={`/jobs/${job.id}`} className={`job-row job-row-${job.status}`}>
        <div className="job-row-main">
          <strong>{job.client_order || job.address || 'Untitled job'}</strong>
          <span className="muted">{job.client_order && job.address ? job.address : formatDate(job.job_date)}</span>
          {job.status === 'returned' && job.return_comments && <span className="job-row-note"><Icon name="alert" size={14} /> {job.return_comments}</span>}
        </div>
        <div className="job-row-side">
          <StatusBadge status={job.status} />
          <span className="muted small">{job.job_number || (job.unsynced ? 'Saved on this device' : '')}</span>
        </div>
        <Icon name="chevronRight" className="job-row-chev" />
      </Link>
    </li>
  );
}

export default function MyJobs() {
  const { user, profile } = useAuth();
  const [jobs, setJobs] = useState(null);
  const [error, setError] = useState('');
  const [updated, setUpdated] = useState(null);

  const load = useCallback(async () => {
    let remote = [];
    let failed = false;
    try {
      remote = await listMyJobs(user.id);
      setError('');
    } catch (e) {
      failed = true;
      setError(friendlyError(e));
    }
    // Drafts that exist only on this device (created offline or not yet synced)
    const keys = (await localKeys()).filter(k => String(k).startsWith(`job:${user.id}:`));
    const local = [];
    for (const k of keys) {
      const rec = await getLocal(k);
      const j = rec?.job;
      if (!j) continue;
      const existing = remote.find(r => r.id === j.id);
      if (existing) { if (rec.dirty) existing.unsyncedChanges = true; continue; }
      if (failed || rec.dirty) {
        local.push({
          id: j.id, status: j.status || 'draft', client_order: j.details?.clientOrder, address: j.details?.address,
          job_date: j.details?.jobDate, job_number: j.jobNumber, updated_at: rec.savedLocallyAt, unsynced: true,
        });
      }
    }
    setJobs([...local, ...remote]);
    setUpdated(new Date());
  }, [user.id]);

  useEffect(() => {
    load();
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onFocus);
    return () => { window.removeEventListener('focus', onFocus); window.removeEventListener('online', onFocus); };
  }, [load]);

  const first = (profile?.full_name || '').split(' ')[0];

  return (
    <div className="page-narrow">
      <div className="hero">
        <div>
          <p className="eyebrow">Denham Electrical</p>
          <h1>{first ? `G'day ${first}` : 'My jobs'}</h1>
          <p className="muted">Fill in job sheets on site. Everything saves automatically.</p>
        </div>
        <Link to="/jobs/new" className="btn btn-primary btn-lg"><Icon name="plus" /> <span>New job sheet</span></Link>
      </div>

      {error && <Notice tone="warn" icon="cloudOff">{error} Showing jobs saved on this device.</Notice>}

      {!jobs ? <Spinner label="Loading your jobs…" /> : jobs.length === 0 ? (
        <EmptyState icon="file" title="No job sheets yet" action={<Link to="/jobs/new" className="btn btn-primary"><Icon name="plus" /> <span>Start your first job sheet</span></Link>}>
          Start a new job sheet when you arrive on site.
        </EmptyState>
      ) : (
        GROUPS.map(g => {
          const list = jobs.filter(j => g.statuses.includes(j.status));
          if (!list.length) return null;
          return (
            <section key={g.key} className={`job-group job-group-${g.key}`}>
              <h2>{g.title} <span className="count">{list.length}</span></h2>
              <ul className="job-list">{list.map(j => <JobRow key={j.id} job={j} />)}</ul>
            </section>
          );
        })
      )}
      {updated && <p className="muted small center">Updated {formatDateTime(updated)}</p>}
    </div>
  );
}
