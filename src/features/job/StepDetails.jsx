import { Field, Section, Button } from '../../components/ui';
import Icon from '../../components/Icon';
import { blankLabour, blankMaterial } from '../../lib/jobModel';
import { sanitizeDecimal } from '../../lib/format';
import { computeHours } from './rows';

export default function StepDetails({ job, update, editable, errors = {} }) {
  const d = job.details;
  const setDetail = (k, v) => update(j => ({ ...j, details: { ...j.details, [k]: v } }));
  const setHours = (k, v) => update(j => ({ ...j, hours: { ...j.hours, [k]: sanitizeDecimal(v) } }));

  const setRow = (section, id, patch) => update(j => ({
    ...j,
    [section]: j[section].map(r => {
      if (r.id !== id) return r;
      const next = { ...r, ...patch };
      if (section === 'labour' && ('start' in patch || 'finish' in patch || 'travel' in patch)) {
        const auto = computeHours(next.start, next.finish, next.travel);
        const prevAuto = computeHours(r.start, r.finish, r.travel);
        if (auto && (!r.totalHours || r.totalHours === prevAuto)) next.totalHours = auto;
      }
      return next;
    }),
  }));
  const addRow = (section, row) => update(j => ({ ...j, [section]: [...j[section], row] }));
  const removeRow = (section, id) => update(j => ({ ...j, [section]: j[section].filter(r => r.id !== id) }));
  const ro = !editable;

  return (
    <>
      <Section title="Job details" subtitle="The header of the paper job sheet.">
        <div className="form-grid">
          <Field label="Meter #" value={d.meterNumber} onChange={v => setDetail('meterNumber', v)} readOnly={ro} autoComplete="off" />
          <Field id="clientOrder" label="Client name / Order #" value={d.clientOrder} onChange={v => setDetail('clientOrder', v)} readOnly={ro} error={errors.clientOrder} required />
          <Field id="tradesperson" label="Tradesman" value={d.tradesperson} onChange={v => setDetail('tradesperson', v)} readOnly={ro} error={errors.tradesperson} required autoComplete="name" />
          <Field label="Elect. Safety Cert. #" value={d.safetyCertificate} onChange={v => setDetail('safetyCertificate', v)} readOnly={ro} autoComplete="off" />
          <Field id="address" wide label="Job address" value={d.address} onChange={v => setDetail('address', v)} readOnly={ro} error={errors.address} required autoComplete="street-address" />
          <Field label="Job date" type="date" value={d.jobDate} onChange={v => setDetail('jobDate', v)} readOnly={ro} />
        </div>
      </Section>

      <Section
        title="Labour"
        subtitle="Date, name, start, finish, travel and total hours for each person."
        id="labour"
        tone={errors.labour ? 'error' : undefined}
      >
        <div className="rows rows-labour">
          <div className="rows-head" aria-hidden>
            <span>Date</span><span>Name</span><span>Start</span><span>Finish</span><span>Travel</span><span>Total hrs</span><span />
          </div>
          {job.labour.map((r, i) => (
            <div className="row-card" key={r.id}>
              <span className="row-num">Labour {i + 1}</span>
              <Field label="Date" type="date" value={r.date} onChange={v => setRow('labour', r.id, { date: v })} readOnly={ro} className="c-date" />
              <Field label="Name" value={r.name} onChange={v => setRow('labour', r.id, { name: v })} readOnly={ro} className="c-name" />
              <Field label="Start" type="time" value={r.start} onChange={v => setRow('labour', r.id, { start: v })} readOnly={ro} className="c-start" />
              <Field label="Finish" type="time" value={r.finish} onChange={v => setRow('labour', r.id, { finish: v })} readOnly={ro} className="c-finish" />
              <Field label="Travel (hrs)" value={r.travel} inputMode="decimal" onChange={v => setRow('labour', r.id, { travel: v })} readOnly={ro} className="c-travel" />
              <Field label="Total hrs" value={r.totalHours} inputMode="decimal" onChange={v => setRow('labour', r.id, { totalHours: v })} readOnly={ro} className="c-total" />
              {editable && (
                <button type="button" className="row-remove" onClick={() => removeRow('labour', r.id)} aria-label={`Remove labour row ${i + 1}`}>
                  <Icon name="trash" size={17} />
                </button>
              )}
            </div>
          ))}
        </div>
        {errors.labour && <p className="field-msg error">{errors.labour}</p>}
        {editable && (
          <Button icon="plus" onClick={() => {
            const prev = job.labour[job.labour.length - 1];
            addRow('labour', blankLabour(prev?.date || d.jobDate));
          }}>Add labour row</Button>
        )}
      </Section>

      <Section title="Job description" id="description">
        <Field
          label="Job description"
          multiline rows={5}
          value={d.description}
          onChange={v => setDetail('description', v)}
          readOnly={ro}
          error={errors.description}
          placeholder="What was done on site…"
        />
      </Section>

      <Section title="Materials used" subtitle="Quantity, materials used and supplier. Costs are completed by the office.">
        <div className="rows rows-materials">
          <div className="rows-head" aria-hidden>
            <span>Qty.</span><span>Materials used</span><span>Supplier</span><span />
          </div>
          {job.materials.map((r, i) => (
            <div className="row-card" key={r.id}>
              <span className="row-num">Item {i + 1}</span>
              <Field label="Qty." value={r.quantity} onChange={v => setRow('materials', r.id, { quantity: v })} readOnly={ro} className="c-qty" />
              <Field label="Materials used" value={r.description} onChange={v => setRow('materials', r.id, { description: v })} readOnly={ro} className="c-desc" />
              <Field label="Supplier" value={r.supplier} onChange={v => setRow('materials', r.id, { supplier: v })} readOnly={ro} className="c-supplier" />
              {editable && (
                <button type="button" className="row-remove" onClick={() => removeRow('materials', r.id)} aria-label={`Remove material ${i + 1}`}>
                  <Icon name="trash" size={17} />
                </button>
              )}
            </div>
          ))}
        </div>
        {editable && <Button icon="plus" onClick={() => addRow('materials', blankMaterial())}>Add material</Button>}
      </Section>

      <Section title="Labour hours" subtitle="Hours to charge against each labour line (HR). Rates are applied by the office.">
        <div className="form-grid form-grid-3">
          <Field label="LABOUR – Tradesman (HR)" value={job.hours.tradesman} inputMode="decimal" onChange={v => setHours('tradesman', v)} readOnly={ro} />
          <Field label="LABOUR – Senior Apprentice (HR)" value={job.hours.seniorApprentice} inputMode="decimal" onChange={v => setHours('seniorApprentice', v)} readOnly={ro} />
          <Field label="LABOUR – Apprentice (HR)" value={job.hours.apprentice} inputMode="decimal" onChange={v => setHours('apprentice', v)} readOnly={ro} />
        </div>
      </Section>

      <Section title="Client email">
        <Field label="Email" type="email" inputMode="email" value={d.email} onChange={v => setDetail('email', v)} readOnly={ro} autoComplete="email" />
      </Section>
    </>
  );
}
