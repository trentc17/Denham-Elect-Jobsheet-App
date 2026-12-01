import { useMemo } from 'react';
import { Section, Field, Button, Notice } from '../../components/ui';
import { computeTotals, LABOUR_LINES, exGstFromInc } from '../../lib/pricing';
import { formatCents, sanitizeDecimal, toCents } from '../../lib/format';

/** Administrator-only pricing for one job. Fully controlled by the parent. */
export default function PricingPanel({ job, pricing, setPricing, materialPrices, setMaterialPrices, onSave, saving, dirty, onApplyDefaults, readOnly }) {
  const totals = useMemo(
    () => computeTotals({ hours: job.hours, pricing, materials: job.materials, materialPrices }),
    [job.hours, job.materials, pricing, materialPrices],
  );
  const setP = (k, v) => setPricing(p => ({ ...p, [k]: sanitizeDecimal(v) }));
  const setM = (id, k, v) => setMaterialPrices(m => ({ ...m, [id]: { ...(m[id] || {}), [k]: sanitizeDecimal(v) } }));
  const gstPct = pricing.gst_rate === '' || pricing.gst_rate == null ? '' : String(Math.round(Number(pricing.gst_rate) * 10000) / 100);

  return (
    <div className="pricing">
      <Section
        title="Labour charges"
        subtitle="Hours come from the electrician's job sheet; correct them on the Correct tab if needed."
        actions={!readOnly && <Button size="sm" onClick={onApplyDefaults}>Apply standard rates</Button>}
      >
        <div className="price-table">
          <div className="price-head"><span>Line</span><span>Hours</span><span>Rate ($/hr ex GST)</span><span className="num">Amount</span></div>
          {LABOUR_LINES.map(line => {
            const t = totals.labour.find(l => l.key === line.key);
            return (
              <div className="price-row" key={line.key}>
                <span className="price-label">{line.label}</span>
                <span>{job.hours[line.key] || '—'}</span>
                <Field label={`${line.label} rate`} className="sr-label" value={pricing[line.rateKey] ?? ''} inputMode="decimal" onChange={v => setP(line.rateKey, v)} readOnly={readOnly} placeholder="0.00" />
                <span className="num">{formatCents(t.amountCents) || '—'}</span>
              </div>
            );
          })}
          <div className="price-row">
            <span className="price-label">Recycle / disposal Fee</span>
            <span />
            <Field label="Disposal fee" className="sr-label" value={pricing.disposal_fee ?? ''} inputMode="decimal" onChange={v => setP('disposal_fee', v)} readOnly={readOnly} placeholder="0.00" />
            <span className="num">{formatCents(totals.disposalCents) || '—'}</span>
          </div>
        </div>
      </Section>

      <Section title="Materials" subtitle="Enter the cost including GST; the ex-GST amount is worked out automatically unless you enter it.">
        {job.materials.length === 0 ? <p className="muted">No materials on this job.</p> : (
          <div className="price-table price-materials">
            <div className="price-head"><span>Qty.</span><span>Materials used</span><span>Supplier</span><span>$ Cost (inc GST)</span><span>$ Cost exc. GST</span></div>
            {job.materials.map(m => {
              const mp = materialPrices[m.id] || {};
              const auto = mp.cost && !mp.cost_ex_gst ? exGstFromInc(toCents(mp.cost), totals.gstRate) : null;
              return (
                <div className="price-row" key={m.id}>
                  <span>{m.quantity}</span>
                  <span className="price-label">{m.description || <span className="muted">—</span>}</span>
                  <span className="muted">{m.supplier}</span>
                  <Field label={`Cost for ${m.description}`} className="sr-label" value={mp.cost ?? ''} inputMode="decimal" onChange={v => setM(m.id, 'cost', v)} readOnly={readOnly} placeholder="0.00" />
                  <Field label={`Cost exc GST for ${m.description}`} className="sr-label" value={mp.cost_ex_gst ?? ''} inputMode="decimal" onChange={v => setM(m.id, 'cost_ex_gst', v)} readOnly={readOnly} placeholder={auto != null ? (auto / 100).toFixed(2) : '0.00'} />
                </div>
              );
            })}
          </div>
        )}
      </Section>

      <Section title="Totals">
        <div className="totals-layout">
          <Field label="GST rate (%)" value={gstPct} inputMode="decimal" readOnly={readOnly}
            onChange={v => setPricing(p => ({ ...p, gst_rate: v === '' ? '' : String(Number(sanitizeDecimal(v)) / 100) }))} />
          <dl className="totals">
            <div><dt>Materials (ex GST)</dt><dd>{formatCents(totals.materialsExCents)}</dd></div>
            <div><dt>Labour (ex GST)</dt><dd>{formatCents(totals.labourExCents)}</dd></div>
            <div><dt>Disposal fee</dt><dd>{formatCents(totals.disposalCents)}</dd></div>
            <div className="sep"><dt>Total exc GST</dt><dd>{formatCents(totals.totalExGstCents)}</dd></div>
            <div><dt>GST</dt><dd>{formatCents(totals.gstCents)}</dd></div>
            <div className="grand"><dt>Total inc GST</dt><dd>{formatCents(totals.totalIncGstCents)}</dd></div>
          </dl>
        </div>
        {!readOnly && (
          <div className="toolbar end">
            {dirty && <span className="muted small">Unsaved pricing changes</span>}
            <Button variant="primary" icon="check" onClick={() => onSave(totals)} loading={saving} disabled={!dirty}>Save pricing</Button>
          </div>
        )}
        {readOnly && <Notice tone="info">Pricing is locked because this job is completed.</Notice>}
      </Section>
    </div>
  );
}
