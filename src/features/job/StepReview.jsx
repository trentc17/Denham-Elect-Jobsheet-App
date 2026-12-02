import { useState } from 'react';
import { Field, Section, Button, Notice } from '../../components/ui';
import Icon from '../../components/Icon';
import SignatureField from '../../components/SignatureField';
import { DECLARATION_TEXT, DECLARATION_BOLD } from '../../data/declaration';
import { checkProgress } from '../../lib/jobModel';
import { formatDate } from '../../lib/format';

import { STEPS as STEP_NAMES } from './steps';

export default function StepReview({ job, update, editable, issues, onGoto, settings, onPreview, previewing, mode = 'electrician' }) {
  const [showTerms, setShowTerms] = useState(false);
  const d = job.details;
  const { marked, total } = checkProgress(job);
  const setSig = (party, patch) => update(j => ({
    ...j, signatures: { ...j.signatures, [party]: { ...j.signatures[party], ...patch } },
  }));
  const blocking = issues.filter(i => !i.warning);
  const warnings = issues.filter(i => i.warning);
  const labourHours = job.labour.reduce((sum, l) => sum + (Number(l.totalHours) || 0), 0);

  return (
    <>
      <Section title="Summary" subtitle="Check everything before it goes to the office.">
        <dl className="summary">
          <div><dt>Client / Order #</dt><dd>{d.clientOrder || '—'}</dd></div>
          <div><dt>Job address</dt><dd>{d.address || '—'}</dd></div>
          <div><dt>Job date</dt><dd>{formatDate(d.jobDate) || '—'}</dd></div>
          <div><dt>Tradesman</dt><dd>{d.tradesperson || '—'}</dd></div>
          <div><dt>Labour</dt><dd>{job.labour.filter(l => l.name || l.totalHours).length} entr{job.labour.length === 1 ? 'y' : 'ies'} · {Math.round(labourHours * 100) / 100} hrs</dd></div>
          <div><dt>Materials</dt><dd>{job.materials.filter(m => m.description || m.quantity).length} item(s)</dd></div>
          <div><dt>Installation checks</dt><dd>{marked} / {total} marked</dd></div>
          <div><dt>Photos · Map</dt><dd>{job.photos.length} photo(s) · {job.map.image ? 'drawn' : 'none'}</dd></div>
        </dl>
        <Button icon="file" onClick={onPreview} loading={previewing}>Preview PDF</Button>
      </Section>

      {editable && issues.length > 0 && (
        <Section title="Before you submit" tone={blocking.length ? 'warn' : undefined}>
          <ul className="issues">
            {[...blocking, ...warnings].map(i => (
              <li key={i.field} className={i.warning ? 'issue-warn' : 'issue-block'}>
                <Icon name="alert" size={16} />
                <span>{i.message}</span>
                {i.step !== 2 && (
                  <button type="button" className="link-btn" onClick={() => onGoto(i.step, i.field)}>
                    Go to {STEP_NAMES[i.step].toLowerCase()}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="Declaration and sign-off">
        <div className="declaration-text">
          <p>{DECLARATION_TEXT} <strong><em>{DECLARATION_BOLD}</em></strong></p>
          {settings?.terms_text && (
            <button type="button" className="link-btn" onClick={() => setShowTerms(s => !s)}>
              {showTerms ? 'Hide' : 'Read'} the Terms and Conditions of Trade
            </button>
          )}
          {showTerms && <div className="terms-scroll prewrap">{settings.terms_text}</div>}
        </div>

        <div className="sign-grid">
          {[['denham', 'Denham to sign'], ['client', 'Client to sign']].map(([party, label]) => (
            <div className="sign-card" key={party}>
              <h4>{label}{party === 'denham' && <span className="muted small"> (optional)</span>}</h4>
              <SignatureField
                label={`${label} – signed`}
                value={job.signatures[party].image}
                onChange={image => setSig(party, { image })}
                disabled={!editable}
              />
              <Field label="Name / Position" value={job.signatures[party].namePosition} onChange={v => setSig(party, { namePosition: v })} readOnly={!editable} />
              <Field label="Date" type="date" value={job.signatures[party].date} onChange={v => setSig(party, { date: v })} readOnly={!editable} />
            </div>
          ))}
        </div>

        <label className={`confirm ${!job.declaration && editable ? 'confirm-pending' : ''}`}>
          <input
            type="checkbox"
            checked={job.declaration}
            disabled={!editable}
            onChange={e => update(j => ({ ...j, declaration: e.target.checked }))}
          />
          <span>
            {mode === 'admin'
              ? 'Declaration confirmed by the electrician.'
              : 'I confirm the information on this job sheet is true and correct, and the client has been shown the declaration above.'}
          </span>
        </label>
      </Section>

      {!editable && job.status !== 'draft' && mode !== 'admin' && (
        <Notice tone="info" icon="clock" title="Submitted to the office">
          This job is locked while the office reviews it. If something needs changing, the office can return it to you.
        </Notice>
      )}
    </>
  );
}
