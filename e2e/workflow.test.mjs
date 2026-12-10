// End-to-end test of the full electrician → administrator workflow, in a
// real browser against a real (local) Supabase.
//
//   npm run db:start          # local Supabase (Docker)
//   node scripts/seed-local.mjs
//   npm run dev -- --host 127.0.0.1 --port 5173   # with .env.local pointing at local Supabase
//   npm run test:e2e
//
// Set E2E_SCREENSHOTS=dir to keep screenshots of each step.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
import { seed, DEMO } from '../scripts/seed-local.mjs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const APP = process.env.E2E_URL || 'http://127.0.0.1:5173';
const SHOTS = process.env.E2E_SCREENSHOTS || '';
const service = createClient('http://127.0.0.1:54321',
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU',
  { auth: { persistSession: false } });

const CLIENT = `E2E Client ${Date.now()}`;
let browser, phone, desk, jobId;
const errors = [];

async function shot(page, name) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

function watch(page, who) {
  page.on('pageerror', e => errors.push(`${who} pageerror: ${e.message}`));
  page.on('console', m => {
    if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED|Failed to fetch/.test(m.text())) {
      errors.push(`${who} console: ${m.text()}`);
    }
  });
}

async function signIn(page, user) {
  await page.goto(APP);
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

async function draw(page, locator, path) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  const pts = path.map(([x, y]) => [box.x + x * box.width, box.y + y * box.height]);
  await page.mouse.move(...pts[0]);
  await page.mouse.down();
  for (const p of pts.slice(1)) await page.mouse.move(...p, { steps: 6 });
  await page.mouse.up();
}

async function waitSaved(page) {
  await page.getByText('All changes saved').waitFor({ timeout: 20000 });
}

before(async () => {
  await seed();
  browser = await chromium.launch();
  phone = await browser.newContext({ ...devices['iPhone 14'], acceptDownloads: true });
  desk = await browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
});

after(async () => {
  await browser?.close();
  if (jobId) await service.from('jobs').delete().eq('id', jobId);
});

test('electrician fills in the whole job sheet on an iPhone and submits it', async () => {
  const p = await phone.newPage();
  watch(p, 'electrician');
  await signIn(p, DEMO.sparky);
  await p.getByRole('link', { name: /New job sheet/ }).first().click();
  await p.getByLabel('Meter #').waitFor();
  jobId = p.url().split('/jobs/')[1];

  // Page 1 header
  await p.getByLabel('Meter #').fill('M-778899');
  await p.getByLabel(/Client name \/ Order #/).fill(CLIENT);
  await p.getByLabel(/Elect\. Safety Cert\. #/).fill('ESC-2026-0042');
  await p.getByLabel(/Job address/).fill('12 Knight Terrace, Denham WA 6537');
  assert.equal(await p.getByLabel(/^Tradesman/).inputValue(), 'Sam Sparks', 'tradesman prefilled');
  // Tradesman dropdown lists only users with the Tradesman job role
  const tradeOptions = await p.locator('#tradesperson option').allTextContents();
  assert.ok(tradeOptions.includes('Sam Sparks') && !tradeOptions.some(t => t.includes('Alex')), `tradesman options: ${tradeOptions}`);

  // Labour: the electrician is pre-picked; start/finish/travel → total hours worked out automatically
  const names = p.getByLabel('Name', { exact: true });
  assert.match(await names.first().locator('option:checked').textContent(), /Sam Sparks \(Tradesman\)/);
  await p.getByLabel('Start').first().fill('700');   // typed 12-hour, am guessed
  await p.getByLabel('Finish').first().fill('1130');
  const firstRow = p.locator('.rows-labour .row-card').first();
  assert.equal(await firstRow.locator('.c-start').getByRole('button', { name: 'am' }).getAttribute('aria-pressed'), 'true', 'am switched on');
  // Afternoon times: 4:30 guesses pm; the am/pm switch changes it
  await p.getByLabel('Finish').first().fill('430');
  assert.equal(await firstRow.locator('.c-finish').getByRole('button', { name: 'pm' }).getAttribute('aria-pressed'), 'true', 'pm guessed for 4:30');
  await firstRow.locator('.c-finish').getByRole('button', { name: 'am' }).click();
  await p.getByLabel('Finish').first().fill('1130'); // back to 11:30 am
  await p.getByLabel('Travel').first().fill('0.5');
  assert.equal(await p.getByLabel('Total hrs').first().inputValue(), '5');
  await p.getByRole('button', { name: 'Add labour row' }).click();
  await names.nth(1).selectOption({ label: 'Alex Volt (Junior Apprentice)' });
  await p.getByLabel('Start').nth(1).fill('07:00');
  await p.getByLabel('Finish').nth(1).fill('09:00');
  await p.getByLabel('Travel').nth(1).fill('(inc)'); // typed as text; "inc" isn't added again
  assert.equal(await p.getByLabel('Total hrs').nth(1).inputValue(), '2');
  // A second day: the same crew is copied onto the next day with blank times
  await p.getByRole('button', { name: 'Add another day' }).click();
  await p.getByText(/^Day 2 · /).waitFor();
  assert.equal(await p.getByLabel('Start').count(), 4);
  assert.equal(await p.getByLabel('Start').nth(2).inputValue(), '');
  await p.getByLabel('Start').nth(2).fill('07:00');
  await p.getByLabel('Finish').nth(2).fill('09:00'); // Sam: 2 more hours on day 2
  await p.getByRole('button', { name: 'Remove labour row 4' }).click(); // Alex not on day 2

  await p.getByLabel('Job description').fill('Replaced main switchboard.\nInstalled 4 RCBOs and tested all circuits.');
  await p.getByLabel('Qty.').first().fill('4');
  await p.getByLabel('Materials used').first().fill('RCBO 20A 30mA');
  await p.getByLabel('Supplier').first().fill('Rexel');
  await p.getByRole('button', { name: 'Add material' }).click();
  await p.getByLabel('Qty.').nth(1).fill('20m');
  await p.getByLabel('Materials used').nth(1).fill('2.5mm TPS cable');
  await p.getByLabel('Supplier').nth(1).fill('MMEM');
  // Hours go on each person's labour line automatically, from their job role
  assert.equal(await p.getByLabel('LABOUR – Tradesman (HR)').inputValue(), '7'); // 5 on day 1 + 2 on day 2
  assert.equal(await p.getByLabel('LABOUR – Senior Apprentice (HR)').inputValue(), '');
  assert.equal(await p.getByLabel('LABOUR – Junior Apprentice (HR)').inputValue(), '2');
  await p.getByRole('button', { name: 'Add sundries' }).click();
  await p.getByLabel('Sundries', { exact: true }).fill('Parking');
  await p.getByLabel('$ Amount exc GST').fill('15');
  await p.getByLabel('Email').fill('client@example.com');
  await waitSaved(p);
  await shot(p, '01-electrician-details');

  // Page 2: all 28 checks
  await p.getByRole('button', { name: /Installation checks/ }).last().click();
  await p.getByText('Compulsory Installation Check and Test Sheet').waitFor();
  const ok = p.locator('.seg-btn', { hasText: /^OK$/ });
  const n = await ok.count();
  assert.equal(n, 28, '28 checklist items');
  for (let i = 0; i < n; i++) {
    if (i === 3) await p.locator('.seg').nth(i).getByRole('button', { name: 'N/A' }).click();
    else await ok.nth(i).click();
  }
  await p.getByText('28 / 28').waitFor();
  await p.getByLabel(/^Result – Earth resistance/).fill('0.21');
  await p.getByLabel(/^Result – Compliance with earth fault loop/).fill('0.65');
  await p.getByLabel(/^Trip time/).fill('24');
  await p.getByLabel('MEN removed test A–N volts').fill('240');
  await p.getByLabel('MEN removed test A–E volts').fill('239');
  await p.getByLabel('MEN removed test N–E volts').fill('0');
  await p.getByLabel('Comments', { exact: true }).fill('Customer advised to replace old smoke alarms.');
  await p.getByLabel('Map notes').fill('Meter box on north wall, underground supply from street pit.');
  // The map is locked until tapped, so scrolling over it never draws
  await p.locator('.map-unlock').waitFor();
  await p.getByRole('button', { name: 'Tap to draw' }).click();
  await draw(p, p.locator('.map-canvas'), [[0.1, 0.8], [0.3, 0.3], [0.6, 0.35], [0.9, 0.2]]);
  await draw(p, p.locator('.map-canvas'), [[0.5, 0.9], [0.5, 0.1]]);
  await p.getByRole('button', { name: 'Done drawing' }).click();
  await p.locator('.map-unlock').waitFor();
  await p.locator('input[type=file][accept="image/*"][multiple]').setInputFiles('e2e/fixtures/switchboard.jpg');
  await p.getByLabel('Caption for photo 1').fill('New switchboard');
  await waitSaved(p);
  await shot(p, '02-electrician-checks');

  // Page 3: sign-off
  await p.getByRole('button', { name: 'Review', exact: true }).click();
  await p.getByText('Before you submit').waitFor();
  await p.getByRole('button', { name: /Denham to sign – signed – tap to sign/ }).click();
  await draw(p, p.locator('.sig-pad'), [[0.1, 0.6], [0.25, 0.3], [0.4, 0.7], [0.6, 0.35], [0.85, 0.6]]);
  await p.getByRole('button', { name: 'Use signature' }).click();
  await p.getByLabel('Name / Position').first().fill('Sam Sparks – Electrician');
  await p.getByRole('button', { name: /Client to sign – signed – tap to sign/ }).click();
  await draw(p, p.locator('.sig-pad'), [[0.15, 0.5], [0.35, 0.65], [0.55, 0.3], [0.8, 0.55]]);
  await p.getByRole('button', { name: 'Use signature' }).click();
  await p.getByLabel('Name / Position').nth(1).fill('Pat Client – Owner');
  await p.getByRole('checkbox').check();
  await waitSaved(p);
  await shot(p, '03-electrician-review');

  const [preview] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Preview PDF' }).click()]);
  const previewPath = await preview.path();
  assert.ok(previewPath, 'preview PDF downloaded');

  await p.getByRole('button', { name: 'Submit job' }).click();
  await p.getByRole('button', { name: 'Submit to office' }).click();
  await p.getByText('Submitted – thank you').waitFor({ timeout: 30000 });
  await shot(p, '04-electrician-submitted');

  const { data: job } = await service.from('jobs').select('status, submission_version').eq('id', jobId).single();
  assert.equal(job.status, 'submitted');
  const { data: files } = await service.from('job_attachments').select('kind').eq('job_id', jobId);
  assert.deepEqual(files.map(f => f.kind).sort(), ['map', 'pdf_submitted', 'photo']);
  const { data: sigs } = await service.from('job_signatures').select('party, storage_path').eq('job_id', jobId);
  assert.ok(sigs.every(s => s.storage_path), 'both signatures stored');

  // Electricians can't reach the admin area
  await p.goto(`${APP}/admin`);
  await p.getByText('New job sheet').first().waitFor();
  assert.ok(!p.url().includes('/admin'));
  await p.close();
});

test('administrator reviews, corrects, prices and returns the job', async () => {
  const a = await desk.newPage();
  watch(a, 'admin');
  await signIn(a, DEMO.admin);
  await a.getByRole('heading', { name: 'Job sheets' }).waitFor();
  await a.getByRole('link', { name: CLIENT }).click();
  await a.getByText('Awaiting review').first().waitFor({ timeout: 10000 }).catch(() => {});
  await a.locator('.badge-in_review').first().waitFor({ timeout: 10000 });
  await a.getByText('12 Knight Terrace, Denham WA 6537').first().waitFor();
  await shot(a, '05-admin-review');

  // Correction with audit trail
  await a.getByRole('tab', { name: /Correct/ }).click();
  await a.getByLabel('Meter #').fill('M-778900');
  await waitSaved(a);

  // Pricing
  await a.getByRole('tab', { name: /Pricing/ }).click();
  // Hourly rates come from Settings automatically
  assert.equal(await a.getByLabel('LABOUR - Tradesman rate').inputValue(), '110');
  await a.getByLabel('Invoice #').fill('INV-1001');
  await a.getByLabel('Cost each exc GST for RCBO 20A 30mA').fill('50');     // × 4 = 200
  await a.getByLabel('Cost each exc GST for 2.5mm TPS cable').fill('1.50'); // × 20m = 30
  // labour 7×110 + 2×60 = 890; materials 230; sundry 15 → 1,135 ex GST; GST 113.50; 1,248.50 inc
  await a.getByText('$1,248.50').first().waitFor();
  await a.getByRole('button', { name: 'Save pricing' }).click();
  await a.getByText('Pricing saved.').waitFor();
  await shot(a, '06-admin-pricing');

  await a.getByRole('tab', { name: /History/ }).click();
  await a.getByText('M-778900').first().waitFor();
  await shot(a, '07-admin-history');

  await a.getByRole('button', { name: 'Return to electrician' }).click();
  await a.getByLabel('Comments for the electrician').fill('Please add the RCD trip time units and the second labour row finish time.');
  await a.getByRole('button', { name: 'Return job' }).click();
  await a.getByText('Job returned to the electrician.').waitFor();
  await a.close();
});

test('electrician sees the return, corrects offline, reconnects and resubmits', async () => {
  const p = await phone.newPage();
  watch(p, 'electrician');
  await p.goto(APP);
  await p.getByText('Needs your attention').waitFor();
  await p.getByRole('link', { name: new RegExp(CLIENT) }).click();
  await p.getByText('Returned by the office for correction').waitFor();
  assert.equal(await p.getByLabel('Meter #').inputValue(), 'M-778900', 'admin correction visible');

  // Poor signal: edit while offline, then come back online
  await phone.setOffline(true);
  await p.getByLabel('Job description').fill('Replaced main switchboard.\nInstalled 4 RCBOs and tested all circuits. RCD trip times recorded.');
  await p.getByText('Offline – saved on this device').waitFor({ timeout: 15000 });
  await shot(p, '08-electrician-offline');
  await phone.setOffline(false);
  await p.evaluate(() => window.dispatchEvent(new Event('online')));
  await waitSaved(p);
  const { data } = await service.from('jobs').select('description').eq('id', jobId).single();
  assert.match(data.description, /RCD trip times recorded/);

  await p.getByRole('button', { name: /Review and submission/ }).click();
  await p.getByRole('button', { name: 'Submit job' }).click();
  await p.getByRole('button', { name: 'Submit to office' }).click();
  await p.getByText('Submitted – thank you').waitFor({ timeout: 30000 });
  const { data: subs } = await service.from('job_submissions').select('version').eq('job_id', jobId);
  assert.deepEqual(subs.map(s => s.version).sort(), [1, 2]);
  await p.close();
});

test('administrator approves, the priced PDF is stored, and the job is completed', async () => {
  const a = await desk.newPage();
  watch(a, 'admin');
  await a.goto(`${APP}/admin/jobs/${jobId}`);
  await a.locator('.badge-in_review').first().waitFor({ timeout: 15000 });
  await a.getByRole('button', { name: 'Approve', exact: true }).click();
  await a.getByRole('button', { name: 'Approve and complete' }).click();
  await a.getByText('Job approved and completed. The final PDF has been stored.').waitFor({ timeout: 30000 });
  await a.locator('.badge-completed').first().waitFor();
  await shot(a, '09-admin-completed');
  // Separate Open (view) and Save buttons for each PDF
  const docs = a.locator('.doc-list');
  await docs.getByRole('link', { name: 'Open' }).first().waitFor();
  assert.equal(await docs.getByRole('button', { name: 'Save' }).count() >= 2, true, 'Save button for each PDF');

  // A mistake found later: reopen, fix the pricing, complete again
  await a.getByRole('button', { name: 'Reopen to fix' }).click();
  await a.getByLabel(/What needs fixing/).fill('Invoice number typo');
  await a.getByRole('button', { name: 'Yes, reopen' }).click();
  await a.getByText(/Job reopened/).waitFor();
  await a.getByRole('tab', { name: /Pricing/ }).click();
  assert.equal(await a.getByLabel('Invoice #').isEditable(), true, 'pricing unlocked after reopening');
  await a.getByRole('tab', { name: /History/ }).click();
  await a.getByText('Invoice number typo').first().waitFor();
  await a.locator('.badge-in_review').first().waitFor(); // back in Awaiting review
  await a.getByRole('button', { name: 'Approve', exact: true }).click();
  await a.getByRole('button', { name: 'Approve and complete' }).click();
  await a.locator('.badge-completed').first().waitFor({ timeout: 30000 });
  for (let i = 0; i < 40; i++) { // wait for the second final PDF to be recorded
    const { count } = await service.from('job_attachments').select('id', { count: 'exact', head: true }).eq('job_id', jobId).eq('kind', 'pdf_approved');
    if (count >= 2) break;
    await a.waitForTimeout(500);
  }

  const { data: pdfs } = await service.from('job_attachments').select('kind, storage_path, version').eq('job_id', jobId).eq('kind', 'pdf_approved').order('version', { ascending: false });
  assert.equal(pdfs.length, 2, 'a new final PDF each time it is approved');
  const { data: blob, error } = await service.storage.from('job-files').download(pdfs[0].storage_path);
  assert.ifError(error);
  const buf = Buffer.from(await blob.arrayBuffer());
  const out = `${process.env.TMPDIR || '/tmp'}/e2e-approved-${Date.now()}.pdf`;
  writeFileSync(out, buf);
  if (SHOTS) writeFileSync(`${SHOTS}/approved.pdf`, buf);
  const text = execFileSync('pdftotext', ['-layout', out, '-']).toString();
  for (const expected of ['Compulsory Installation Check and Test Sheet', 'M-778900', '$1,248.50', '$1,135.00', '$113.50', '7:00 am', '11:30 am', '9:00 am', '$200.00', '$50.00', 'INV-1001', 'Sundries – Parking', 'Sam S.', 'Alex V.', 'RCBO 20A 30mA', 'Pat Client', '0.5Ω']) {
    assert.ok(text.includes(expected), `approved PDF contains "${expected}"`);
  }
  assert.ok(text.includes('Invoice INV-1001'), 'footer shows the invoice number');
  assert.ok(!/Job No\.|DE-\d{5}/.test(text), 'no internal job number on the PDF');
  const pages = execFileSync('pdfinfo', [out]).toString().match(/Pages:\s+(\d+)/)[1];
  assert.equal(Number(pages), 3, 'job sheet, check sheet and photo page');

  // Free up space once the approved PDF is saved locally
  const listFolder = async f => (await service.storage.from('job-files').list(`${jobId}/${f}`)).data.length;
  assert.ok(await listFolder('photos') > 0 && await listFolder('approved') > 0, 'files stored before freeing');
  await a.getByRole('button', { name: 'Free up space' }).click();
  const remove = a.getByRole('button', { name: 'Remove photos and PDFs' });
  assert.equal(await remove.isDisabled(), true, 'must confirm the PDF is saved first');
  const [dl] = await Promise.all([a.waitForEvent('download'), a.getByRole('button', { name: 'Download approved PDF' }).click()]);
  assert.match(dl.suggestedFilename(), /^INV-1001 .+ approved\.pdf$/, 'PDF named by invoice number');
  await a.getByLabel("I've saved the approved PDF to the office computer.").check();
  await remove.click();
  await a.getByText(/Space freed – \d+ files? removed from the cloud/).waitFor({ timeout: 20000 });
  await a.getByText(/Photos and PDFs were removed from the cloud on/).waitFor();
  await shot(a, '10-admin-freed');
  for (const f of ['photos', 'submitted', 'approved']) assert.equal(await listFolder(f), 0, `${f} removed from storage`);
  assert.ok(await listFolder('signatures') > 0 && await listFolder('map') > 0, 'signatures and map kept');
  await a.getByRole('tab', { name: /Job sheet/ }).click();
  await a.getByText('12 Knight Terrace, Denham WA 6537').first().waitFor();

  // Storage meter in Settings
  await a.goto(`${APP}/admin/settings`);
  await a.getByText(/of 1 GB used/).waitFor();
  await shot(a, '11-admin-settings-storage');

  // Dashboard filters
  await a.goto(`${APP}/admin?status=completed`);
  await a.getByPlaceholder(/Search invoice number/).fill('Knight Terrace');
  await a.getByRole('link', { name: CLIENT }).waitFor();
  // Search by the invoice number; the list shows invoice numbers, never internal job numbers
  await a.getByPlaceholder(/Search invoice number/).fill('INV-1001');
  await a.getByRole('link', { name: 'INV-1001' }).waitFor();
  assert.equal(await a.getByText(/DE-\d{5}/).count(), 0, 'no internal job numbers on the dashboard');
  await a.close();
});

test('no unexpected browser errors', () => {
  assert.deepEqual(errors, []);
});
