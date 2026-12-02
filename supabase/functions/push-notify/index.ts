// Phone notifications (Web Push) for administrators.
//
// Actions (POST JSON, caller must be signed in):
//   { action: 'config' }                 → { publicKey } for subscribing a device
//   { action: 'submitted', job_id }      → notify every active administrator that
//                                          an electrician has submitted a job sheet
//   { action: 'test' }                   → administrators: send a test to your own devices
//
// No third-party imports: VAPID signing (RFC 8292) and payload encryption
// (RFC 8291, aes128gcm) use the built-in Web Crypto API. The signing keys are
// generated on first use and stored in public.push_vapid (server-only).

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const URL_BASE = Deno.env.get('SUPABASE_URL')!;

// Server key: newer projects provide SUPABASE_SECRET_KEYS (JSON, sb_secret_...),
// older ones the legacy SUPABASE_SERVICE_ROLE_KEY JWT.
function serverKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>;
    const k = keys.default ?? Object.values(keys)[0];
    if (k) return k;
  } catch { /* not set */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
}
const SERVICE_KEY = serverKey();
const serviceHeaders: Record<string, string> = {
  apikey: SERVICE_KEY,
  ...(SERVICE_KEY.startsWith('eyJ') ? { Authorization: `Bearer ${SERVICE_KEY}` } : {}),
  'Content-Type': 'application/json',
};

async function rest(path: string, init: RequestInit = {}) {
  const res = await fetch(`${URL_BASE}/rest/v1/${path}`, { ...init, headers: { ...serviceHeaders, ...(init.headers ?? {}) } });
  if (!res.ok) throw new Error(`${path.split('?')[0]}: ${res.status} ${await res.text()}`);
  return res.status === 204 ? null : res.json().catch(() => null);
}

import { enc, b64u, encryptPayload } from './webpush.ts';

// ---------------------------------------------------------------- VAPID keys
type Vapid = { publicKey: string; privateKey: CryptoKey };
let vapidCache: Vapid | null = null;

async function vapid(): Promise<Vapid> {
  if (vapidCache) return vapidCache;
  const rows = await rest('push_vapid?select=public_key,private_jwk&id=eq.true') as { public_key: string; private_jwk: JsonWebKey }[];
  let publicKey: string, jwk: JsonWebKey;
  if (rows?.length) {
    publicKey = rows[0].public_key;
    jwk = rows[0].private_jwk;
  } else {
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
    jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
    publicKey = b64u(await crypto.subtle.exportKey('raw', pair.publicKey));
    // ignore-duplicates: if two requests race, the first stored key wins.
    await rest('push_vapid', {
      method: 'POST',
      headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
      body: JSON.stringify({ id: true, public_key: publicKey, private_jwk: jwk }),
    });
    const again = await rest('push_vapid?select=public_key,private_jwk&id=eq.true') as { public_key: string; private_jwk: JsonWebKey }[];
    publicKey = again[0].public_key;
    jwk = again[0].private_jwk;
  }
  const privateKey = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  vapidCache = { publicKey, privateKey };
  return vapidCache;
}

async function vapidAuth(endpoint: string, subject: string) {
  const { publicKey, privateKey } = await vapid();
  const header = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u(enc.encode(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: subject,
  })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, enc.encode(`${header}.${claims}`));
  return `vapid t=${header}.${claims}.${b64u(sig)}, k=${publicKey}`;
}

type Sub = { id: string; endpoint: string; p256dh: string; auth: string };

async function sendTo(sub: Sub, message: unknown, subject: string): Promise<'sent' | 'gone' | 'failed'> {
  try {
    const body = await encryptPayload(enc.encode(JSON.stringify(message)), sub.p256dh, sub.auth);
    const res = await fetch(sub.endpoint, {
      method: 'POST',
      headers: {
        Authorization: await vapidAuth(sub.endpoint, subject),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: String(24 * 3600),
        Urgency: 'high',
      },
      body,
    });
    if (res.status === 404 || res.status === 410) return 'gone';
    if (!res.ok) { console.error('push failed', res.status, await res.text()); return 'failed'; }
    return 'sent';
  } catch (e) {
    console.error('push error', e);
    return 'failed';
  }
}

async function sendAll(subs: Sub[], message: unknown, subject: string) {
  const results = await Promise.all(subs.map(s => sendTo(s, message, subject)));
  const gone = subs.filter((_, i) => results[i] === 'gone').map(s => s.id);
  if (gone.length) await rest(`push_subscriptions?id=in.(${gone.join(',')})`, { method: 'DELETE' }).catch(() => {});
  return { sent: results.filter(r => r === 'sent').length, failed: results.filter(r => r === 'failed').length, removed: gone.length };
}

// ---------------------------------------------------------------- helpers
async function caller(token: string) {
  const res = await fetch(`${URL_BASE}/auth/v1/user`, { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${token}` } });
  if (!res.ok) return null;
  const user = await res.json();
  const [profile] = await rest(`profiles?id=eq.${user.id}&select=id,role,active,full_name,email`) as
    { id: string; role: string; active: boolean; full_name: string; email: string }[];
  return profile?.active ? profile : null;
}

const shortName = (name: string) => {
  const p = String(name || '').trim().split(/\s+/).filter(Boolean);
  return p.length < 2 ? (p[0] || '') : `${p[0]} ${p[p.length - 1][0].toUpperCase()}.`;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------------------------------------------------------------- handler
Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (!SERVICE_KEY) return json({ error: 'The notification function has no server key configured.' }, 500);

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const me = token ? await caller(token).catch(() => null) : null;
  if (!me) return json({ error: 'Not signed in' }, 401);

  let body: { action?: string; job_id?: string };
  try { body = await req.json(); } catch { return json({ error: 'Invalid request' }, 400); }

  // Contact for push services (RFC 8292): the app's own address.
  const origin = req.headers.get('origin') || '';
  const subject = Deno.env.get('PUSH_CONTACT') || (origin.startsWith('https://') ? origin : 'mailto:notifications@example.invalid');

  try {
    if (body.action === 'config') {
      return json({ publicKey: (await vapid()).publicKey });
    }

    if (body.action === 'test') {
      if (me.role !== 'admin') return json({ error: 'Administrator access required' }, 403);
      const subs = await rest(`push_subscriptions?user_id=eq.${me.id}&select=id,endpoint,p256dh,auth`) as Sub[];
      if (!subs.length) return json({ error: 'Notifications aren\'t turned on for any of your devices yet.' }, 400);
      const result = await sendAll(subs, { title: 'Notifications are working', body: 'You\'ll get a notification like this when a job sheet is submitted.', url: '/admin' }, subject);
      return json({ ok: true, ...result });
    }

    if (body.action === 'submitted') {
      const jobId = String(body.job_id ?? '');
      if (!UUID.test(jobId)) return json({ error: 'Invalid job' }, 400);
      const [job] = await rest(`jobs?id=eq.${jobId}&select=id,job_number,status,created_by,client_order,address,submitted_at,submission_version`) as
        { id: string; job_number: string; status: string; created_by: string; client_order: string; address: string; submitted_at: string; submission_version: number }[];
      // Only the electrician who just submitted the job can trigger this.
      if (!job || job.created_by !== me.id) return json({ error: 'Job not found' }, 404);
      const fresh = job.submitted_at && Date.now() - new Date(job.submitted_at).getTime() < 15 * 60 * 1000;
      if (job.status !== 'submitted' || !fresh) return json({ ok: true, skipped: 'not newly submitted' });

      const admins = await rest('profiles?role=eq.admin&active=is.true&select=id') as { id: string }[];
      const ids = admins.map(a => a.id).filter(id => id !== me.id);
      if (!ids.length) return json({ ok: true, sent: 0 });
      const subs = await rest(`push_subscriptions?user_id=in.(${ids.join(',')})&select=id,endpoint,p256dh,auth`) as Sub[];
      if (!subs.length) return json({ ok: true, sent: 0 });

      const resubmitted = job.submission_version > 1;
      const who = shortName(me.full_name) || me.email;
      const what = [job.client_order, job.address].map(s => (s || '').trim()).filter(Boolean)[0] || 'Untitled job';
      const result = await sendAll(subs, {
        title: resubmitted ? 'Job sheet resubmitted' : 'New job sheet submitted',
        body: `${job.job_number} · ${what} · by ${who}`,
        url: `/admin/jobs/${job.id}`,
        tag: `job-${job.id}`,
      }, subject);
      return json({ ok: true, ...result });
    }

    return json({ error: 'Unknown action' }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: `Notification error: ${(e as Error).message}` }, 500);
  }
});
