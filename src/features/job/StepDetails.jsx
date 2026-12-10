import { Fragment, useId, useMemo, useState } from 'react';
import { Field, Section, Button } from '../../components/ui';
import Icon from '../../components/Icon';
import { blankLabour, blankMaterial, blankSundry, withAutoHours, shortName, labourForNextDay, labourDayNumbers, TRADE_ROLES } from '../../lib/jobModel';
import { sanitizeDecimal, formatCents, toCents, formatDate } from '../../lib/format';
import { computeHours } from './rows';
import { useTeam } from './useTeam';
import TimeField from './TimeField';
import AddressField from './AddressField';
import { useSuggestions } from './useSuggestions';

const OTHER = '__other';
const roleLabel = r => TRADE_ROLES.find(x => x.value === r)?.label;

/** Pick a team member for a labour row (their trade role sets the hours line), or type any name. */
function WorkerField({ row, team, onChange, readOnly, index }) {
  const id = useId();
  const [typing, setTyping] = useState(() => !row.workerId && Boolean(row.name));
  if (readOnly || team.length === 0) {
    return <Field label="Name" value={row.name} onChange={v => onChange({ name: v, workerId: '' })} readOnly={readOnly} className="c-name" />;
  }
  const listed = team.some(t => t.id === row.workerId);
  const value = row.workerId || (typing ? OTHER : '');
  return (
    <div className="field c-name">
      <label htmlFor={id}>Name</label>
      <select id={id} value={value} onChange={e => {
        const v = e.target.value;
        if (v === OTHER) { setTyping(true); onChange({ workerId: '', name: '' }); return; }
        setTyping(false);
        const t = team.find(x => x.id === v);
        onChange({ workerId: v, name: t ? shortName(t.full_name) : '' });
      }}>
        <option value="">Choose…</option>
        {team.map(t => (
          <option key={t.id} value={t.id}>{t.full_name}{roleLabel(t.trade_role) ? ` (${roleLabel(t.trade_role)})` : ''}</option>
        ))}
        {row.workerId && !listed && <option value={row.workerId}>{row.name}</option>}
        <option value={OTHER}>Someone else…</option>
      </select>
      {value === OTHER && (
        <input aria-label={`Name for labour row ${index + 1}`} value={row.name} placeholder="Type their name"
          onChange={e => onChange({ name: e.target.value, workerId: '' })} style={{ marginTop: 6 }} />
      )}
    </div>
  );
}

/** Tradesman on the job sheet: pick from users with the Tradesman job role, or type a name. */
function TradesmanField({ value, team, onChange, readOnly, error }) {
  const id = 'tradesperson';
  const tradies = team.filter(t => t.trade_role === 'tradesman');
  const listed = tradies.some(t => t.full_name === value);
  const [typing, setTyping] = useState(() => Boolean(value) && !listed && tradies.length > 0);
  if (readOnly || tradies.length === 0) {
    return <Field id={id} label="Tradesman" value={value} onChange={onChange} readOnly={readOnly} error={error} required autoComplete="name" />;
  }
  const selectValue = listed ? value : (typing || value ? OTHER : '');
  return (
    <div className={`field ${error ? 'field-error' : ''}`}>
      <label htmlFor={id}>Tradesman<span className="req" aria-hidden> *</span></label>
      <select id={id} value={selectValue} aria-invalid={error ? true : undefined} onChange={e => {
        const v = e.target.value;
        if (v === OTHER) { setTyping(true); onChange(''); return; }
        setTyping(false);
        onChange(v);
      }}>
        <option value="">Choose…</option>
        {tradies.map(t => <option key={t.id} value={t.full_name}>{t.full_name}</option>)}
        <option value={OTHER}>Someone else…</option>
      </select>
      {selectValue === OTHER && (
        <input aria-label="Tradesman name" value={value} placeholder="Type their name" autoComplete="name"
          onChange={e => onChange(e.target.value)} style={{ marginTop: 6 }} />
      )}
      {error && <p className="field-msg error">{error}</p>}
    </div>
  );
}

export default function StepDetails({ job, update, editable, errors = {} }) {
  const d = job.details;
  const team = useTeam();
  const { customers, materials } = useSuggestions(editable);
  const materialListId = useId();
  const supplierListId = useId();
  const suppliers = useMemo(() => [...new Set(materials.map(m => m.supplier).filter(Boolean))], [materials]);
  const setDetail = (k, v) => update(j => ({ ...j, details: { ...j.details, [k]: v } }));
  const setHours = (k, v) => update(j => ({ ...j, hours: { ...j.hours, [k]: sanitizeDecimal(v) } }));
  const auto = (section, j) => (section === 'labour' ? withAutoHours(j, team) : j);

  const setRow = (section, id, patch) => update(j => auto(section, {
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
  const addRow = (section, row) => update(j => auto(section, { ...j, [section]: [...j[section], row] }));
  const removeRow = (section, id) => update(j => auto(section, { ...j, [section]: j[section].filter(r => r.id !== id) }));
  const sundriesTotal = job.sundries.reduce((s, x) => s + (toCents(x.amount) ?? 0), 0);
  const linked = job.labour.some(l => team.find(t => t.id === l.workerId)?.trade_role);
  const dayOf = labourDayNumbers(job.labour);
  const multiDay = dayOf.size > 1;
  const weekday = iso => { const [y, m, dd] = iso.split('-').map(Number); return new Date(y, m - 1, dd).toLocaleDateString('en-AU', { weekday: 'short' }); };
  const ro = !editable;

  return (
    <>
      <Section title="Job details" subtitle="The header of the paper job sheet.">
        <div className="form-grid">
          <Field label="Meter #" value={d.meterNumber} onChange={v => setDetail('meterNumber', v)} readOnly={ro} autoComplete="off" />
          <Field id="clientOrder" label="Client name / Order #" value={d.clientOrder} onChange={v => setDetail('clientOrder', v)} readOnly={ro} error={errors.clientOrder} required />
          <TradesmanField value={d.tradesperson} team={team} onChange={v => setDetail('tradesperson', v)} readOnly={ro} error={errors.tradesperson} />
          <Field label="Elect. Safety Cert. #" value={d.safetyCertificate} onChange={v => setDetail('safetyCertificate', v)} readOnly={ro} autoComplete="off" />
          <AddressField value={d.address} customers={customers} readOnly={ro} error={errors.address}
            onChange={v => setDetail('address', v)}
            onPick={c => update(j => ({ ...j, details: { ...j.details, address: c.address, email: c.email || j.details.email, clientOrder: j.details.clientOrder.trim() ? j.details.clientOrder : (c.client_order || '') } }))} />
          <Field label="Job date" type="date" value={d.jobDate} onChange={v => setDetail('jobDate', v)} readOnly={ro} />
        </div>
      </Section>

      <Section
        title="Labour"
        subtitle="Date, name, start, finish, travel and total hours for each person. Type times with the number pad (730) and tap am or pm. Travel can be hours (0.5) or text – write “inc” if it's already included in the times."
        id="labour"
        tone={errors.labour ? 'error' : undefined}
      >
        <div className="rows rows-labour">
          <div className="rows-head" aria-hidden>
            <span>Date</span><span>Name</span><span>Start</span><span>Finish</span><span>Travel</span><span>Total hrs</span><span />
          </div>
          {job.labour.map((r, i) => (
            <Fragment key={r.id}>
            {multiDay && r.date && r.date !== job.labour[i - 1]?.date && (
              <div className="labour-day">Day {dayOf.get(r.date)} · {weekday(r.date)} {formatDate(r.date)}</div>
            )}
            <div className="row-card">
              <span className="row-num">Labour {i + 1}</span>
              <Field label="Date" type="date" value={r.date} onChange={v => setRow('labour', r.id, { date: v })} readOnly={ro} className="c-date" />
              <WorkerField row={r} team={team} index={i} readOnly={ro} onChange={patch => setRow('labour', r.id, patch)} />
              <TimeField label="Start" value={r.start} onChange={v => setRow('labour', r.id, { start: v })} readOnly={ro} className="c-start" />
              <TimeField label="Finish" value={r.finish} onChange={v => setRow('labour', r.id, { finish: v })} readOnly={ro} className="c-finish" />
              <Field label="Travel" value={r.travel} onChange={v => setRow('labour', r.id, { travel: v })} readOnly={ro} className="c-travel" placeholder="e.g. 0.5 or (inc)" autoComplete="off" />
              <Field label="Total hrs" value={r.totalHours} inputMode="decimal" onChange={v => setRow('labour', r.id, { totalHours: v })} readOnly={ro} className="c-total" />
              {editable && (
                <button type="button" className="row-remove" onClick={() => removeRow('labour', r.id)} aria-label={`Remove labour row ${i + 1}`}>
                  <Icon name="trash" size={17} />
                </button>
              )}
            </div>
            </Fragment>
          ))}
        </div>
        {errors.labour && <p className="field-msg error">{errors.labour}</p>}
        {editable && (
          <div className="toolbar">
            <Button icon="plus" onClick={() => {
              const prev = job.labour[job.labour.length - 1];
              addRow('labour', blankLabour(prev?.date || d.jobDate));
            }}>Add labour row</Button>
            <Button icon="clock" onClick={() => update(j => withAutoHours({ ...j, labour: [...j.labour, ...labourForNextDay(j.labour, j.details.jobDate)] }, team))}>
              Add another day
            </Button>
          </div>
        )}
        {editable && <p className="muted small">Job over more than one day? <strong>Add another day</strong> copies the same people onto the next day – just fill in their times. You can change any date.</p>}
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
              <Field label="Materials used" value={r.description} readOnly={ro} className="c-desc" list={materialListId} autoComplete="off"
                onChange={v => {
                  // Picking a known material fills in its usual supplier if none is entered
                  const known = materials.find(m => m.description.toLowerCase() === v.trim().toLowerCase());
                  setRow('materials', r.id, known && !r.supplier ? { description: v, supplier: known.supplier } : { description: v });
                }} />
              <Field label="Supplier" value={r.supplier} onChange={v => setRow('materials', r.id, { supplier: v })} readOnly={ro} className="c-supplier" list={supplierListId} autoComplete="off" />
              {editable && (
                <button type="button" className="row-remove" onClick={() => removeRow('materials', r.id)} aria-label={`Remove material ${i + 1}`}>
                  <Icon name="trash" size={17} />
                </button>
              )}
            </div>
          ))}
        </div>
        {editable && <Button icon="plus" onClick={() => addRow('materials', blankMaterial())}>Add material</Button>}
        {editable && materials.length > 0 && <p className="muted small">Start typing a material to pick from ones used before.</p>}
        <datalist id={materialListId}>{materials.map(m => <option key={m.description} value={m.description} />)}</datalist>
        <datalist id={supplierListId}>{suppliers.map(s => <option key={s} value={s} />)}</datalist>
      </Section>

      <Section
        title="Sundries"
        subtitle="Flat charges (e.g. parking, call-out). Enter the dollar amount excluding GST – GST is added to the final total."
      >
        {job.sundries.length > 0 && (
          <div className="rows rows-sundries">
            <div className="rows-head" aria-hidden>
              <span>Sundries</span><span>$ Amount</span><span />
            </div>
            {job.sundries.map((r, i) => (
              <div className="row-card" key={r.id}>
                <span className="row-num">Sundries {i + 1}</span>
                <Field label="Sundries" value={r.description} onChange={v => setRow('sundries', r.id, { description: v })} readOnly={ro} className="c-desc" />
                <Field label="$ Amount exc GST" value={r.amount} inputMode="decimal" onChange={v => setRow('sundries', r.id, { amount: sanitizeDecimal(v) })} readOnly={ro} className="c-amount" placeholder="0.00" />
                {editable && (
                  <button type="button" className="row-remove" onClick={() => removeRow('sundries', r.id)} aria-label={`Remove sundries line ${i + 1}`}>
                    <Icon name="trash" size={17} />
                  </button>
                )}
              </div>
            ))}
            <p className="muted small">Sundries total: <strong>{formatCents(sundriesTotal) || '$0.00'}</strong></p>
          </div>
        )}
        {!job.sundries.length && !editable && <p className="muted">No sundries.</p>}
        {editable && <Button icon="plus" onClick={() => addRow('sundries', blankSundry())}>Add sundries</Button>}
      </Section>

      <Section
        title="Labour hours"
        subtitle={linked
          ? 'Worked out from the labour rows above using each person’s role. You can still change them.'
          : 'Hours to charge against each labour line (HR). Pick people from the team list above to fill these in automatically.'}
      >
        <div className="form-grid form-grid-3">
          <Field label="LABOUR – Tradesman (HR)" value={job.hours.tradesman} inputMode="decimal" onChange={v => setHours('tradesman', v)} readOnly={ro} />
          <Field label="LABOUR – Senior Apprentice (HR)" value={job.hours.seniorApprentice} inputMode="decimal" onChange={v => setHours('seniorApprentice', v)} readOnly={ro} />
          <Field label="LABOUR – Junior Apprentice (HR)" value={job.hours.apprentice} inputMode="decimal" onChange={v => setHours('apprentice', v)} readOnly={ro} />
        </div>
      </Section>

      <Section title="Client email">
        <Field label="Email" type="email" inputMode="email" value={d.email} onChange={v => setDetail('email', v)} readOnly={ro} autoComplete="email" />
      </Section>
    </>
  );
}
