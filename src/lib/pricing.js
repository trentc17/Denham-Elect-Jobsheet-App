import { toCents, parseNumber } from './format';

export const DEFAULT_GST_RATE = 0.1;

export const LABOUR_LINES = [
  { key: 'tradesman', label: 'LABOUR - Tradesman', rateKey: 'tradesman_rate' },
  { key: 'seniorApprentice', label: 'LABOUR - Senior Apprentice', rateKey: 'senior_apprentice_rate' },
  { key: 'apprentice', label: 'LABOUR - Junior Apprentice', rateKey: 'apprentice_rate' },
];

/** Ex-GST cents from a GST-inclusive amount. */
export function exGstFromInc(incCents, gstRate = DEFAULT_GST_RATE) {
  if (incCents === null || incCents === undefined) return null;
  return Math.round(incCents / (1 + gstRate));
}

/** Number of items from the quantity text ("3", "2.5", "10m", "x4"); 1 when no number is given. */
export function parseQuantity(q) {
  const m = /\d+(?:\.\d+)?/.exec(String(q ?? '').replace(/,/g, ''));
  return m ? Number(m[0]) : 1;
}

/**
 * Work out every line and total of the job sheet, in whole cents.
 * hours:  { tradesman, seniorApprentice, apprentice }  (text or numbers)
 * pricing: { tradesman_rate, senior_apprentice_rate, apprentice_rate, gst_rate, invoice_number }
 * materials: [{ id, quantity }], materialPrices: { [id]: { unit_cost_ex_gst } }
 * sundries: [{ id, amount }] – flat charges, entered excluding GST
 *
 * Materials are priced per item excluding GST; the line total is quantity ×
 * unit cost. Materials, labour and sundries add up to the total excluding
 * GST, and GST is added on that whole total at the end. A labour line with no
 * hours is left completely blank. (Disposal/recycling is charged as a
 * material line, not a separate fee.)
 */
export function computeTotals({ hours = {}, pricing = {}, materials = [], materialPrices = {}, sundries = [] }) {
  const gstRate = parseNumber(pricing.gst_rate) ?? DEFAULT_GST_RATE;

  const labour = LABOUR_LINES.map(line => {
    const h = parseNumber(hours[line.key]);
    const used = h !== null && h > 0;
    const rateCents = used ? toCents(pricing[line.rateKey]) : null;
    const amount = used && rateCents !== null ? Math.round(h * rateCents) : null;
    return { ...line, hours: used ? h : null, rateCents, amountCents: amount };
  });

  const materialLines = materials.map(m => {
    const p = materialPrices[m.id] || {};
    const qty = parseQuantity(m.quantity);
    const unitCents = toCents(p.unit_cost_ex_gst);
    let exCents = unitCents !== null ? Math.round(qty * unitCents) : null;
    // Jobs priced before per-item pricing: keep their saved line amounts.
    if (exCents === null) exCents = toCents(p.cost_ex_gst) ?? exGstFromInc(toCents(p.cost), gstRate);
    return { id: m.id, qty, unitCents, exCents };
  });

  const sundryLines = sundries.map(x => ({ id: x.id, amountCents: toCents(x.amount) }));

  const materialsEx = materialLines.reduce((s, l) => s + (l.exCents ?? 0), 0);
  const labourEx = labour.reduce((s, l) => s + (l.amountCents ?? 0), 0);
  const sundriesCents = sundryLines.reduce((s, l) => s + (l.amountCents ?? 0), 0);

  const totalExGst = materialsEx + labourEx + sundriesCents;
  const gst = Math.round(totalExGst * gstRate);
  return {
    gstRate,
    labour,
    materialLines,
    sundryLines,
    materialsExCents: materialsEx,
    labourExCents: labourEx,
    sundriesCents,
    totalExGstCents: totalExGst,
    gstCents: gst,
    totalIncGstCents: totalExGst + gst,
    invoiceNumber: String(pricing.invoice_number ?? '').trim(),
  };
}
