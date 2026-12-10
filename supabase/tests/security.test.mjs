// Security and workflow tests against a running Supabase instance.
//
//   npx supabase start
//   npm run test:db
//
// Uses the local development keys by default. Never point this at
// production: it creates and deletes test users.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const URL = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
const ANON = process.env.SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';

if (!/127\.0\.0\.1|localhost/.test(URL) && !process.env.ALLOW_REMOTE_TESTS) {
  throw new Error('Refusing to run destructive tests against a non-local Supabase URL.');
}

const service = createClient(URL, SERVICE, { auth: { persistSession: false } });
const run = randomUUID().slice(0, 8);
const users = {};
const PASSWORD = 'Test-password-123!';

async function makeUser(key, role) {
  const email = `${key}-${run}@test.local`;
  const { data, error } = await service.auth.admin.createUser({
    email, password: PASSWORD, email_confirm: true,
    user_metadata: { full_name: `Test ${key}` },
  });
  if (error) throw error;
  if (role === 'admin') {
    const { error: e2 } = await service.from('profiles').update({ role: 'admin' }).eq('id', data.user.id);
    if (e2) throw e2;
  }
  const client = createClient(URL, ANON, { auth: { persistSession: false } });
  const { error: e3 } = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (e3) throw e3;
  users[key] = { id: data.user.id, email, client };
}

function sampleJob(id, overrides = {}) {
  return {
    id,
    details: {
      meterNumber: 'M-123', tradesperson: 'Alex', clientOrder: 'Smith / PO-77',
      safetyCertificate: 'ESC-9', address: '1 Test St, Denham WA', jobDate: '2026-12-01',
      description: 'Replace switchboard', email: 'client@example.com',
    },
    hours: { tradesman: '4.5', seniorApprentice: '', apprentice: '2' },
    labour: [
      { id: randomUUID(), date: '2026-12-01', name: 'Alex', start: '07:00', finish: '11:30', travel: '0.5', totalHours: '5' },
      { id: randomUUID(), date: '2026-12-01', name: 'Sam', start: '07:00', finish: '09:00', travel: '', totalHours: '2' },
    ],
    materials: [
      { id: randomUUID(), quantity: '1', description: 'RCBO 20A', supplier: 'Rexel' },
      { id: randomUUID(), quantity: '10m', description: '2.5mm TPS', supplier: 'MMEM' },
    ],
    checks: {
      results: { 'int-1': 'OK', 'int-2': 'N/A', 'test-11': 'OK' },
      readings: { earthResistance: '0.2', earthFaultLoop: '0.8', rcdTripTime: '22ms', menAN: '240', menAE: '240', menNE: '0' },
      comments: 'All good',
    },
    map: { notes: 'Meter box on north wall', image: null },
    photos: [],
    signatures: {
      denham: { namePosition: 'Alex - Electrician', date: '2026-12-01', image: null },
      client: { namePosition: 'J Smith - Owner', date: '2026-12-01', image: null },
    },
    declaration: false,
    ...overrides,
  };
}

const jobA = randomUUID();

before(async () => {
  await makeUser('elecA', 'electrician');
  await makeUser('elecB', 'electrician');
  await makeUser('admin', 'admin');
});

after(async () => {
  await service.from('jobs').delete().in('created_by', Object.values(users).map(u => u.id));
  for (const u of Object.values(users)) {
    await service.from('profiles').update({ role: 'electrician' }).eq('id', u.id).then(() => {}, () => {});
    await service.auth.admin.deleteUser(u.id).catch(() => {});
  }
});

test('anonymous visitors can read nothing', async () => {
  const anon = createClient(URL, ANON, { auth: { persistSession: false } });
  for (const table of ['jobs', 'profiles', 'job_pricing', 'pricing_settings', 'audit_log', 'app_settings']) {
    const { data, error } = await anon.from(table).select('*').limit(1);
    assert.ok(error || data.length === 0, `anon read ${table}`);
  }
  const { error } = await anon.rpc('save_job', { p_job: sampleJob(randomUUID()) });
  assert.ok(error, 'anon cannot save jobs');
});

test('electrician creates and reads their own job; job number assigned', async () => {
  const { data, error } = await users.elecA.client.rpc('save_job', { p_job: sampleJob(jobA) });
  assert.ifError(error);
  assert.match(data.jobNumber, /^DE-\d{5}$/);
  assert.equal(data.status, 'draft');

  const { data: job, error: e2 } = await users.elecA.client.rpc('get_job', { p_job_id: jobA });
  assert.ifError(e2);
  assert.equal(job.details.address, '1 Test St, Denham WA');
  assert.equal(job.labour.length, 2);
  assert.equal(job.materials.length, 2);
  assert.equal(job.checks.results['int-2'], 'N/A');
  assert.equal(job.hours.tradesman, '4.5');
  assert.equal(job.signatures.client.namePosition, 'J Smith - Owner');
});

test('saving is idempotent and removes deleted rows', async () => {
  const base = (await users.elecA.client.rpc('get_job', { p_job_id: jobA })).data;
  const next = { ...base, labour: base.labour.slice(0, 1), checks: { ...base.checks, results: { 'int-1': 'OK' } } };
  const r1 = await users.elecA.client.rpc('save_job', { p_job: next });
  const r2 = await users.elecA.client.rpc('save_job', { p_job: next });
  assert.ifError(r1.error); assert.ifError(r2.error);
  const { data: job } = await users.elecA.client.rpc('get_job', { p_job_id: jobA });
  assert.equal(job.labour.length, 1);
  assert.deepEqual(job.checks.results, { 'int-1': 'OK' });
  const { count } = await service.from('jobs').select('*', { count: 'exact', head: true }).eq('id', jobA);
  assert.equal(count, 1, 'no duplicate job rows');
});

test("electricians cannot see or change each other's jobs", async () => {
  const B = users.elecB.client;
  const { data: got } = await B.rpc('get_job', { p_job_id: jobA });
  assert.equal(got, null);
  const { data: list } = await B.from('jobs').select('id').eq('id', jobA);
  assert.equal(list.length, 0);
  const { error } = await B.rpc('save_job', { p_job: sampleJob(jobA, { details: { address: 'hacked' } }) });
  assert.ok(error, 'B cannot overwrite A job');
  const { data: labour } = await B.from('job_labour').select('*').eq('job_id', jobA);
  assert.equal(labour.length, 0);
  const { data: check } = await users.elecA.client.rpc('get_job', { p_job_id: jobA });
  assert.equal(check.details.address, '1 Test St, Denham WA');
});

test('electricians cannot read or write any pricing, even with direct API requests', async () => {
  const A = users.elecA.client;
  for (const table of ['job_pricing', 'job_material_prices', 'pricing_settings', 'audit_log']) {
    const { data, error } = await A.from(table).select('*');
    assert.ok(error || data.length === 0, `electrician read ${table}`);
  }
  const ins = await A.from('job_pricing').insert({ job_id: jobA, tradesman_rate: 1 });
  assert.ok(ins.error, 'insert job_pricing denied');
  const upd = await A.from('pricing_settings').update({ tradesman_rate: 1 }).eq('id', true).select();
  assert.ok(upd.error || upd.data.length === 0, 'update pricing_settings denied');
  const job = (await A.rpc('get_job', { p_job_id: jobA })).data;
  assert.equal(JSON.stringify(job).includes('rate'), false, 'get_job exposes no rates');
});

test('electricians cannot change workflow columns or their own role', async () => {
  const A = users.elecA.client;
  const s = await A.from('jobs').update({ status: 'approved' }).eq('id', jobA);
  assert.ok(s.error, 'status cannot be set directly');
  const n = await A.from('jobs').update({ job_number: 'X' }).eq('id', jobA);
  assert.ok(n.error, 'job number cannot be set directly');
  const o = await A.from('jobs').update({ created_by: users.elecB.id }).eq('id', jobA);
  assert.ok(o.error, 'owner cannot be changed');
  const r = await A.from('profiles').update({ role: 'admin' }).eq('id', users.elecA.id);
  assert.ok(r.error, 'cannot self-promote');
  const ap = await A.rpc('approve_job', { p_job_id: jobA });
  assert.ok(ap.error, 'cannot approve');
  const name = await A.from('profiles').update({ full_name: 'Alex Electrician' }).eq('id', users.elecA.id);
  assert.ifError(name.error);
});

test('storage: files are private to the job', async () => {
  const A = users.elecA.client, B = users.elecB.client;
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const path = `${jobA}/photos/${randomUUID()}.png`;
  const up = await A.storage.from('job-files').upload(path, png, { contentType: 'image/png' });
  assert.ifError(up.error);
  const dlA = await A.storage.from('job-files').download(path);
  assert.ifError(dlA.error);
  const dlB = await B.storage.from('job-files').download(path);
  assert.ok(dlB.error, 'other electrician cannot download');
  const upB = await B.storage.from('job-files').upload(`${jobA}/photos/evil.png`, png, { contentType: 'image/png' });
  assert.ok(upB.error, 'other electrician cannot upload into job');
  const appr = await A.storage.from('job-files').upload(`${jobA}/approved/fake.pdf`, png, { contentType: 'application/pdf' });
  assert.ok(appr.error, 'electrician cannot write approved PDFs');

  const job = (await A.rpc('get_job', { p_job_id: jobA })).data;
  const saved = await A.rpc('save_job', { p_job: { ...job, photos: [{ id: randomUUID(), path, caption: 'Board' }] } });
  assert.ifError(saved.error);
  const again = (await A.rpc('get_job', { p_job_id: jobA })).data;
  assert.equal(again.photos.length, 1);
});

test('submission: declaration required, idempotent, then locked', async () => {
  const A = users.elecA.client;
  const noDecl = await A.rpc('submit_job', { p_job_id: jobA });
  assert.ok(noDecl.error, 'declaration required');

  const job = (await A.rpc('get_job', { p_job_id: jobA })).data;
  assert.ifError((await A.rpc('save_job', { p_job: { ...job, declaration: true } })).error);

  const [s1, s2] = await Promise.all([
    A.rpc('submit_job', { p_job_id: jobA, p_pdf_path: `${jobA}/submitted/v1.pdf` }),
    A.rpc('submit_job', { p_job_id: jobA, p_pdf_path: `${jobA}/submitted/v1.pdf` }),
  ]);
  assert.ifError(s1.error); assert.ifError(s2.error);
  assert.equal([s1.data, s2.data].filter(d => d.alreadySubmitted).length, 1, 'exactly one real submission');

  const { data: subs } = await A.from('job_submissions').select('version').eq('job_id', jobA);
  assert.equal(subs.length, 1);

  // Electricians can still fix their own job after submitting (until it's approved);
  // the office sees it flagged as edited after submission.
  const fixAfter = await A.rpc('save_job', { p_job: { ...job, declaration: true, details: { ...job.details, address: '1 Test St, Denham WA (fixed)' } } });
  assert.ifError(fixAfter.error);
  const { data: flagged } = await A.from('jobs').select('status, address, edited_after_submit_at').eq('id', jobA).single();
  assert.equal(flagged.status, 'submitted', 'still submitted');
  assert.equal(flagged.address, '1 Test St, Denham WA (fixed)');
  assert.ok(flagged.edited_after_submit_at, 'flagged as edited after submission');
  const otherTry = await users.elecB.client.rpc('save_job', { p_job: { ...job, details: { ...job.details, address: 'hijack' } } });
  assert.ok(otherTry.error, 'other electricians still cannot edit it');
  const del = await A.from('jobs').delete().eq('id', jobA).select();
  assert.equal(del.data?.length ?? 0, 0, 'cannot delete submitted job');
  const subUpd = await A.from('job_submissions').update({ snapshot: {} }).eq('job_id', jobA).select();
  assert.ok(subUpd.error || subUpd.data.length === 0, 'snapshot immutable');
});

test('admin reviews, corrects with audit trail, prices, returns, re-approves', async () => {
  const Ad = users.admin.client, A = users.elecA.client;

  const { data: list } = await Ad.from('jobs').select('id, status').eq('id', jobA);
  assert.equal(list[0].status, 'submitted');

  assert.equal((await Ad.rpc('start_review', { p_job_id: jobA })).data.status, 'in_review');

  const job = (await Ad.rpc('get_job', { p_job_id: jobA })).data;
  const corr = await Ad.rpc('save_job', { p_job: { ...job, details: { ...job.details, meterNumber: 'M-124' } } });
  assert.ifError(corr.error);

  const { data: audit } = await Ad.from('audit_log').select('*').eq('job_id', jobA).eq('table_name', 'jobs');
  const change = audit.find(a => a.old_data?.meter_number === 'M-123' && a.new_data?.meter_number === 'M-124');
  assert.ok(change, 'correction recorded in audit log');
  assert.equal(change.changed_by, users.admin.id);

  const price = await Ad.from('job_pricing').upsert({
    job_id: jobA, tradesman_rate: 110, apprentice_rate: 55, disposal_fee: 20, gst_rate: 0.1,
    total_ex_gst: 625, gst: 62.5, total_inc_gst: 687.5,
  });
  assert.ifError(price.error);
  const mat = job.materials[0];
  assert.ifError((await Ad.from('job_material_prices').upsert({ material_id: mat.id, job_id: jobA, cost: 55, cost_ex_gst: 50 })).error);

  const { data: snap } = await Ad.from('job_submissions').select('snapshot').eq('job_id', jobA).eq('version', 1).single();
  assert.equal(snap.snapshot.details.meterNumber, 'M-123', 'original submission retained');

  const noComment = await Ad.rpc('return_job', { p_job_id: jobA, p_comments: '  ' });
  assert.ok(noComment.error, 'return needs comments');
  assert.ifError((await Ad.rpc('return_job', { p_job_id: jobA, p_comments: 'Add RCD trip time' })).error);

  const back = (await A.rpc('get_job', { p_job_id: jobA })).data;
  assert.equal(back.status, 'returned');
  assert.equal(back.returnComments, 'Add RCD trip time');
  const fix = await A.rpc('save_job', { p_job: { ...back, checks: { ...back.checks, readings: { ...back.checks.readings, rcdTripTime: '25ms' } } } });
  assert.ifError(fix.error);
  const s2 = await A.rpc('submit_job', { p_job_id: jobA });
  assert.equal(s2.data.version, 2);

  const ap = await Ad.rpc('approve_job', { p_job_id: jobA, p_comments: 'Looks good', p_pdf_path: `${jobA}/approved/v1.pdf` });
  assert.ifError(ap.error);
  assert.ifError((await Ad.rpc('complete_job', { p_job_id: jobA })).error);

  const final = (await A.rpc('get_job', { p_job_id: jobA })).data;
  assert.equal(final.status, 'completed');
  assert.deepEqual(final.pdfs.map(p => p.kind).sort(), ['pdf_approved', 'pdf_submitted']);

  const { data: reviews } = await A.from('job_reviews').select('action').eq('job_id', jobA).order('created_at');
  assert.deepEqual(reviews.map(r => r.action),
    ['submitted', 'review_started', 'returned', 'submitted', 'approved']); // approving completes the job
  const { data: auditForA } = await A.from('audit_log').select('*').eq('job_id', jobA);
  assert.equal(auditForA.length, 0, 'electrician cannot read audit log');
});

test('deactivated accounts lose access immediately', async () => {
  const Ad = users.admin.client;
  const jobB = randomUUID();
  assert.ifError((await users.elecB.client.rpc('save_job', { p_job: sampleJob(jobB) })).error);
  assert.ifError((await Ad.from('profiles').update({ active: false }).eq('id', users.elecB.id)).error);
  const { data } = await users.elecB.client.from('jobs').select('id');
  assert.equal(data.length, 0);
  const { error } = await users.elecB.client.rpc('save_job', { p_job: sampleJob(randomUUID()) });
  assert.ok(error, 'inactive user cannot create jobs');
  assert.ifError((await Ad.from('profiles').update({ active: true }).eq('id', users.elecB.id)).error);
});

test('the last active administrator cannot be removed', async () => {
  const Ad = users.admin.client;
  const { data: admins } = await service.from('profiles').select('id').eq('role', 'admin').eq('active', true);
  if (admins.length === 1) {
    const r = await Ad.from('profiles').update({ role: 'electrician' }).eq('id', users.admin.id);
    assert.ok(r.error);
  }
});

test('free plan support: keep-alive, storage usage and freeing space', async () => {
  const anon = createClient(URL, ANON, { auth: { persistSession: false } });
  const ka = await anon.rpc('keep_alive');
  assert.ifError(ka.error);
  assert.equal(ka.data, true, 'keep-alive works with the public key');

  const A = users.elecA.client, Ad = users.admin.client;
  assert.ok((await A.rpc('storage_usage')).error, 'electrician cannot see storage usage');
  assert.ok((await A.rpc('free_job_storage', { p_job_id: jobA })).error, 'electrician cannot free storage');
  assert.ok((await anon.rpc('storage_usage')).error, 'anonymous cannot see storage usage');

  const usage = (await Ad.rpc('storage_usage')).data;
  assert.ok(usage.totalBytes > 0 && usage.fileCount > 0);
  const before = (await Ad.rpc('job_files_summary', { p_job_id: jobA })).data;
  assert.equal(before.photos, 1);
  assert.equal(before.pdfs, 2);

  // jobA is completed (previous test); a draft can't be freed
  const draft = randomUUID();
  assert.ifError((await A.rpc('save_job', { p_job: sampleJob(draft) })).error);
  assert.ok((await Ad.rpc('free_job_storage', { p_job_id: draft })).error, 'drafts cannot be freed');

  const res = await Ad.rpc('free_job_storage', { p_job_id: jobA });
  assert.ifError(res.error);
  assert.equal(res.data.removed, 3);
  const after = (await Ad.rpc('get_job', { p_job_id: jobA })).data;
  assert.equal(after.photos.length, 0);
  assert.equal(after.pdfs.length, 0);
  assert.equal(after.details.address, '1 Test St, Denham WA (fixed)', 'job details kept');
  assert.equal(after.signatures.client.namePosition, 'J Smith - Owner', 'signatures kept');
  const { data: reviews } = await Ad.from('job_reviews').select('action').eq('job_id', jobA);
  assert.ok(reviews.some(r => r.action === 'files_removed'), 'recorded in history');
  const { data: row } = await Ad.from('jobs').select('files_removed_at').eq('id', jobA).single();
  assert.ok(row.files_removed_at);
});

test('job roles, team list, labour links, sundries and invoice number', async () => {
  const A = users.elecA.client, B = users.elecB.client, Ad = users.admin.client;

  // Only administrators set job roles.
  const own = await A.from('profiles').update({ trade_role: 'tradesman' }).eq('id', users.elecA.id);
  assert.ok(own.error, 'electrician cannot set their own job role');
  const bad = await Ad.from('profiles').update({ trade_role: 'boss' }).eq('id', users.elecA.id);
  assert.ok(bad.error, 'only known job roles are allowed');
  assert.ifError((await Ad.from('profiles').update({ trade_role: 'tradesman' }).eq('id', users.elecA.id)).error);
  assert.ifError((await Ad.from('profiles').update({ trade_role: 'apprentice' }).eq('id', users.elecB.id)).error);

  // Electricians see the team's names and roles (nothing else) through team_members().
  const { data: team, error: te } = await A.rpc('team_members');
  assert.ifError(te);
  const b = team.find(t => t.id === users.elecB.id);
  assert.equal(b.trade_role, 'apprentice');
  assert.deepEqual(Object.keys(b).sort(), ['full_name', 'id', 'trade_role']);
  const anon = createClient(URL, ANON, { auth: { persistSession: false } });
  const { data: anonTeam } = await anon.rpc('team_members');
  assert.ok(!anonTeam?.length, 'anonymous visitors get no team list');

  // A job with a co-worker linked on a labour row, and sundries.
  const id = randomUUID();
  const labourB = { id: randomUUID(), date: '2026-12-03', name: 'Test elecB', workerId: users.elecB.id, start: '07:00', finish: '12:00', travel: '(inc)', totalHours: '5' };
  const job = sampleJob(id, {
    labour: [{ id: randomUUID(), date: '2026-12-03', name: 'Test elecA', workerId: users.elecA.id, start: '07:00', finish: '12:00', travel: '0.5', totalHours: '5.5' }, labourB],
    sundries: [{ id: randomUUID(), description: 'Parking', amount: '12.50' }, { id: randomUUID(), description: 'Call-out', amount: '60' }],
  });
  assert.ifError((await A.rpc('save_job', { p_job: job })).error);
  const { data: saved } = await A.rpc('get_job', { p_job_id: id });
  assert.equal(saved.labour[1].workerId, users.elecB.id, 'co-worker link saved');
  assert.equal(saved.labour[1].travel, '(inc)', 'travel kept as typed');
  assert.deepEqual(saved.sundries.map(s => [s.description, s.amount]), [['Parking', '12.5'], ['Call-out', '60']]);

  // Other electricians can't see or add sundries on the job.
  const { data: peek } = await B.from('job_sundries').select('*').eq('job_id', id);
  assert.equal(peek.length, 0);
  const sneak = await B.from('job_sundries').insert({ job_id: id, description: 'x', amount: 1 });
  assert.ok(sneak.error);

  // Removing a sundry on save deletes it.
  assert.ifError((await A.rpc('save_job', { p_job: { ...job, sundries: job.sundries.slice(0, 1) } })).error);
  const { data: again } = await A.rpc('get_job', { p_job_id: id });
  assert.equal(again.sundries.length, 1);

  // Invoice number and per-item material costs are administrator-only.
  const pr = await Ad.from('job_pricing').upsert({ job_id: id, invoice_number: 'INV-55', sundries_total: 12.5, gst_rate: 0.1 });
  assert.ifError(pr.error);
  const mp = await Ad.from('job_material_prices').upsert({ material_id: job.materials[0].id, job_id: id, unit_cost_ex_gst: 19.95 });
  assert.ifError(mp.error);
  const { data: hidden } = await A.from('job_pricing').select('invoice_number').eq('job_id', id);
  assert.equal(hidden.length, 0, 'electrician cannot read the invoice number');
});

test('team drafts: everyone sees them, anyone can take one over, then it moves', async () => {
  const A = users.elecA.client, B = users.elecB.client;
  const id = randomUUID();
  assert.ifError((await A.rpc('save_job', { p_job: sampleJob(id) })).error);

  // B can't read A's draft directly, but sees it in the team list
  const { data: direct } = await B.from('jobs').select('id').eq('id', id);
  assert.equal(direct.length, 0);
  const { data: list, error } = await B.rpc('team_drafts');
  assert.ifError(error);
  const row = list.find(d => d.id === id);
  assert.ok(row, 'draft listed for the team');
  assert.equal(row.created_by, users.elecA.id);
  assert.deepEqual(Object.keys(row).sort(), ['address', 'client_order', 'created_by', 'creator_name', 'id', 'job_date', 'job_number', 'updated_at']);
  const anon = createClient(URL, ANON, { auth: { persistSession: false } });
  const { data: anonList } = await anon.rpc('team_drafts');
  assert.ok(!anonList?.length, 'anonymous visitors see nothing');

  // B takes it over: B can now edit and submit; A can't edit any more
  const { data: took, error: te } = await B.rpc('take_over_draft', { p_job_id: id });
  assert.ifError(te);
  assert.equal(took.alreadyYours, false);
  const { data: mine } = await B.rpc('get_job', { p_job_id: id });
  assert.equal(mine.createdBy, users.elecB.id);
  const aSave = await A.rpc('save_job', { p_job: sampleJob(id, { declaration: true }) });
  assert.ok(aSave.error, 'previous owner can no longer save');
  assert.ifError((await B.rpc('save_job', { p_job: sampleJob(id, { declaration: true }) })).error);
  const { data: reviews } = await B.from('job_reviews').select('action, comments').eq('job_id', id);
  assert.ok(reviews.some(r => r.action === 'taken_over' && /^Taken over from \S/.test(r.comments)), 'recorded in history: ' + JSON.stringify(reviews));
  assert.ifError((await B.rpc('submit_job', { p_job_id: id })).error);

  // Submitted jobs can't be taken over
  const again = await A.rpc('take_over_draft', { p_job_id: id });
  assert.ok(again.error);
  const { data: list2 } = await A.rpc('team_drafts');
  assert.ok(!list2.find(d => d.id === id), 'no longer a draft');
});

test('reopening a completed job: administrators only, completed jobs only', async () => {
  const A = users.elecA.client, Ad = users.admin.client;
  const id = randomUUID();
  assert.ifError((await A.rpc('save_job', { p_job: sampleJob(id, { declaration: true }) })).error);
  assert.ifError((await A.rpc('submit_job', { p_job_id: id })).error);
  const early = await Ad.rpc('reopen_job', { p_job_id: id });
  assert.ok(early.error, 'only completed jobs can be reopened');
  const appr = await Ad.rpc('approve_job', { p_job_id: id });
  assert.ifError(appr.error);
  assert.equal(appr.data.status, 'completed', 'approving completes the job');
  assert.ifError((await Ad.rpc('complete_job', { p_job_id: id })).error); // harmless if already completed
  const byElec = await A.rpc('reopen_job', { p_job_id: id, p_comments: 'x' });
  assert.ok(byElec.error, 'electricians cannot reopen');
  const { data, error } = await Ad.rpc('reopen_job', { p_job_id: id, p_comments: 'Wrong rate' });
  assert.ifError(error);
  assert.equal(data.status, 'in_review');
  const { data: row } = await Ad.from('jobs').select('status, completed_at').eq('id', id).single();
  assert.deepEqual(row, { status: 'in_review', completed_at: null });
  // Approving again completes it in one step
  const again = await Ad.rpc('approve_job', { p_job_id: id });
  assert.ifError(again.error);
  assert.equal(again.data.status, 'completed');
  const { data: reviews } = await Ad.from('job_reviews').select('action, comments').eq('job_id', id);
  assert.ok(reviews.some(r => r.action === 'reopened' && r.comments === 'Wrong rate'));
});

test('suggestions and dashboard summary', async () => {
  const A = users.elecA.client, B = users.elecB.client, Ad = users.admin.client;
  const id = randomUUID();
  const mat = { id: randomUUID(), quantity: '2', description: `Zeta RCBO ${id.slice(0, 6)}`, supplier: 'Rexel' };
  assert.ifError((await A.rpc('save_job', { p_job: sampleJob(id, {
    details: { ...sampleJob(id).details, clientOrder: `Acme Mining ${id.slice(0, 6)}`, address: '7 Pit Rd', email: 'ops@acme.test' },
    materials: [mat], declaration: true,
  }) })).error);

  // Another electrician gets the customer and material as suggestions (not the job itself)
  const { data: cust, error: ce } = await B.rpc('customer_suggestions');
  assert.ifError(ce);
  const c = cust.find(x => x.address === '7 Pit Rd');
  assert.deepEqual([c.meter_number, c.email], ['M-123', 'ops@acme.test']);
  assert.ok(!('client_order' in c), 'order numbers are not remembered');
  const { data: mats } = await B.rpc('material_suggestions');
  assert.equal(mats.find(m => m.description === mat.description)?.supplier, 'Rexel');
  const anon = createClient(URL, ANON, { auth: { persistSession: false } });
  assert.ok(!(await anon.rpc('customer_suggestions')).data?.length, 'anonymous: nothing');

  // Remembered prices: administrators only
  assert.ifError((await A.rpc('submit_job', { p_job_id: id })).error);
  assert.ifError((await Ad.from('job_material_prices').upsert({ material_id: mat.id, job_id: id, unit_cost_ex_gst: 42.5 })).error);
  const { data: last, error: le } = await Ad.rpc('last_material_prices');
  assert.ifError(le);
  assert.equal(Number(last.find(l => l.description === mat.description).unit_cost_ex_gst), 42.5);
  assert.ok((await A.rpc('last_material_prices')).error, 'electricians cannot read prices');

  // Dashboard summary counts a job completed this week
  const before = (await Ad.rpc('dashboard_summary')).data;
  assert.ifError((await Ad.from('job_pricing').upsert({ job_id: id, total_inc_gst: 100, gst_rate: 0.1 })).error);
  assert.ifError((await Ad.rpc('approve_job', { p_job_id: id })).error);
  const after = (await Ad.rpc('dashboard_summary')).data;
  assert.equal(after.week.completed, before.week.completed + 1);
  assert.equal(Number(after.week.totalIncGst), Number(before.week.totalIncGst) + 100);
  assert.ok((await A.rpc('dashboard_summary')).error, 'electricians cannot see the summary');
});

test('maintenance schedule: whole team can view, edit and tick off; next date is scheduled', async () => {
  const A = users.elecA.client, B = users.elecB.client, Ad = users.admin.client;
  const { data: item, error } = await A.from('maintenance_items')
    .insert({ category: 'emergency_lights', name: `Test site ${randomUUID().slice(0, 6)}`, interval_months: 6 }).select().single();
  assert.ifError(error);
  const { data: d1 } = await A.from('maintenance_dates').insert({ item_id: item.id, due_date: '2027-03-21' }).select().single();

  // Another electrician and the admin can see and edit it
  const { data: seen } = await B.from('maintenance_items').select('id, dates:maintenance_dates(id)').eq('id', item.id).single();
  assert.equal(seen.dates.length, 1);
  assert.ifError((await Ad.from('maintenance_items').update({ name: 'Renamed site' }).eq('id', item.id)).error);

  // Ticking off adds the next date (6 months later)
  const { data: done, error: te } = await B.rpc('complete_maintenance', { p_date_id: d1.id, p_done_on: '2027-03-20' });
  assert.ifError(te);
  assert.equal(done.nextDue, '2027-09-21');
  const { data: dates } = await A.from('maintenance_dates').select('due_date, done_on').eq('item_id', item.id).order('due_date');
  assert.deepEqual(dates, [{ due_date: '2027-03-21', done_on: '2027-03-20' }, { due_date: '2027-09-21', done_on: null }]);
  // Ticking again doesn't add a second future date
  await B.rpc('complete_maintenance', { p_date_id: d1.id, p_done_on: '2027-03-20' });
  const { count } = await A.from('maintenance_dates').select('id', { count: 'exact', head: true }).eq('item_id', item.id);
  assert.equal(count, 2);

  // Outsiders see nothing and can't add anything
  const anon = createClient(URL, ANON, { auth: { persistSession: false } });
  const { data: anonRows } = await anon.from('maintenance_items').select('id');
  assert.equal(anonRows?.length || 0, 0);
  assert.ok((await anon.from('maintenance_items').insert({ category: 'rcd', name: 'x' })).error);

  assert.ifError((await A.from('maintenance_items').delete().eq('id', item.id)).error);
  const { count: left } = await Ad.from('maintenance_dates').select('id', { count: 'exact', head: true }).eq('item_id', item.id);
  assert.equal(left, 0, 'dates removed with the site');
});

test('administrator without price access: full admin controls, no prices', async () => {
  await makeUser('admin2', 'admin');
  assert.ifError((await service.from('profiles').update({ can_see_pricing: false }).eq('id', users.admin2.id)).error);
  const N = users.admin2.client, Ad = users.admin.client, A = users.elecA.client;

  // A submitted job with pricing and a priced final PDF on file
  const id = randomUUID();
  assert.ifError((await A.rpc('save_job', { p_job: sampleJob(id, { declaration: true }) })).error);
  assert.ifError((await A.rpc('submit_job', { p_job_id: id })).error);
  assert.ifError((await Ad.from('job_pricing').upsert({ job_id: id, invoice_number: 'INV-9', total_inc_gst: 500, gst_rate: 0.1 })).error);
  await service.storage.from('job-files').upload(`${id}/approved/a.pdf`, Buffer.from('%PDF'), { contentType: 'application/pdf', upsert: true });
  await service.storage.from('job-files').upload(`${id}/photos/p.jpg`, Buffer.from('jpg'), { contentType: 'image/jpeg', upsert: true });

  // Admin controls still work: sees and reviews the job, corrects it, sees the change log
  const { data: seen } = await N.from('jobs').select('id').eq('id', id);
  assert.equal(seen.length, 1);
  assert.ifError((await N.rpc('start_review', { p_job_id: id })).error);
  const job = (await N.rpc('get_job', { p_job_id: id })).data;
  assert.ifError((await N.rpc('save_job', { p_job: { ...job, details: { ...job.details, meterNumber: 'M-NEW' } } })).error);
  const { data: log } = await N.from('audit_log').select('table_name').eq('job_id', id);
  assert.ok(log.some(l => l.table_name === 'jobs'), 'sees job corrections');
  assert.ok(!log.some(l => l.table_name === 'job_pricing'), 'but not pricing changes');
  assert.ok((await N.storage.from('job-files').download(`${id}/photos/p.jpg`)).data, 'can open photos');

  // …but no prices anywhere
  assert.equal((await N.from('job_pricing').select('*').eq('job_id', id)).data.length, 0);
  assert.equal((await N.from('pricing_settings').select('*')).data.length, 0);
  assert.ok((await N.from('job_pricing').upsert({ job_id: id, total_inc_gst: 1 })).error, 'cannot write pricing');
  assert.ok((await N.rpc('last_material_prices')).error);
  assert.ok((await N.rpc('approve_job', { p_job_id: id })).error, 'cannot approve');
  assert.ok(!(await N.storage.from('job-files').download(`${id}/approved/a.pdf`)).data, 'cannot open priced PDFs');
  const sum = (await N.rpc('dashboard_summary')).data;
  assert.equal(Number(sum.month.totalIncGst), 0);

  // Can't give themselves (or a new admin) price access
  assert.ok((await N.from('profiles').update({ can_see_pricing: true }).eq('id', users.admin2.id)).error);
  assert.ifError((await N.from('profiles').update({ role: 'admin' }).eq('id', users.elecB.id)).error);
  const { data: promoted } = await service.from('profiles').select('role, can_see_pricing').eq('id', users.elecB.id).single();
  assert.deepEqual(promoted, { role: 'admin', can_see_pricing: false }, 'new admin made by them has no price access');
  await service.from('profiles').update({ role: 'electrician', can_see_pricing: true }).eq('id', users.elecB.id);

  // The boss can switch it on and off
  assert.ifError((await Ad.from('profiles').update({ can_see_pricing: true }).eq('id', users.admin2.id)).error);
  assert.equal((await N.from('job_pricing').select('invoice_number').eq('job_id', id)).data[0].invoice_number, 'INV-9');
  assert.ifError((await Ad.from('profiles').update({ can_see_pricing: false }).eq('id', users.admin2.id)).error);
});
