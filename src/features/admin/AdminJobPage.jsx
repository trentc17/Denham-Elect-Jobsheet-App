import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthProvider';
import { useJobDraft } from '../job/useJobDraft';
import JobForm, { StepNav } from '../job/JobForm';
import JobSheetView from '../job/JobSheetView';
import PricingPanel from './PricingPanel';
import HistoryPanel from './HistoryPanel';
import { Button, Modal, Notice, SaveIndicator, Spinner, StatusBadge, Field, EmptyState } from '../../components/ui';
import Icon from '../../components/Icon';
import { useToast } from '../../components/Toast';
import { jobTitle, validateForSubmit } from '../../lib/jobModel';
import { computeTotals } from '../../lib/pricing';
import { formatDateTime, formatCents, formatBytes } from '../../lib/format';
import { getAppSettings, takeOverDraft } from '../../api/jobs';
import {
  startReview, returnJob, approveJob, reopenJob, addApprovedPdf,
  getJobPricing, saveJobPricing, getPricingSettings,
  jobFilesSummary, freeJobStorage, getFilesRemovedAt, deleteJob, lastMaterialPrices,
} from '../../api/admin';
import { friendlyError } from '../../api/errors';
import { generateJobPdf, pdfFileName } from '../pdf/generatePdf';
import { savePdf, saveFromUrl } from '../../lib/saveFolder';
import { fileUrl } from '../../lib/storage';

const TABS = [
  { key: 'sheet', label: 'Job sheet', icon: 'file' },
  { key: 'edit', label: 'Correct', icon: 'pen' },
  { key: 'pricing', label: 'Pricing', icon: 'dollar' },
  { key: 'history', label: 'History', icon: 'history' },
];

const str = v => (v === null || v === undefined ? '' : String(v));

export default function AdminJobPage() {
  const { jobId } = useParams();
  const { user, canSeePricing } = useAuth();
  const tabs = canSeePricing ? TABS : TABS.filter(t => t.key !== 'pricing');
  const toast = useToast();
  const draft = useJobDraft({ jobId, userId: user.id, editable: true });
  const { job, update, saveNow, reload, loadState, loadError, saveState, saveError } = draft;

  const [tab, setTab] = useState('sheet');
  const [step, setStep] = useState(0);
  const [settings, setSettings] = useState({});
  const [pricing, setPricingState] = useState(null);
  const [materialPrices, setMaterialPricesState] = useState({});
  const [defaults, setDefaults] = useState(null);
  const [pricingDirty, setPricingDirty] = useState(false);
  const [savingPricing, setSavingPricing] = useState(false);
  const [modal, setModal] = useState(null); // 'return' | 'approve' | 'complete'
  const [comments, setComments] = useState('');
  const [busy, setBusy] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const reviewStarted = useRef(false);
  const [files, setFiles] = useState(null); // { photos, pdfs, bytes, removedAt }
  const [savedLocally, setSavedLocally] = useState(false);
  const navigate = useNavigate();

  const setPricing = useCallback(fn => { setPricingState(fn); setPricingDirty(true); }, []);
  const setMaterialPrices = useCallback(fn => { setMaterialPricesState(fn); setPricingDirty(true); }, []);

  const [lastPrices, setLastPrices] = useState(null);
  const [pricesLoaded, setPricesLoaded] = useState(false);
  const prefilled = useRef(false);
  const loadPricing = useCallback(async () => {
    const [{ pricing: p, materialPrices: mp }, def] = await Promise.all([getJobPricing(jobId), getPricingSettings()]);
    setDefaults(def);
    const base = p || {
      tradesman_rate: def.tradesman_rate, senior_apprentice_rate: def.senior_apprentice_rate,
      apprentice_rate: def.apprentice_rate, gst_rate: def.gst_rate,
    };
    // Any rate not set on this job comes from Settings → Hourly rates automatically.
    const rate = k => str(base[k] ?? def[k]);
    setPricingState({
      tradesman_rate: rate('tradesman_rate'), senior_apprentice_rate: rate('senior_apprentice_rate'),
      apprentice_rate: rate('apprentice_rate'),
      gst_rate: str(base.gst_rate ?? 0.1), notes: p?.notes || '', invoice_number: p?.invoice_number || '', saved: !!p,
    });
    const m = {};
    for (const [id, row] of Object.entries(mp)) m[id] = { unit_cost_ex_gst: str(row.unit_cost_ex_gst), cost: str(row.cost), cost_ex_gst: str(row.cost_ex_gst) };
    setMaterialPricesState(m);
    setPricingDirty(false);
    setPricesLoaded(true);
  }, [jobId]);

  // Remembered prices: a material that hasn't been priced on this job gets the
  // cost each it was last priced at on any job (shown as "last price").
  useEffect(() => { if (!canSeePricing) return; lastMaterialPrices().then(rows => setLastPrices(new Map(rows.map(r => [r.description.toLowerCase(), r])))).catch(() => setLastPrices(new Map())); }, [canSeePricing]);
  useEffect(() => {
    if (prefilled.current || !pricesLoaded || !lastPrices || !job || job.status === 'completed') return;
    prefilled.current = true;
    let any = false;
    setMaterialPricesState(prev => {
      const next = { ...prev };
      for (const mat of job.materials) {
        const cur = next[mat.id] || {};
        if (cur.unit_cost_ex_gst || cur.cost || cur.cost_ex_gst) continue;
        const hit = lastPrices.get(mat.description.trim().toLowerCase());
        if (!hit) continue;
        next[mat.id] = { ...cur, unit_cost_ex_gst: str(hit.unit_cost_ex_gst), prefilled: true };
        any = true;
      }
      return next;
    });
    if (any) setPricingDirty(true);
  }, [pricesLoaded, lastPrices, job]);

  useEffect(() => {
    let live = true;
    Promise.all([jobFilesSummary(jobId), getFilesRemovedAt(jobId)])
      .then(([sum, removedAt]) => live && setFiles({ ...sum, removedAt }))
      .catch(() => {});
    return () => { live = false; };
  }, [jobId, refreshKey]);
  useEffect(() => { getAppSettings().then(setSettings).catch(() => {}); if (canSeePricing) loadPricing().catch(e => toast.error(friendlyError(e))); }, [loadPricing, toast, canSeePricing]);

  // Opening a new submission marks it as opened (still listed under New submissions).
  useEffect(() => {
    if (job?.status === 'submitted' && !reviewStarted.current) {
      reviewStarted.current = true;
      startReview(job.id).then(() => reload()).then(() => setRefreshKey(k => k + 1)).catch(() => {});
    }
  }, [job?.status, job?.id, reload]);

  const totals = useMemo(
    () => (job && pricing ? computeTotals({ hours: job.hours, pricing, materials: job.materials, materialPrices, sundries: job.sundries }) : null),
    [job, pricing, materialPrices],
  );
  const issues = useMemo(() => (job ? validateForSubmit(job) : []), [job]);

  // Ready-made links for opening stored PDFs straight away (phones block
  // new tabs that open after a delay). Signed links last an hour; refresh them.
  const [openUrls, setOpenUrls] = useState({});
  const pdfPaths = (job?.pdfs || []).map(p => p.path).join('|');
  useEffect(() => {
    if (!pdfPaths) return undefined;
    let live = true;
    const load = () => Promise.all(pdfPaths.split('|').map(async path => [path, await fileUrl(path).catch(() => null)]))
      .then(pairs => live && setOpenUrls(Object.fromEntries(pairs)));
    load();
    const t = setInterval(load, 40 * 60 * 1000);
    return () => { live = false; clearInterval(t); };
  }, [pdfPaths]);

  if (loadState === 'loading') return <Spinner label="Opening job…" />;
  if (loadState !== 'ready') return <EmptyState icon="file" title="Job not found" action={<Link className="btn btn-secondary" to="/admin">Back to dashboard</Link>}>{loadError}</EmptyState>;

  const s = job.status;
  const pricingComplete = pricing?.saved && !pricingDirty;

  async function savePricing(t) {
    setSavingPricing(true);
    try {
      await saveJobPricing(job.id, pricing, materialPrices, t, job.materials.map(m => m.id));
      setPricingState(p => ({ ...p, saved: true }));
      setPricingDirty(false);
      setRefreshKey(k => k + 1);
      toast.success('Pricing saved.');
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setSavingPricing(false);
    }
  }

  function applyDefaults() {
    if (!defaults) return;
    setPricing(p => ({
      ...p,
      tradesman_rate: str(defaults.tradesman_rate), senior_apprentice_rate: str(defaults.senior_apprentice_rate),
      apprentice_rate: str(defaults.apprentice_rate), gst_rate: str(defaults.gst_rate),
    }));
  }

  async function removeJob() {
    if (busy) return;
    setBusy('delete');
    try {
      await deleteJob(job.id);
      toast.success('Job deleted.');
      navigate('/admin', { replace: true });
    } catch (e) {
      toast.error(friendlyError(e));
      setBusy('');
    }
  }

  async function run(label, fn, success) {
    if (busy) return; // an action is already in progress
    setBusy(label);
    try {
      await saveNow();
      await fn();
      await reload();
      setRefreshKey(k => k + 1);
      setModal(null);
      setComments('');
      toast.success(success);
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setBusy('');
    }
  }

  const approvedPdf = async () => generateJobPdf({ job, settings, totals, variant: 'approved' });

  const invoice = pricing?.invoice_number || '';
  const savedToast = r => {
    if (r?.method === 'folder') toast.success(`PDF saved to your “${r.folder}” folder.`);
  };

  /** Open a PDF to view it (new tab). Builds one if nothing is stored yet. */
  async function openPdf(kind) {
    const w = window.open('', '_blank'); // open now, while the tap still counts
    try {
      const blob = await generateJobPdf({ job, settings, totals, variant: kind === 'pdf_approved' ? 'approved' : 'submitted' });
      const url = URL.createObjectURL(blob);
      if (w) w.location.href = url; else window.location.assign(url);
      setTimeout(() => URL.revokeObjectURL(url), 5 * 60 * 1000);
    } catch (e) {
      w?.close();
      toast.error(friendlyError(e));
    }
  }

  async function saveStored(p) {
    const name = pdfFileName(job, p.kind === 'pdf_approved' ? `approved v${p.version}` : `submitted v${p.version}`, invoice);
    try { savedToast(await saveFromUrl(await fileUrl(p.path), name)); } catch (e) { toast.error(friendlyError(e)); }
  }

  async function downloadPdf(kind) {
    const stored = job.pdfs.find(p => p.kind === kind);
    setBusy('pdf');
    try {
      if (stored) {
        try {
          savedToast(await saveFromUrl(await fileUrl(stored.path), pdfFileName(job, kind === 'pdf_approved' ? 'approved' : 'submitted', invoice)));
          return;
        } catch { /* regenerate below */ }
      }
      const blob = await generateJobPdf({ job, settings, totals, variant: kind === 'pdf_approved' ? 'approved' : 'submitted' });
      savedToast(await savePdf(blob, pdfFileName(job, kind === 'pdf_approved' ? 'approved' : 'submitted', invoice)));
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setBusy('');
    }
  }

  async function freeSpace() {
    setBusy('free');
    try {
      const res = await freeJobStorage(job.id);
      await reload();
      setRefreshKey(k => k + 1);
      setModal(null);
      setSavedLocally(false);
      toast.success(`Space freed – ${res.removed} file${res.removed === 1 ? '' : 's'} removed from the cloud.`);
    } catch (e) {
      toast.error(`${friendlyError(e)} Nothing was lost – try again.`);
    } finally {
      setBusy('');
    }
  }

  async function regenerateFinal() {
    setBusy('regen');
    try {
      if (pricingDirty) throw new Error('Save the pricing changes first.');
      await saveNow();
      const blob = await approvedPdf();
      await addApprovedPdf(job.id, blob);
      await reload();
      setRefreshKey(k => k + 1);
      const r = await savePdf(blob, pdfFileName(job, 'approved', invoice));
      toast.success(r.method === 'folder' ? `Final PDF regenerated, stored against the job and saved to your “${r.folder}” folder.` : 'Final PDF regenerated and stored against the job.');
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="page-wide">
      <div className="page-head">
        <Link to="/admin" className="back-link"><Icon name="chevronLeft" size={16} /> Dashboard</Link>
        <div className="page-head-main">
          <div>
            <h1>{jobTitle(job)}</h1>
            <div className="page-meta">
              {pricing?.invoice_number && <span className="job-no">Invoice {pricing.invoice_number}</span>}
              <StatusBadge status={s} />
              <span className="muted small">by {job.creatorName}{job.submittedAt ? ` · submitted ${formatDateTime(job.submittedAt)}` : ''}</span>
              {tab === 'edit' && <SaveIndicator state={saveState} error={saveError} />}
            </div>
          </div>
          <div className="toolbar">
            {(s === 'submitted' || s === 'in_review') && (
              <Button icon="undo" onClick={() => setModal('return')}>Return to electrician</Button>
            )}
            {(s === 'submitted' || s === 'in_review') && canSeePricing && (
              <Button variant="primary" icon="check" onClick={() => setModal('approve')}>Approve</Button>
            )}
            {s === 'completed' && <Button icon="refresh" onClick={() => { setComments(''); setModal('reopen'); }}>Reopen to fix</Button>}
          </div>
        </div>
      </div>

      {job.editedAfterSubmitAt && job.submittedAt && job.editedAfterSubmitAt > job.submittedAt && (s === 'submitted' || s === 'in_review') && (
        <Notice tone="info" icon="pen" title="Changed after submitting">
          {job.creatorName || 'The electrician'} changed this job sheet after submitting it (last change {formatDateTime(job.editedAfterSubmitAt)}). The job sheet shows the latest version; see <button type="button" className="link-btn" onClick={() => setTab('history')}>History</button> for exactly what changed.
        </Notice>
      )}
      {!canSeePricing && (s === 'submitted' || s === 'in_review') && (
        <p className="muted small">Pricing and approval are done by an administrator who can see prices.</p>
      )}
      {s === 'returned' && <Notice tone="warn" icon="alert" title="Returned to the electrician"><p className="prewrap">{job.returnComments}</p></Notice>}
      {s === 'draft' && (
        <Notice tone="info" icon="clock" title="Draft – not submitted yet">
          {job.creatorName || 'Someone'} started this job sheet. To finish and submit it yourself, take it over.
          {job.createdBy !== user.id && (
            <div><Button size="sm" icon="user" onClick={() => setModal('takeover')}>Take over and finish</Button></div>
          )}
          {job.createdBy === user.id && <div><Link className="btn btn-secondary btn-sm" to={`/jobs/${job.id}`}>Continue this job sheet</Link></div>}
        </Notice>
      )}

      <div className="admin-grid">
        <div className="admin-main">
          <div className="tabs" role="tablist">
            {tabs.map(t => (
              <button key={t.key} type="button" role="tab" aria-selected={tab === t.key}
                className={`tab ${tab === t.key ? 'is-active' : ''}`} onClick={() => setTab(t.key)}>
                <Icon name={t.icon} size={16} /> {t.label}
              </button>
            ))}
          </div>

          {tab === 'sheet' && <JobSheetView job={job} totals={pricing?.saved ? totals : null} />}

          {tab === 'edit' && (
            <>
              <Notice tone="info" icon="history">Corrections save automatically and are recorded in the change log. The electrician's original submission is kept unchanged.</Notice>
              <StepNav step={step} setStep={setStep} done={[]} />
              <JobForm step={step} job={job} update={update} editable errors={{}} issues={issues}
                onGoto={st => setStep(st)} settings={settings} onPreview={() => downloadPdf('pdf_submitted')} mode="admin" />
            </>
          )}

          {tab === 'pricing' && pricing && (
            <PricingPanel
              job={job} pricing={pricing} setPricing={setPricing} materialPrices={materialPrices}
              setMaterialPrices={setMaterialPrices} onSave={savePricing} saving={savingPricing}
              dirty={pricingDirty || !pricing.saved} onApplyDefaults={applyDefaults} readOnly={s === 'completed'}
            />
          )}

          {tab === 'history' && <HistoryPanel jobId={job.id} refreshKey={refreshKey} />}
        </div>

        <aside className="admin-side">
          {canSeePricing && <div className="card side-card">
            <h3>Total</h3>
            <p className="side-total">{totals && pricing?.saved ? formatCents(totals.totalIncGstCents) : '—'}</p>
            <p className="muted small">{pricing?.saved ? (pricingDirty ? 'Unsaved changes' : 'inc GST') : 'Not priced yet'}</p>
            <Button size="sm" icon="dollar" onClick={() => setTab('pricing')}>Open pricing</Button>
          </div>}
          <div className="card side-card">
            <h3>Documents</h3>
            <ul className="doc-list">
              {(() => {
                const sub = job.pdfs.find(p => p.kind === 'pdf_submitted');
                const off = !job.submittedAt && s === 'draft';
                return (
                  <li>
                    <span>Submitted job sheet</span>
                    <span className="doc-actions">
                      {sub && openUrls[sub.path]
                        ? <a className="btn btn-secondary btn-sm" href={openUrls[sub.path]} target="_blank" rel="noopener noreferrer"><Icon name="eye" size={16} /> <span>Open</span></a>
                        : <Button size="sm" icon="eye" disabled={off} onClick={() => openPdf('pdf_submitted')}>Open</Button>}
                      <Button size="sm" icon="download" onClick={() => downloadPdf('pdf_submitted')} loading={busy === 'pdf'} disabled={off}>Save</Button>
                    </span>
                  </li>
                );
              })()}
              {canSeePricing && job.pdfs.filter(p => p.kind === 'pdf_approved').map(p => (
                <li key={p.id}>
                  <span>Final job sheet v{p.version} <span className="muted small">{formatDateTime(p.createdAt)}</span></span>
                  <span className="doc-actions">
                    {openUrls[p.path]
                      ? <a className="btn btn-secondary btn-sm" href={openUrls[p.path]} target="_blank" rel="noopener noreferrer"><Icon name="eye" size={16} /> <span>Open</span></a>
                      : <Button size="sm" icon="eye" onClick={async () => { const w = window.open('', '_blank'); const u = await fileUrl(p.path).catch(() => null); if (u && w) w.location.href = u; else w?.close(); }}>Open</Button>}
                    <Button size="sm" icon="download" onClick={() => saveStored(p)}>Save</Button>
                  </span>
                </li>
              ))}
            </ul>
            {(s === 'approved' || s === 'completed') && !files?.removedAt && canSeePricing && (
              <Button size="sm" icon="refresh" onClick={regenerateFinal} loading={busy === 'regen'}>Regenerate final PDF</Button>
            )}
          </div>
          {(s === 'approved' || s === 'completed') && files && (
            <div className="card side-card">
              <h3>Cloud storage</h3>
              {files.removedAt && files.photos + files.pdfs === 0 ? (
                <p className="muted small">Photos and PDFs were removed from the cloud on {formatDateTime(files.removedAt)}. The job details, checks, signatures and map are kept.</p>
              ) : files.photos + files.pdfs === 0 ? (
                <p className="muted small">No photos or PDFs stored for this job.</p>
              ) : (
                <>
                  <p className="small">{files.photos} photo{files.photos === 1 ? '' : 's'} · {files.pdfs} PDF{files.pdfs === 1 ? '' : 's'} · <strong>{formatBytes(files.bytes)}</strong></p>
                  <p className="muted small">Once the approved PDF is saved on the office computer you can remove these to save cloud space.</p>
                  <Button size="sm" icon="trash" onClick={() => setModal('free')}>Free up space</Button>
                </>
              )}
            </div>
          )}
          <div className="card side-card">
            <h3>Delete job</h3>
            <p className="muted small">Permanently removes this job, its files and its history.</p>
            <Button size="sm" variant="ghost" icon="trash" className="danger-text" onClick={() => setModal('delete')}>Delete job</Button>
          </div>
        </aside>
      </div>

      <Modal open={modal === 'return'} title="Return to electrician" onClose={() => setModal(null)}
        footer={<>
          <Button onClick={() => setModal(null)}>Cancel</Button>
          <Button variant="primary" icon="undo" loading={busy === 'return'} disabled={!comments.trim()}
            onClick={() => run('return', () => returnJob(job.id, comments.trim()), 'Job returned to the electrician.')}>Return job</Button>
        </>}>
        <p>The job becomes editable for {job.creatorName || 'the electrician'} again. Explain what needs correcting:</p>
        <Field label="Comments for the electrician" multiline rows={4} value={comments} onChange={setComments} autoFocus />
      </Modal>

      <Modal open={modal === 'approve'} title="Approve and complete this job" onClose={() => setModal(null)}
        footer={<>
          <Button onClick={() => setModal(null)}>Cancel</Button>
          <Button variant="primary" icon="check" loading={busy === 'approve'} disabled={!pricingComplete}
            onClick={() => run('approve', async () => approveJob(job.id, comments.trim(), await approvedPdf()), 'Job approved and completed. The final PDF has been stored.')}>Approve and complete</Button>
        </>}>
        {!pricingComplete ? (
          <Notice tone="warn" icon="alert" title="Pricing needed">Save the pricing for this job before approving it.
            <div><Button size="sm" onClick={() => { setModal(null); setTab('pricing'); }}>Go to pricing</Button></div>
          </Notice>
        ) : (
          <dl className="totals compact">
            <div><dt>Total exc GST</dt><dd>{formatCents(totals.totalExGstCents)}</dd></div>
            <div><dt>GST</dt><dd>{formatCents(totals.gstCents)}</dd></div>
            <div className="grand"><dt>Total inc GST</dt><dd>{formatCents(totals.totalIncGstCents)}</dd></div>
          </dl>
        )}
        <Field label="Notes (optional)" multiline rows={2} value={comments} onChange={setComments} />
        <p className="muted small">The job moves to <strong>Completed</strong> and a priced copy of the job sheet PDF is created and stored against it.</p>
      </Modal>

      <Modal open={modal === 'free'} title="Free up space" onClose={() => { setModal(null); setSavedLocally(false); }}
        footer={<>
          <Button onClick={() => { setModal(null); setSavedLocally(false); }}>Cancel</Button>
          <Button variant="danger" icon="trash" loading={busy === 'free'} disabled={!savedLocally} onClick={freeSpace}>Remove photos and PDFs</Button>
        </>}>
        <p>This permanently deletes this job's <strong>{files?.photos ?? 0} photo(s)</strong> and <strong>{files?.pdfs ?? 0} PDF(s)</strong> ({formatBytes(files?.bytes)}) from cloud storage.</p>
        <p className="muted small">Kept: all job details, labour, materials, installation checks and readings, signatures, the site map, pricing and the full history. A new PDF can still be made without the photos.</p>
        <div className="toolbar">
          {canSeePricing && <Button icon="download" onClick={() => downloadPdf('pdf_approved')} loading={busy === 'pdf'}>Download approved PDF</Button>}
        </div>
        <label className={`confirm ${savedLocally ? '' : 'confirm-pending'}`}>
          <input type="checkbox" checked={savedLocally} onChange={e => setSavedLocally(e.target.checked)} />
          <span>I've saved the approved PDF to the office computer.</span>
        </label>
      </Modal>

      <Modal open={modal === 'takeover'} title="Take over this draft?" onClose={() => setModal(null)} size="sm"
        footer={<>
          <Button onClick={() => setModal(null)}>No</Button>
          <Button variant="primary" icon="user" loading={busy === 'takeover'} onClick={async () => {
            if (busy) return;
            setBusy('takeover');
            try {
              await takeOverDraft(job.id);
              toast.success('Draft taken over – it’s now yours to finish.');
              navigate(`/jobs/${job.id}`, { replace: true });
            } catch (e) {
              toast.error(friendlyError(e));
              setBusy('');
            }
          }}>Yes, take over</Button>
        </>}>
        <p>You'll become the owner of <strong>{jobTitle(job)}</strong> so you can finish and submit it. {job.creatorName || 'The person who started it'} won't be able to edit it any more. This is recorded in the job's history.</p>
      </Modal>

      <Modal open={modal === 'delete'} title="Are you sure you want to delete this job?" onClose={() => setModal(null)} size="sm"
        footer={<>
          <Button onClick={() => setModal(null)}>No</Button>
          <Button variant="danger" icon="trash" loading={busy === 'delete'}
            disabled={saveState === 'saving' || saveState === 'pending'}
            onClick={removeJob}>Yes, delete</Button>
        </>}>
        <p><strong>{jobTitle(job)}</strong>{pricing?.invoice_number ? ` (invoice ${pricing.invoice_number})` : ''} – the job sheet, photos, signatures, map, pricing, PDFs and history will be deleted. This can't be undone.</p>
        {(s === 'approved' || s === 'completed') && <p className="muted small">If you need the approved PDF, download it from <em>Documents</em> first.</p>}
      </Modal>

      <Modal open={modal === 'reopen'} title="Reopen this job to fix it?" onClose={() => setModal(null)} size="sm"
        footer={<>
          <Button onClick={() => setModal(null)}>No</Button>
          <Button variant="primary" icon="refresh" loading={busy === 'reopen'}
            onClick={() => run('reopen', () => reopenJob(job.id, comments.trim()), 'Job reopened – it’s back in New submissions so you can fix it.')}>Yes, reopen</Button>
        </>}>
        <p>The job goes back to <strong>New submissions</strong> so you can:</p>
        <ul className="small">
          <li>fix details on the <em>Correct</em> tab, or change the pricing,</li>
          <li>send it back to the electrician with <em>Return to electrician</em>,</li>
          <li>then <em>Approve</em> it again – that completes it and creates a new final PDF.</li>
        </ul>
        <Field label="What needs fixing? (optional – kept in the history)" multiline rows={2} value={comments} onChange={setComments} />
      </Modal>

    </div>
  );
}
