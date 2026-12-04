import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/AuthProvider';
import { listMyJobs, listTeamDrafts, takeOverDraft } from '../../api/jobs';
import { dueThisMonthCount } from '../../api/maintenance';
import { friendlyError } from '../../api/errors';
import { getLocal, localKeys } from '../../lib/localStore';
import { formatDate, formatDateTime } from '../../lib/format';
import { StatusBadge, Spinner, EmptyState, Notice, Modal, Button } from '../../components/ui';
import { useToast } from '../../components/Toast';
import Icon from '../../components/Icon';

const GROUPS = [
  { key: 'returned', title: 'Needs your attention', statuses: ['returned'] },
  { key: 'draft', title: 'Drafts', statuses: ['draft'] },
  { key: 'office', title: 'With the office', statuses: ['submitted', 'in_review'] },
  { key: 'done', title: 'Completed', statuses: ['approved', 'completed'] },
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
          {job.unsynced && <span className="muted small">Saved on this device</span>}
        </div>
        <Icon name="chevronRight" className="job-row-chev" />
      </Link>
    </li>
  );
}

/** Drafts started by other people – anyone can take one over and finish it. */
function TeamDrafts({ drafts, onTakeOver }) {
  if (!drafts.length) return null;
  return (
    <section className="job-group job-group-team">
      <h2>Team drafts <span className="count">{drafts.length}</span></h2>
      <p className="muted small">Started by someone else and not submitted yet. Take one over to finish it.</p>
      <ul className="job-list">
        {drafts.map(d => (
          <li key={d.id}>
            <div className="job-row job-row-team">
              <div className="job-row-main">
                <strong>{d.client_order || d.address || 'Untitled job'}</strong>
                {d.client_order && d.address && <span className="muted">{d.address}</span>}
                <span className="muted">Started by <b className="team-by">{d.creator_name}</b></span>
                <span className="muted small">Last edited {formatDateTime(d.updated_at)}</span>
              </div>
              <div className="job-row-side">
                <Button size="sm" icon="user" onClick={() => onTakeOver(d)}>Take over</Button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function MyJobs() {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [teamDrafts, setTeamDrafts] = useState([]);
  const [mxDue, setMxDue] = useState(0);
  const [taking, setTaking] = useState(null);
  const [busy, setBusy] = useState(false);
  const [jobs, setJobs] = useState(null);
  const [error, setError] = useState('');
  const [updated, setUpdated] = useState(null);

  const load = useCallback(async () => {
    let remote = [];
    let failed = false;
    try {
      remote = await listMyJobs(user.id);
      listTeamDrafts().then(d => setTeamDrafts((d || []).filter(x => x.created_by !== user.id))).catch(() => {});
      dueThisMonthCount().then(setMxDue).catch(() => {});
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

  async function takeOver() {
    if (busy) return;
    setBusy(true);
    try {
      await takeOverDraft(taking.id);
      toast.success('Draft taken over – it’s now yours to finish.');
      navigate(`/jobs/${taking.id}`);
    } catch (e) {
      toast.error(friendlyError(e));
      setBusy(false);
      setTaking(null);
      load();
    }
  }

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
      {mxDue > 0 && (
        <Link to="/maintenance" className="mx-reminder">
          <Icon name="calendar" size={20} />
          <span><strong>{mxDue} maintenance {mxDue === 1 ? 'check is' : 'checks are'} due</strong> this month or overdue – emergency lights, common area lights and RCD testing.</span>
          <Icon name="chevronRight" size={18} />
        </Link>
      )}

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
      <TeamDrafts drafts={teamDrafts} onTakeOver={setTaking} />
      {updated && <p className="muted small center">Updated {formatDateTime(updated)}</p>}

      <Modal open={!!taking} title="Take over this draft?" onClose={() => setTaking(null)} size="sm"
        footer={<>
          <Button onClick={() => setTaking(null)}>No</Button>
          <Button variant="primary" icon="user" loading={busy} onClick={takeOver}>Yes, take over</Button>
        </>}>
        {taking && <p>You'll become the owner of <strong>{taking.client_order || taking.address || 'Untitled job'}</strong> so you can finish and submit it. {taking.creator_name} won't be able to edit it any more.</p>}
      </Modal>
    </div>
  );
}
