import { Field, Section } from '../../components/ui';
import { CHECK_GROUPS, MEN_READINGS } from '../../data/checklist';
import { checkProgress } from '../../lib/jobModel';
import MapField from '../../components/MapField';
import PhotoField from '../../components/PhotoField';

function Toggle({ value, onChange, disabled, label }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {['OK', 'N/A'].map(opt => (
        <button
          key={opt}
          type="button"
          className={`seg-btn ${value === opt ? `on on-${opt === 'OK' ? 'ok' : 'na'}` : ''}`}
          aria-pressed={value === opt}
          disabled={disabled}
          onClick={() => onChange(value === opt ? '' : opt)}
        >
          {opt}
        </button>
      ))}
    </div>
  );
}

export default function StepChecks({ job, update, editable }) {
  const { marked, ok, na, total } = checkProgress(job);
  const setResult = (id, v) => update(j => {
    const results = { ...j.checks.results };
    if (v) results[id] = v; else delete results[id];
    return { ...j, checks: { ...j.checks, results } };
  });
  const setReading = (k, v) => update(j => ({ ...j, checks: { ...j.checks, readings: { ...j.checks.readings, [k]: v } } }));
  const ro = !editable;

  return (
    <>
      <Section id="checks" title="Compulsory Installation Check and Test Sheet" subtitle="Mark each item OK or N/A. Leave blank only if not yet checked.">
        <div className="progress-wrap" aria-label={`${marked} of ${total} checks marked`}>
          <div className="progress"><div className="progress-bar" style={{ width: `${(marked / total) * 100}%` }} /></div>
          <span className="progress-text"><strong>{marked} / {total}</strong> marked · {ok} OK · {na} N/A</span>
        </div>

        {CHECK_GROUPS.map(group => (
          <div className="check-group" key={group.id}>
            <h4 className="check-group-title">{group.title}</h4>
            <ul className="check-list">
              {group.items.map(item => (
                <li key={item.id} className={`check-item ${job.checks.results[item.id] ? 'is-marked' : ''}`}>
                  <div className="check-text">
                    <span className={item.bold ? 'strong' : ''}>{item.text}</span>
                    {item.reading && (
                      <label className="reading">
                        <span>{item.reading.label}</span>
                        <input
                          value={job.checks.readings[item.reading.key]}
                          onChange={e => setReading(item.reading.key, e.target.value)}
                          readOnly={ro}
                          inputMode="decimal"
                          aria-label={`${item.reading.label} – ${item.text}`}
                        />
                        <span className="unit">{item.reading.unit}</span>
                      </label>
                    )}
                    {item.men && (
                      <div className="men-row">
                        {MEN_READINGS.map(m => (
                          <label className="reading" key={m.key}>
                            <span>({m.label}</span>
                            <input
                              value={job.checks.readings[m.key]}
                              onChange={e => setReading(m.key, e.target.value)}
                              readOnly={ro}
                              inputMode="decimal"
                              aria-label={`MEN removed test ${m.label} volts`}
                            />
                            <span className="unit">v)</span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                  <Toggle value={job.checks.results[item.id]} onChange={v => setResult(item.id, v)} disabled={ro} label={item.text} />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </Section>

      <Section title="Comments">
        <Field
          label="Comments"
          multiline rows={4}
          value={job.checks.comments}
          onChange={v => update(j => ({ ...j, checks: { ...j.checks, comments: v } }))}
          readOnly={ro}
        />
      </Section>

      <Section title="Map" subtitle="Site map of underground services and installation locations.">
        <Field
          label="Map notes"
          multiline rows={2}
          value={job.map.notes}
          onChange={v => update(j => ({ ...j, map: { ...j.map, notes: v } }))}
          readOnly={ro}
        />
        <MapField value={job.map.image} onChange={v => update(j => ({ ...j, map: { ...j.map, image: v } }))} disabled={ro} />
      </Section>

      <Section title="Photos" subtitle="Switchboard, meter box, completed work and anything worth recording.">
        <PhotoField photos={job.photos} onChange={photos => update(j => ({ ...j, photos }))} disabled={ro} />
      </Section>
    </>
  );
}
