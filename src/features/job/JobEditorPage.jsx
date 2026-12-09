import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthProvider';
import { useJobDraft } from './useJobDraft';
import JobForm, { StepNav } from './JobForm';
import JobSheetView from './JobSheetView';
import ReviewTimeline from './ReviewTimeline';
import { Button, ConfirmDialog, Notice, SaveIndicator, Spinner, StatusBadge, EmptyState } from '../../components/ui';
import Icon from '../../components/Icon';
import { useToast } from '../../components/Toast';
import { validateForSubmit, jobTitle, checkProgress, newJob } from '../../lib/jobModel';
import { submitJob, deleteDraft, getAppSettings } from '../../api/jobs';
import { friendlyError, isNetworkError } from '../../api/errors';
import { generateJobPdf, downloadBlob, pdfFileName } from '../pdf/generatePdf';
import { fileUrl } from '../../lib/storage';
import { deleteLocal, draftKey } from '../../lib/localStore';

export function NewJobRedirect() {
  const { profile } = useAuth();
  const navigate = useNavigate();
  useEffect(() => {
    const job = newJob({ tradesperson: profile?.full_name || '', workerId: profile?.id || '' });
    navigate(`/jobs/${job.id}`, { replace: true, state: { initialJob: job } });
  }, [navigate, profile]);
  return <Spinner label="Starting a new job…" />;
}

export default function JobEditorPage() {
  const { jobId } = useParams();
  const { state } = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const toast = useToast();
  const draft = useJobDraft({ jobId, userId: user.id, initialJob: state?.initialJob || null });
  const { job, update, saveNow, reload, loadState, loadError, saveState, saveError, editable } = draft;

  const [step, setStep] = useState(0);
  const [settings, setSettings] = useState(null);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [justSubmitted, setJustSubmitted] = useState(false);
  const [fixing, setFixing] = useState(false); // editing a job that's already been submitted

  useEffect(() => { getAppSettings().then(setSettings).catch(() => setSettings({})); }, []);
  useEffect(() => { window.scrollTo({ top: 0, behavior: 'instant' }); }, [step]);

  const issues = useMemo(() => (job ? validateForSubmit(job) : []), [job]);
  const errors = useMemo(() => {
    if (!showErrors) return {};
    const out = {};
    for (const i of issues) if (!i.warning) out[i.field] = i.message;
    return out;
  }, [issues, showErrors]);

  if (loadState === 'loading') return <Spinner label="Opening job…" />;
  if (loadState === 'notfound') {
    return <EmptyState icon="file" title="Job not found" action={<Link className="btn btn-secondary" to="/">Back to my jobs</Link>}>It may have been deleted, or it belongs to someone else.</EmptyState>;
  }
  if (loadState === 'error') {
    return <EmptyState icon="cloudOff" title="Couldn't open this job" action={<Button onClick={() => window.location.reload()}>Try again</Button>}>{loadError}</EmptyState>;
  }

  const { marked, total } = checkProgress(job);
  const done = [
    !!(job.details.address && job.details.clientOrder && job.details.description),
    marked === total,
    !!(job.declaration && job.signatures.denham.image),
  ];
  const blocking = issues.filter(i => !i.warning);

  const goto = (s, field) => {
    setShowErrors(true);
    setStep(s);
    if (field) setTimeout(() => document.getElementById(field)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 150);
  };

  async function preview() {
    setPreviewing(true);
    try {
      const blob = await generateJobPdf({ job, settings: settings || {}, variant: editable ? 'draft' : 'submitted' });
      downloadBlob(blob, pdfFileName(job, editable ? 'preview' : 'job-sheet'));
    } catch (e) {
      toast.error(`Couldn't create the PDF: ${friendlyError(e)}`);
    } finally {
      setPreviewing(false);
    }
  }

  async function downloadSubmitted() {
    const stored = job.pdfs.find(p => p.kind === 'pdf_submitted');
    if (stored) {
      try { window.open(await fileUrl(stored.path), '_blank', 'noopener'); return; } catch { /* fall back */ }
    }
    preview();
  }

  async function doSubmit() {
    setSubmitting(true);
    try {
      if (!navigator.onLine) throw new Error('Failed to fetch');
      const saved = await saveNow();
      const blob = await generateJobPdf({ job: { ...saved, submissionVersion: saved.submissionVersion }, settings: settings || {}, variant: 'submitted' })
        .catch(() => null); // never block a submission on the PDF
      const res = await submitJob(saved, blob);
      await reload();
      deleteLocal(draftKey(user.id, job.id)).catch(() => {});
      setConfirmSubmit(false);
      setJustSubmitted(true);
      toast.success(res.alreadySubmitted ? 'This job was already submitted.' : 'Job sheet submitted to the office.');
    } catch (e) {
      toast.error(isNetworkError(e)
        ? "You need a connection to submit. Your job is saved on this device – submit again when you're back online."
        : friendlyError(e));
    } finally {
      setSubmitting(false);
    }
  }

  async function doDelete() {
    try {
      if (job.jobNumber) await deleteDraft(job.id);
      await deleteLocal(draftKey(user.id, job.id));
      toast.success('Draft deleted.');
      navigate('/', { replace: true });
    } catch (e) {
      toast.error(friendlyError(e));
    }
  }

  const header = (
    <div className="page-head">
      <Link to="/" className="back-link"><Icon name="chevronLeft" size={16} /> My jobs</Link>
      <div className="page-head-main">
        <div>
          <h1>{jobTitle(job) === 'Untitled job' ? 'New job sheet' : jobTitle(job)}</h1>
          <div className="page-meta">
            {!job.jobNumber && <span className="job-no muted">{saveState === 'idle' ? 'New' : 'Not yet synced'}</span>}
            <StatusBadge status={job.status} />
            {editable && <SaveIndicator state={saveState} error={saveError} />}
          </div>
        </div>
      </div>
    </div>
  );

  const withOffice = job.status === 'submitted' || job.status === 'in_review';

  // ---------------------- read-only (submitted) view ----------------------
  if (!editable || (withOffice && !fixing)) {
    return (
      <div className="page-narrow">
        {header}
        {justSubmitted && (
          <Notice tone="success" icon="check" title="Submitted – thank you">
            The office has been notified and will review this job. You'll see it here if anything needs correcting.
          </Notice>
        )}
        {editable && withOffice && (
          <Notice tone="info" icon="pen" title="Spotted a mistake?">
            You can still fix this job sheet until the office approves it. Your changes save automatically and the office sees them.
            <div><Button size="sm" variant="primary" icon="pen" onClick={() => { setFixing(true); setStep(0); }}>Fix a mistake</Button></div>
          </Notice>
        )}
        {!editable && job.status === 'completed' && (
          <Notice tone="info" icon="check">This job has been approved. If something needs changing, ask the office to reopen it.</Notice>
        )}
        <div className="toolbar">
          <Button icon="download" onClick={downloadSubmitted} loading={previewing}>Download PDF</Button>
          <Link className="btn btn-secondary" to="/jobs/new"><Icon name="plus" /> <span>Start another job</span></Link>
        </div>
        <ReviewTimeline jobId={job.id} />
        <JobSheetView job={job} />
      </div>
    );
  }

  // ------------------------------ editor -----------------------------------
  return (
    <div className="page-narrow has-bottom-bar">
      {header}
      {job.status === 'returned' && (
        <Notice tone="warn" icon="alert" title="Returned by the office for correction">
          <p className="prewrap">{job.returnComments}</p>
          <p className="small muted">Make the changes and submit again.</p>
        </Notice>
      )}
      {saveState === 'locked' && <Notice tone="danger" icon="alert">{saveError}</Notice>}
      {withOffice && (
        <Notice tone="info" icon="pen" title="Editing a submitted job sheet">
          Changes save automatically and the office sees them – there's no need to submit again. Tap <strong>Finished</strong> when you're done.
        </Notice>
      )}

      <StepNav step={step} setStep={setStep} done={done} />

      <JobForm
        step={step} job={job} update={update} editable={editable} errors={errors} issues={issues}
        onGoto={goto} settings={settings} onPreview={preview} previewing={previewing} mode="electrician"
      />

      {job.status === 'draft' && (job.jobNumber || saveState !== 'idle') && (
        <div className="center">
          <button type="button" className="link-btn danger-link" onClick={() => setConfirmDelete(true)}>Delete this draft</button>
        </div>
      )}

      <div className="bottom-bar">
        <div className="bottom-bar-inner">
          <Button icon="chevronLeft" onClick={() => setStep(s => Math.max(0, s - 1))} disabled={step === 0}>Back</Button>
          <span className="bottom-progress">Step {step + 1} of 3</span>
          {step < 2 ? (
            <Button variant="primary" iconRight="chevronRight" onClick={() => setStep(s => s + 1)}>
              {step === 0 ? 'Installation checks' : 'Review'}
            </Button>
          ) : withOffice ? (
            <Button variant="primary" icon="check" onClick={async () => {
              try { await saveNow(); } catch { /* shown by the save indicator */ }
              setFixing(false);
              toast.success('Changes saved – the office can see them.');
            }}>Finished</Button>
          ) : (
            <Button
              variant="primary"
              icon="send"
              onClick={() => {
                setShowErrors(true);
                if (blocking.length) { toast.error(blocking[0].message); return; }
                setConfirmSubmit(true);
              }}
            >
              Submit job
            </Button>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmSubmit}
        title="Submit this job?"
        confirmLabel="Submit to office"
        loading={submitting}
        onCancel={() => setConfirmSubmit(false)}
        onConfirm={doSubmit}
      >
        <p>The job sheet goes to the office for review and pricing. If you spot a mistake afterwards, you can still fix it until the office approves it.</p>
        {issues.filter(i => i.warning).length > 0 && (
          <ul className="issues compact">
            {issues.filter(i => i.warning).map(i => <li key={i.field} className="issue-warn"><Icon name="alert" size={15} /> {i.message}</li>)}
          </ul>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete this draft?"
        tone="danger"
        confirmLabel="Delete draft"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={doDelete}
      >
        <p>This permanently removes the draft job sheet, including its photos and signatures.</p>
      </ConfirmDialog>
    </div>
  );
}
