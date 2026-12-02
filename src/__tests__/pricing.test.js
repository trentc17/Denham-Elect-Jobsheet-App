import { describe, it, expect } from 'vitest';
import { computeTotals, exGstFromInc } from '../lib/pricing';
import { toCents, formatCents, formatAUD, formatDate, parseNumber, sanitizeDecimal } from '../lib/format';
import { computeHours } from '../features/job/rows';
import { newJob, toSavePayload, validateForSubmit, normalizeJob, checkProgress } from '../lib/jobModel';
import { ALL_CHECK_ITEMS, TOTAL_CHECKS } from '../data/checklist';

describe('money', () => {
  it('parses and rounds to cents without float drift', () => {
    expect(toCents('1.005')).toBe(101);
    expect(toCents('$1,234.50')).toBe(123450);
    expect(toCents('0.1') + toCents('0.2')).toBe(30);
    expect(toCents('')).toBeNull();
    expect(parseNumber('abc')).toBeNull();
  });
  it('formats Australian dollars', () => {
    expect(formatCents(123450)).toBe('$1,234.50');
    expect(formatAUD('')).toBe('');
    expect(formatAUD(0, { blankIfEmpty: false })).toBe('$0.00');
  });
  it('formats dates as dd/mm/yyyy', () => {
    expect(formatDate('2026-12-01')).toBe('01/12/2026');
    expect(formatDate('')).toBe('');
  });
  it('sanitises decimal input', () => {
    expect(sanitizeDecimal('1.2.3a')).toBe('1.23');
    expect(sanitizeDecimal('$45')).toBe('45');
  });
});

describe('GST totals', () => {
  const job = {
    hours: { tradesman: '4.5', seniorApprentice: '', apprentice: '2' },
    materials: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
  };
  const pricing = { tradesman_rate: '110', senior_apprentice_rate: '80', apprentice_rate: '55', disposal_fee: '20', gst_rate: '0.1' };

  it('adds labour and materials, then 10% GST (an old disposal_fee value is ignored)', () => {
    const t = computeTotals({
      ...job, pricing,
      materialPrices: { a: { cost: '55', cost_ex_gst: '' }, b: { cost: '', cost_ex_gst: '12.34' }, c: {} },
    });
    // labour: 4.5*110 = 495, 2*55 = 110 → 605; materials: 50 + 12.34 = 62.34
    expect(t.labourExCents).toBe(60500);
    expect(t.materialsExCents).toBe(6234);
    expect(t.totalExGstCents).toBe(66734);
    expect(t.gstCents).toBe(6673);
    expect(t.totalIncGstCents).toBe(73407);
    expect(t.labour.find(l => l.key === 'seniorApprentice').amountCents).toBeNull();
  });

  it('derives ex-GST from GST-inclusive cost', () => {
    expect(exGstFromInc(5500, 0.1)).toBe(5000);
    expect(exGstFromInc(1999, 0.1)).toBe(1817);
  });

  it('handles an unpriced job', () => {
    const t = computeTotals({ ...job, pricing: {}, materialPrices: {} });
    expect(t.totalIncGstCents).toBe(0);
  });
});

describe('labour hours', () => {
  it('computes finish - start + travel', () => {
    expect(computeHours('07:00', '11:30', '0.5')).toBe('5');
    expect(computeHours('22:00', '01:15', '')).toBe('3.25');
    expect(computeHours('07:00', '', '')).toBe('');
  });
});

describe('job model', () => {
  it('has the 28 checklist items from the paper sheet with unique ids', () => {
    expect(TOTAL_CHECKS).toBe(28);
    expect(new Set(ALL_CHECK_ITEMS.map(i => i.id)).size).toBe(28);
  });

  it('drops blank rows and local-only images when saving', () => {
    const j = newJob({ tradesperson: 'Alex' });
    j.materials.push({ id: 'x', quantity: '', description: '', supplier: '' });
    j.photos = [{ id: 'p1', path: 'data:image/jpeg;base64,AAAA', caption: '' }, { id: 'p2', path: 'job/photos/p2.jpg', caption: '' }];
    j.signatures.denham.image = 'data:image/png;base64,AAAA';
    const p = toSavePayload(j);
    expect(p.materials).toHaveLength(0);
    expect(p.labour).toHaveLength(1); // has a name
    expect(p.photos.map(x => x.id)).toEqual(['p2']);
    expect(p.signatures.denham.image).toBeNull();
  });

  it('flags missing required information before submit', () => {
    const j = newJob();
    const fields = validateForSubmit(j).map(i => i.field);
    expect(fields).toEqual(expect.arrayContaining(['address', 'clientOrder', 'description', 'declaration', 'denhamSig', 'checks']));
    const blocking = validateForSubmit(j).filter(i => !i.warning).map(i => i.field);
    expect(blocking).not.toContain('checks');
    expect(blocking).not.toContain('clientSig');
  });

  it('normalises partial server data safely', () => {
    const j = normalizeJob({ id: '1', checks: { results: { 'int-1': 'OK', 'int-2': 'N/A' } } });
    expect(j.details.address).toBe('');
    expect(checkProgress(j)).toEqual({ marked: 2, ok: 1, na: 1, total: 28 });
  });
});
