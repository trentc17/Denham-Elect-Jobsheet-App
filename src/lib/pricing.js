import { toCents, parseNumber } from './format';

export const DEFAULT_GST_RATE = 0.1;

export const LABOUR_LINES = [
  { key: 'tradesman', label: 'LABOUR - Tradesman', rateKey: 'tradesman_rate' },
  { key: 'seniorApprentice', label: 'LABOUR - Senior Apprentice', rateKey: 'senior_apprentice_rate' },
  { key: 'apprentice', label: 'LABOUR - Apprentice', rateKey: 'apprentice_rate' },
];

/** Ex-GST cents from a GST-inclusive amount. */
export function exGstFromInc(incCents, gstRate = DEFAULT_GST_RATE) {
  if (incCents === null || incCents === undefined) return null;
  return Math.round(incCents / (1 + gstRate));
}

/**
 * Work out every line and total of the job sheet, in whole cents.
 * hours:  { tradesman, seniorApprentice, apprentice }  (text or numbers)
 * pricing: { tradesman_rate, senior_apprentice_rate, apprentice_rate, disposal_fee, gst_rate }
 * materials: [{ id }], materialPrices: { [id]: { cost, cost_ex_gst } }
 */
export function computeTotals({ hours = {}, pricing = {}, materials = [], materialPrices = {} }) {
  const gstRate = parseNumber(pricing.gst_rate) ?? DEFAULT_GST_RATE;

  const labour = LABOUR_LINES.map(line => {
    const h = parseNumber(hours[line.key]);
    const rateCents = toCents(pricing[line.rateKey]);
    const amount = h !== null && rateCents !== null ? Math.round(h * rateCents) : null;
    return { ...line, hours: h, rateCents, amountCents: amount };
  });

  const materialLines = materials.map(m => {
    const p = materialPrices[m.id] || {};
    const costCents = toCents(p.cost);
    let exCents = toCents(p.cost_ex_gst);
    if (exCents === null && costCents !== null) exCents = exGstFromInc(costCents, gstRate);
    return { id: m.id, costCents, exCents };
  });

  const materialsEx = materialLines.reduce((s, l) => s + (l.exCents ?? 0), 0);
  const labourEx = labour.reduce((s, l) => s + (l.amountCents ?? 0), 0);
  const disposalCents = toCents(pricing.disposal_fee) ?? 0;

  const totalExGst = materialsEx + labourEx + disposalCents;
  const gst = Math.round(totalExGst * gstRate);
  return {
    gstRate,
    labour,
    materialLines,
    materialsExCents: materialsEx,
    labourExCents: labourEx,
    disposalCents,
    totalExGstCents: totalExGst,
    gstCents: gst,
    totalIncGstCents: totalExGst + gst,
  };
}
