import { CHECK_GROUPS, MEN_READINGS } from '../../data/checklist';
import { DECLARATION_TEXT, DECLARATION_BOLD } from '../../data/declaration';
import { checkProgress } from '../../lib/jobModel';
import { formatDate, formatCents } from '../../lib/format';
import { LABOUR_LINES } from '../../lib/pricing';
import { Section } from '../../components/ui';
import PrivateImage from '../../components/PrivateImage';

const Item = ({ label, children, wide }) => (
  <div className={`dl-item ${wide ? 'dl-wide' : ''}`}>
    <dt>{label}</dt>
    <dd>{children || <span className="muted">—</span>}</dd>
  </div>
);

/** Read-only presentation of a complete job sheet. Pass `totals` to show pricing (admin). */
export default function JobSheetView({ job, totals }) {
  const d = job.details;
  const r = job.checks.readings;
  const { marked, total } = checkProgress(job);
  const priceFor = id => totals?.materialLines.find(l => l.id === id);

  return (
    <div className="sheet-view">
      <Section title="Job details">
        <dl className="dl">
          {totals?.invoiceNumber && <Item label="Invoice #">{totals.invoiceNumber}</Item>}
          <Item label="Meter #">{d.meterNumber}</Item>
          <Item label="Client name / Order #">{d.clientOrder}</Item>
          <Item label="Tradesman">{d.tradesperson}</Item>
          <Item label="Elect. Safety Cert. #">{d.safetyCertificate}</Item>
          <Item label="Job address" wide>{d.address}</Item>
          <Item label="Job date">{formatDate(d.jobDate)}</Item>
          <Item label="Email">{d.email}</Item>
        </dl>
      </Section>

      <Section title="Labour">
        <div className="table-scroll">
          <table className="table">
            <thead><tr><th>Date</th><th>Name</th><th>Start</th><th>Finish</th><th>Travel</th><th className="num">Total hrs</th></tr></thead>
            <tbody>
              {job.labour.length ? job.labour.map(l => (
                <tr key={l.id}><td>{formatDate(l.date)}</td><td>{l.name}</td><td>{l.start}</td><td>{l.finish}</td><td>{l.travel}</td><td className="num">{l.totalHours}</td></tr>
              )) : <tr><td colSpan={6} className="muted">No labour recorded</td></tr>}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Job description">
        <p className="prewrap">{d.description || <span className="muted">—</span>}</p>
      </Section>

      <Section title="Materials and charges">
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr><th>Qty.</th><th>Materials used</th><th>Supplier</th>{totals && <><th className="num">$ Cost each exc. GST</th><th className="num">$ Total exc. GST</th></>}</tr>
            </thead>
            <tbody>
              {job.materials.map(m => (
                <tr key={m.id}>
                  <td>{m.quantity}</td><td>{m.description}</td><td>{m.supplier}</td>
                  {totals && <><td className="num">{formatCents(priceFor(m.id)?.unitCents)}</td><td className="num">{formatCents(priceFor(m.id)?.exCents)}</td></>}
                </tr>
              ))}
              {!job.materials.length && <tr><td colSpan={totals ? 5 : 3} className="muted">No materials recorded</td></tr>}
              {job.sundries.map(x => (
                <tr key={x.id}>
                  <td /><td>{x.description} <span className="muted small">(sundry, no GST)</span></td><td />
                  {totals && <><td /><td className="num">{formatCents(totals.sundryLines.find(l => l.id === x.id)?.amountCents)}</td></>}
                </tr>
              ))}
              {(totals?.labour || LABOUR_LINES).map(l => (
                <tr className="row-charge" key={l.key}>
                  <td>{Number(job.hours[l.key]) > 0 ? `${job.hours[l.key]} HR` : ''}</td>
                  <td>{l.label}</td><td />
                  {totals && <><td className="num">{l.rateCents != null ? `${formatCents(l.rateCents)}/hr` : ''}</td><td className="num">{formatCents(l.amountCents)}</td></>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {totals && (
          <dl className="totals">
            {totals.sundriesCents > 0 && <div><dt>Includes sundries (no GST)</dt><dd>{formatCents(totals.sundriesCents)}</dd></div>}
            <div><dt>Total exc GST</dt><dd>{formatCents(totals.totalExGstCents)}</dd></div>
            <div><dt>GST</dt><dd>{formatCents(totals.gstCents)}</dd></div>
            <div className="grand"><dt>Total inc GST</dt><dd>{formatCents(totals.totalIncGstCents)}</dd></div>
          </dl>
        )}
      </Section>

      <Section title="Compulsory Installation Check and Test Sheet" subtitle={`${marked} of ${total} items marked`}>
        {CHECK_GROUPS.map(g => (
          <div key={g.id} className="check-group">
            <h4 className="check-group-title">{g.title}</h4>
            <table className="table table-checks">
              <tbody>
                {g.items.map(item => {
                  const v = job.checks.results[item.id];
                  return (
                    <tr key={item.id}>
                      <td className={item.bold ? 'strong' : ''}>
                        {item.text}
                        {item.reading && r[item.reading.key] && <span className="reading-chip">{item.reading.label}: {r[item.reading.key]} {item.reading.unit}</span>}
                        {item.men && <span className="reading-chip">{MEN_READINGS.map(m => `${m.label} ${r[m.key] || '—'} v`).join('   ')}</span>}
                      </td>
                      <td className="check-cell">{v ? <span className={`pill pill-${v === 'OK' ? 'ok' : 'na'}`}>{v}</span> : <span className="muted">—</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ))}
      </Section>

      <Section title="Comments"><p className="prewrap">{job.checks.comments || <span className="muted">—</span>}</p></Section>

      <Section title="Map">
        {job.map.notes && <p className="prewrap">{job.map.notes}</p>}
        {job.map.image ? <div className="map-view"><PrivateImage path={job.map.image} alt="Site map" /></div> : !job.map.notes && <p className="muted">No site map.</p>}
      </Section>

      {job.photos.length > 0 && (
        <Section title={`Photos (${job.photos.length})`}>
          <ul className="photo-grid">
            {job.photos.map((p, i) => (
              <li key={p.id} className="photo-card">
                <PrivateImage path={p.path} alt={p.caption || `Photo ${i + 1}`} className="photo-img" />
                {p.caption && <p className="photo-caption">{p.caption}</p>}
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="Declaration and sign-off">
        <div className="declaration-text">
          <p>{DECLARATION_TEXT} <strong><em>{DECLARATION_BOLD}</em></strong></p>
        </div>
        <div className="sig-view-grid">
          {[['denham', 'Denham to sign'], ['client', 'Client to sign']].map(([k, label]) => (
            <div className="sig-view" key={k}>
              <h4>{label}</h4>
              <div className="sig-box has-sig static">
                {job.signatures[k].image ? <PrivateImage path={job.signatures[k].image} alt={`${label} signature`} className="sig-img" /> : <span className="muted">Not signed</span>}
              </div>
              <p><span className="muted">Name/Position:</span> {job.signatures[k].namePosition || '—'}</p>
              <p><span className="muted">Date:</span> {formatDate(job.signatures[k].date) || '—'}</p>
            </div>
          ))}
        </div>
      </Section>
    </div>
  );
}
