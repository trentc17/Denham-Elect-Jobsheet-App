import { useMemo } from 'react';
import { Section, Field, Button, Notice } from '../../components/ui';
import { computeTotals, LABOUR_LINES } from '../../lib/pricing';
import { formatCents, sanitizeDecimal } from '../../lib/format';

/** Administrator-only pricing for one job. Fully controlled by the parent. */
export default function PricingPanel({ job, pricing, setPricing, materialPrices, setMaterialPrices, onSave, saving, dirty, onApplyDefaults, readOnly }) {
  const totals = useMemo(
    () => computeTotals({ hours: job.hours, pricing, materials: job.materials, materialPrices, sundries: job.sundries }),
    [job.hours, job.materials, job.sundries, pricing, materialPrices],
  );
  const setP = (k, v) => setPricing(p => ({ ...p, [k]: sanitizeDecimal(v) }));
  const setM = (id, k, v) => setMaterialPrices(m => ({ ...m, [id]: { ...(m[id] || {}), [k]: sanitizeDecimal(v), prefilled: false } }));
  const gstPct = pricing.gst_rate === '' || pricing.gst_rate == null ? '' : String(Math.round(Number(pricing.gst_rate) * 10000) / 100);

  return (
    <div className="pricing">
      <Section title="Invoice" subtitle="Printed next to the logo at the top of the priced job sheet.">
        <Field label="Invoice #" value={pricing.invoice_number ?? ''} readOnly={readOnly} autoComplete="off"
          onChange={v => setPricing(p => ({ ...p, invoice_number: v.slice(0, 60) }))} placeholder="e.g. INV-1042" />
      </Section>

      <Section
        title="Labour charges"
        subtitle="Hours come from the job sheet; rates come from Settings → Hourly rates. A line with no hours stays blank. Correct hours on the Correct tab if needed."
        actions={!readOnly && <Button size="sm" onClick={onApplyDefaults}>Reset to standard rates</Button>}
      >
        <div className="price-table">
          <div className="price-head"><span>Line</span><span>Hours</span><span>Rate ($/hr ex GST)</span><span className="num">Amount</span></div>
          {LABOUR_LINES.map(line => {
            const t = totals.labour.find(l => l.key === line.key);
            return (
              <div className="price-row" key={line.key}>
                <span className="price-label">{line.label}</span>
                <span>{t.hours ?? '—'}</span>
                <Field label={`${line.label} rate`} className="sr-label" value={pricing[line.rateKey] ?? ''} inputMode="decimal" onChange={v => setP(line.rateKey, v)} readOnly={readOnly} placeholder="0.00" />
                <span className="num">{formatCents(t.amountCents) || '—'}</span>
              </div>
            );
          })}
        </div>
      </Section>

      <Section title="Materials" subtitle="Enter the cost of ONE item, excluding GST. The line total (quantity × cost) is worked out for you. Items priced before are filled in with their last price. Charge any disposal or recycling as a material line (add it on the Correct tab if the electrician hasn't).">
        {job.materials.length === 0 ? <p className="muted">No materials on this job.</p> : (
          <div className="price-table price-materials">
            <div className="price-head"><span>Qty.</span><span>Materials used</span><span>Supplier</span><span>$ Cost each (exc GST)</span><span className="num">$ Total exc GST</span></div>
            {job.materials.map(m => {
              const mp = materialPrices[m.id] || {};
              const line = totals.materialLines.find(l => l.id === m.id);
              return (
                <div className="price-row" key={m.id}>
                  <span>{m.quantity || <span className="muted">1</span>}</span>
                  <span className="price-label">{m.description || <span className="muted">—</span>}</span>
                  <span className="muted">{m.supplier}</span>
                  <Field label={`Cost each exc GST for ${m.description}`} className="sr-label" value={mp.unit_cost_ex_gst ?? ''} inputMode="decimal" onChange={v => setM(m.id, 'unit_cost_ex_gst', v)} readOnly={readOnly} placeholder="0.00"
                    hint={mp.prefilled ? 'Last price – check it' : undefined} />
                  <span className="num">{formatCents(line?.exCents) || '—'}</span>
                </div>
              );
            })}
          </div>
        )}
      </Section>

      <Section title="Sundries" subtitle="Flat charges entered on the job sheet, excluding GST. They're added to the total before GST. Change them on the Correct tab.">
        {job.sundries.length === 0 ? <p className="muted">No sundries on this job.</p> : (
          <div className="price-table price-sundries">
            <div className="price-head"><span>Sundries</span><span className="num">$ Amount exc GST</span></div>
            {job.sundries.map(x => (
              <div className="price-row" key={x.id}>
                <span className="price-label">{x.description || <span className="muted">—</span>}</span>
                <span className="num">{formatCents(totals.sundryLines.find(l => l.id === x.id)?.amountCents) || '—'}</span>
              </div>
            ))}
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
            <div><dt>Sundries (ex GST)</dt><dd>{formatCents(totals.sundriesCents)}</dd></div>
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
