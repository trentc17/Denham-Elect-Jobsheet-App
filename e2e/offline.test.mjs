// Poor-signal and interrupted-session tests against a production build
// (service worker enabled):
//   npm run build && npx vite preview --host 127.0.0.1 --port 4173
//   E2E_PREVIEW_URL=http://127.0.0.1:4173 npm run test:e2e
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
import { seed, DEMO } from '../scripts/seed-local.mjs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const APP = process.env.E2E_PREVIEW_URL || 'http://127.0.0.1:4173';
const service = createClient('http://127.0.0.1:54321',
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU',
  { auth: { persistSession: false } });

let browser, ctx, jobId;
const ADDRESS = `7 Offline Way ${Date.now()}`;

before(async () => {
  await seed();
  browser = await chromium.launch();
  ctx = await browser.newContext({ ...devices['iPhone 14'] });
});
after(async () => {
  await browser?.close();
  if (jobId) await service.from('jobs').delete().eq('id', jobId);
});

test('edits made offline survive closing the app and sync on return', async () => {
  let p = await ctx.newPage();
  await p.goto(APP);
  await p.getByLabel('Email').fill(DEMO.sparky2.email);
  await p.getByLabel('Password').fill(DEMO.sparky2.password);
  await p.getByRole('button', { name: 'Sign in' }).click();
  await p.getByRole('link', { name: /New job sheet/ }).first().click();
  await p.getByLabel('Meter #').waitFor();
  jobId = p.url().split('/jobs/')[1];
  await p.getByLabel(/Job address/).fill(ADDRESS);
  await p.getByText('All changes saved').waitFor({ timeout: 20000 });
  await p.evaluate(() => navigator.serviceWorker?.ready);

  await ctx.setOffline(true);
  await p.getByLabel('Job description').fill('Written with no signal');
  await p.getByText('Offline – saved on this device').waitFor({ timeout: 15000 });
  await p.waitForTimeout(500); // allow the device copy to be written
  await p.close(); // app closed before it could sync

  // App opens from the device with no signal at all
  p = await ctx.newPage();
  await p.goto(APP);
  await p.getByText(/offline/i).first().waitFor();
  await p.getByRole('link', { name: new RegExp(ADDRESS) }).click();
  assert.equal(await p.getByLabel('Job description').inputValue(), 'Written with no signal');

  // Signal returns – the change is synced automatically
  await ctx.setOffline(false);
  await p.evaluate(() => window.dispatchEvent(new Event('online')));
  await p.getByText('All changes saved').waitFor({ timeout: 30000 });
  const { data } = await service.from('jobs').select('description, address').eq('id', jobId).single();
  assert.equal(data.description, 'Written with no signal');
  assert.equal(data.address, ADDRESS);
  await p.close();
});
