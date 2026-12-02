import { useEffect, useState } from 'react';
import { getAudit, getSubmissions } from '../../api/admin';
import { formatDateTime } from '../../lib/format';
import { normalizeJob } from '../../lib/jobModel';
import { Section, Button, Modal, Spinner } from '../../components/ui';
import ReviewTimeline from '../job/ReviewTimeline';
import JobSheetView from '../job/JobSheetView';

const TABLE_NAMES = {
  jobs: 'Job sheet', job_labour: 'Labour', job_materials: 'Materials', job_check_results: 'Installation check',
  job_signatures: 'Signature', job_attachments: 'Attachment', job_pricing: 'Pricing', job_material_prices: 'Material price', job_sundries: 'Sundry',
};
const HIDDEN = new Set(['updated_at', 'updated_by', 'created_at', 'id', 'job_id', 'position', 'material_id']);

function diff(oldData, newData) {
  const keys = new Set([...Object.keys(oldData || {}), ...Object.keys(newData || {})]);
  const out = [];
  for (const k of keys) {
    if (HIDDEN.has(k)) continue;
    const a = oldData?.[k], b = newData?.[k];
    if (JSON.stringify(a) !== JSON.stringify(b)) out.push({ field: k.replace(/_/g, ' '), from: a, to: b });
  }
  return out;
}
const show = v => (v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

export default function HistoryPanel({ jobId, refreshKey }) {
  const [audit, setAudit] = useState(null);
  const [subs, setSubs] = useState([]);
  const [viewing, setViewing] = useState(null);

  useEffect(() => {
    getAudit(jobId).then(setAudit).catch(() => setAudit([]));
    getSubmissions(jobId).then(setSubs).catch(() => setSubs([]));
  }, [jobId, refreshKey]);

  return (
    <>
      <ReviewTimeline jobId={jobId} refreshKey={refreshKey} />

      <Section title="Submitted versions" subtitle="Exactly what the electrician submitted – kept unchanged for accountability.">
        {subs.length === 0 ? <p className="muted">Not submitted yet.</p> : (
          <ul className="versions">
            {subs.map(s => (
              <li key={s.id}>
                <span><strong>Version {s.version}</strong> <span className="muted">· {formatDateTime(s.submitted_at)}</span></span>
                <Button size="sm" icon="eye" onClick={() => setViewing(s)}>View as submitted</Button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Change log" subtitle="Every change made after submission, including corrections and pricing.">
        {!audit ? <Spinner /> : audit.length === 0 ? <p className="muted">No changes recorded.</p> : (
          <ol className="audit">
            {audit.map(a => {
              const changes = a.action === 'update' ? diff(a.old_data, a.new_data) : [];
              if (a.action === 'update' && !changes.length) return null;
              return (
                <li key={a.id}>
                  <div className="audit-head">
                    <strong>{TABLE_NAMES[a.table_name] || a.table_name}</strong>
                    <span className="muted"> {a.action === 'insert' ? 'added' : a.action === 'delete' ? 'removed' : 'changed'} by {a.actorName} · {formatDateTime(a.changed_at)}</span>
                  </div>
                  {changes.length > 0 && (
                    <ul className="audit-changes">
                      {changes.map(c => (
                        <li key={c.field}><span className="audit-field">{c.field}</span> <del>{show(c.from)}</del> → <ins>{show(c.to)}</ins></li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </Section>

      <Modal open={!!viewing} title={viewing ? `Version ${viewing.version} as submitted` : ''} onClose={() => setViewing(null)} size="xl">
        {viewing && <JobSheetView job={normalizeJob(viewing.snapshot)} />}
      </Modal>
    </>
  );
}
