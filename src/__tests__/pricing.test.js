import { describe, it, expect } from 'vitest';
import { computeTotals, exGstFromInc, parseQuantity } from '../lib/pricing';
import { toCents, formatCents, formatAUD, formatDate, parseNumber, sanitizeDecimal, formatTime12, maskTime, normalizeTime } from '../lib/format';
import { computeHours } from '../features/job/rows';
import { newJob, toSavePayload, validateForSubmit, normalizeJob, checkProgress, hoursFromLabour, withAutoHours, shortName, nextDay, labourForNextDay, labourDayNumbers } from '../lib/jobModel';
import { ALL_CHECK_ITEMS, TOTAL_CHECKS } from '../data/checklist';
import { splitTime, combineTime, guessPeriod } from '../lib/time';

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

describe('times', () => {
  it('shows times in 12-hour format with am/pm', () => {
    expect(formatTime12('07:00')).toBe('7:00 am');
    expect(formatTime12('12:00')).toBe('12:00 pm');
    expect(formatTime12('00:15')).toBe('12:15 am');
    expect(formatTime12('15:45')).toBe('3:45 pm');
    expect(formatTime12('')).toBe('');
    expect(formatTime12('soon')).toBe('soon');
  });
  it('combines a typed 12-hour time with am/pm', () => {
    expect(combineTime('7:30', 'am')).toBe('07:30');
    expect(combineTime('7:30', 'pm')).toBe('19:30');
    expect(combineTime('12:15', 'am')).toBe('00:15');
    expect(combineTime('12:15', 'pm')).toBe('12:15');
    expect(combineTime('15:45', 'am')).toBe('15:45'); // typed as 24-hour: kept
    expect(combineTime('7:3', 'am')).toBe('');
    expect(combineTime('7:75', 'am')).toBe('');
    expect(splitTime('19:30')).toEqual({ text: '7:30', period: 'pm' });
    expect(splitTime('00:15')).toEqual({ text: '12:15', period: 'am' });
    expect(splitTime('')).toEqual({ text: '', period: null });
    expect([6, 7, 11].map(guessPeriod)).toEqual(['am', 'am', 'am']);
    expect([12, 1, 3, 5].map(guessPeriod)).toEqual(['pm', 'pm', 'pm', 'pm']);
  });
  it('turns typed numbers into a time', () => {
    expect(maskTime('7')).toBe('7');
    expect(maskTime('73')).toBe('73');
    expect(maskTime('730')).toBe('7:30');
    expect(maskTime('1545')).toBe('15:45');
    expect(maskTime('15:45')).toBe('15:45');
    expect(maskTime('154599')).toBe('15:45');
    expect(normalizeTime('7:30')).toBe('07:30');
    expect(normalizeTime('0730')).toBe('07:30');
    expect(normalizeTime('25:00')).toBe('');
    expect(normalizeTime('7:61')).toBe('');
    expect(normalizeTime('73')).toBe('');
  });
});

describe('GST totals', () => {
  const job = {
    hours: { tradesman: '4.5', seniorApprentice: '', apprentice: '2' },
    materials: [{ id: 'a', quantity: '3' }, { id: 'b', quantity: '10m' }, { id: 'c', quantity: '' }, { id: 'd', quantity: '1' }],
  };
  const pricing = { tradesman_rate: '110', senior_apprentice_rate: '80', apprentice_rate: '55', disposal_fee: '20', gst_rate: '0.1', invoice_number: ' INV-7 ' };

  it('prices materials per item ex GST × quantity, adds labour, then 10% GST', () => {
    const t = computeTotals({
      ...job, pricing,
      materialPrices: { a: { unit_cost_ex_gst: '12.50' }, b: { unit_cost_ex_gst: '1.99' }, c: { unit_cost_ex_gst: '40' }, d: {} },
    });
    // materials: 3×12.50 = 37.50, 10×1.99 = 19.90, blank qty counts as 1 → 40 → 97.40
    expect(t.materialLines.map(l => l.exCents)).toEqual([3750, 1990, 4000, null]);
    expect(t.materialLines[0].unitCents).toBe(1250);
    expect(t.materialsExCents).toBe(9740);
    // labour: 4.5×110 = 495, 2×55 = 110 → 605
    expect(t.labourExCents).toBe(60500);
    expect(t.totalExGstCents).toBe(70240);
    expect(t.gstCents).toBe(7024);
    expect(t.totalIncGstCents).toBe(77264);
    expect(t.invoiceNumber).toBe('INV-7');
  });

  it('leaves an unused labour line completely blank', () => {
    const t = computeTotals({ ...job, pricing, materialPrices: {} });
    const senior = t.labour.find(l => l.key === 'seniorApprentice');
    expect(senior).toMatchObject({ hours: null, rateCents: null, amountCents: null });
    expect(t.labour.find(l => l.key === 'apprentice').label).toBe('LABOUR - Junior Apprentice');
  });

  it('adds sundries (ex GST) to the total before GST is added', () => {
    const t = computeTotals({ hours: {}, pricing, materials: [{ id: 'a', quantity: '2' }], materialPrices: { a: { unit_cost_ex_gst: '50' } },
      sundries: [{ id: 's1', amount: '15' }, { id: 's2', amount: '4.50' }, { id: 's3', amount: '' }] });
    expect(t.sundriesCents).toBe(1950);
    expect(t.totalExGstCents).toBe(11950); // $100 materials + $19.50 sundries
    expect(t.gstCents).toBe(1195);         // 10% of the whole $119.50
    expect(t.totalIncGstCents).toBe(13145);
  });

  it('keeps line amounts saved before per-item pricing', () => {
    const t = computeTotals({ hours: {}, pricing, materials: [{ id: 'a', quantity: '2' }, { id: 'b' }],
      materialPrices: { a: { cost: '55' }, b: { cost_ex_gst: '12.34' } } });
    expect(t.materialLines.map(l => l.exCents)).toEqual([5000, 1234]);
  });

  it('reads quantities from free text', () => {
    expect(parseQuantity('3')).toBe(3);
    expect(parseQuantity('2.5 m')).toBe(2.5);
    expect(parseQuantity('x4')).toBe(4);
    expect(parseQuantity('')).toBe(1);
    expect(parseQuantity('1,000')).toBe(1000);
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

describe('multi-day labour', () => {
  it('works out the next calendar day', () => {
    expect(nextDay('2026-12-02')).toBe('2026-12-03');
    expect(nextDay('2026-12-31')).toBe('2027-01-01');
    expect(nextDay('2028-02-28')).toBe('2028-02-29');
  });
  it('copies the latest day\'s people onto the next day with blank times', () => {
    const labour = [
      { id: '1', date: '2026-12-02', name: 'Sam S.', workerId: 'u1', start: '07:00', finish: '15:00', totalHours: '8' },
      { id: '2', date: '2026-12-03', name: 'Sam S.', workerId: 'u1', start: '07:00', finish: '12:00', totalHours: '5' },
      { id: '3', date: '2026-12-03', name: 'Jo A.', workerId: '', start: '07:00', finish: '12:00', totalHours: '5' },
      { id: '4', date: '2026-12-03', name: 'Sam S.', workerId: 'u1', start: '13:00', finish: '15:00', totalHours: '2' },
    ];
    const rows = labourForNextDay(labour, '2026-12-01');
    expect(rows.map(r => [r.date, r.name, r.workerId, r.start, r.totalHours])).toEqual([
      ['2026-12-04', 'Sam S.', 'u1', '', ''], ['2026-12-04', 'Jo A.', '', '', ''],
    ]);
    expect(labourForNextDay([], '2026-12-01').map(r => r.date)).toEqual(['2026-12-02']);
    expect([...labourDayNumbers(labour)]).toEqual([['2026-12-02', 1], ['2026-12-03', 2]]);
  });
});

describe('labour names', () => {
  it('shows first name and last initial', () => {
    expect(shortName('Sam Sparks')).toBe('Sam S.');
    expect(shortName('  mary   jane watson ')).toBe('mary W.');
    expect(shortName('Alex')).toBe('Alex');
    expect(shortName('Sam S.')).toBe('Sam S.');
    expect(shortName('')).toBe('');
  });
  it('pre-fills the first labour row with the short name', () => {
    expect(newJob({ tradesperson: 'Sam Sparks' }).labour[0].name).toBe('Sam S.');
  });
});

describe('labour hours by role', () => {
  const team = [
    { id: 'u1', full_name: 'Sam', trade_role: 'tradesman' },
    { id: 'u2', full_name: 'Jo', trade_role: 'apprentice' },
    { id: 'u3', full_name: 'Kim', trade_role: null },
  ];
  it('adds each linked person\'s hours to their role, leaving unused roles blank', () => {
    const labour = [
      { workerId: 'u1', totalHours: '5' }, { workerId: 'u1', totalHours: '2.5' },
      { workerId: 'u2', totalHours: '4' }, { workerId: 'u3', totalHours: '3' }, { workerId: '', totalHours: '9' },
    ];
    expect(hoursFromLabour(labour, team)).toEqual({ tradesman: '7.5', seniorApprentice: '', apprentice: '4' });
  });
  it('leaves hours alone when nobody with a role is linked', () => {
    const j = { labour: [{ workerId: '', totalHours: '3' }], hours: { tradesman: '3', seniorApprentice: '', apprentice: '' } };
    expect(hoursFromLabour(j.labour, team)).toBeNull();
    expect(withAutoHours(j, team)).toBe(j);
  });
});

describe('labour hours', () => {
  it('computes finish - start + travel', () => {
    expect(computeHours('07:00', '11:30', '0.5')).toBe('5');
    expect(computeHours('22:00', '01:15', '')).toBe('3.25');
    expect(computeHours('07:00', '', '')).toBe('');
  });
  it('accepts travel as text, and doesn\'t add travel marked "inc"', () => {
    expect(computeHours('07:00', '11:30', '1')).toBe('5.5');
    expect(computeHours('07:00', '11:30', '0.5 hrs')).toBe('5');
    expect(computeHours('07:00', '11:30', '(inc)')).toBe('4.5');
    expect(computeHours('07:00', '11:30', '0.5 (inc)')).toBe('4.5');
    expect(computeHours('07:00', '11:30', 'Inc.')).toBe('4.5');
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
    expect(p.sundries).toEqual([]);
    expect(p.signatures.denham.image).toBeNull();
  });

  it('flags missing required information before submit', () => {
    const j = newJob();
    const fields = validateForSubmit(j).map(i => i.field);
    expect(fields).toEqual(expect.arrayContaining(['address', 'clientOrder', 'description', 'declaration', 'checks']));
    expect(fields).not.toContain('denhamSig'); // the Denham signature is optional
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
