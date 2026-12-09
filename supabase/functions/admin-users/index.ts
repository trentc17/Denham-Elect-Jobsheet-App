// Administrator-only user management (inviting new users).
//
// Runs on Supabase Edge Functions with the service role key, which never
// reaches the browser. The caller's JWT is checked and must belong to an
// active administrator. No third-party imports: it talks to the Supabase
// Auth and REST APIs directly.

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const URL_BASE = Deno.env.get('SUPABASE_URL')!;

// Server key. Projects on Supabase's newer API keys get them as JSON in
// SUPABASE_SECRET_KEYS ({"default": "sb_secret_..."}); older projects have the
// legacy JWT in SUPABASE_SERVICE_ROLE_KEY. Prefer the new key when present,
// because the legacy one stops working once legacy keys are disabled.
function serverKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>;
    const k = keys.default ?? Object.values(keys)[0];
    if (k) return k;
  } catch { /* not set or not JSON */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
}
const SERVICE_KEY = serverKey();
// New secret keys (sb_secret_...) go in the apikey header only; legacy JWT keys
// are also sent as the bearer token.
const isJwt = SERVICE_KEY.startsWith('eyJ');
const serviceHeaders: Record<string, string> = {
  apikey: SERVICE_KEY,
  ...(isJwt ? { Authorization: `Bearer ${SERVICE_KEY}` } : {}),
  'Content-Type': 'application/json',
};

type Caller = { profile: { role: string; active: boolean; can_see_pricing?: boolean } } | { error: string; status: number };

async function callerProfile(token: string): Promise<Caller> {
  const userRes = await fetch(`${URL_BASE}/auth/v1/user`, {
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${token}` },
  });
  if (!userRes.ok) {
    console.error('auth/v1/user failed', userRes.status, await userRes.text());
    return userRes.status === 401 || userRes.status === 403
      ? { error: `Your sign-in couldn't be verified (${userRes.status}). Sign out and back in, then try again.`, status: 401 }
      : { error: `Couldn't check your sign-in (${userRes.status}).`, status: 502 };
  }
  const user = await userRes.json();
  const profRes = await fetch(`${URL_BASE}/rest/v1/profiles?id=eq.${user.id}&select=role,active,can_see_pricing`, { headers: serviceHeaders });
  if (!profRes.ok) {
    console.error('profiles lookup failed', profRes.status, await profRes.text());
    return { error: `The invite function couldn't read user profiles (${profRes.status}). Its server key may be invalid.`, status: 500 };
  }
  const [profile] = await profRes.json();
  if (!profile) return { error: 'Your account has no profile, so administrator access can\'t be confirmed.', status: 403 };
  return { profile };
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'Not signed in' }, 401);

  if (!SERVICE_KEY) return json({ error: 'The invite function has no server key configured.' }, 500);
  const caller = await callerProfile(token);
  if ('error' in caller) return json({ error: caller.error }, caller.status);
  const { profile } = caller;
  if (profile.role !== 'admin' || !profile.active) return json({ error: 'Administrator access required' }, 403);

  let body: { action?: string; email?: string; full_name?: string; role?: string; redirect_to?: string };
  try { body = await req.json(); } catch { return json({ error: 'Invalid request' }, 400); }

  if (body.action !== 'invite') return json({ error: 'Unknown action' }, 400);

  const email = String(body.email ?? '').trim().toLowerCase();
  const fullName = String(body.full_name ?? '').trim().slice(0, 120);
  const role = body.role === 'admin' ? 'admin' : 'electrician';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'Enter a valid email address' }, 400);

  const redirect = body.redirect_to || req.headers.get('origin') || '';
  const inviteUrl = `${URL_BASE}/auth/v1/invite${redirect ? `?redirect_to=${encodeURIComponent(redirect)}` : ''}`;
  const inviteRes = await fetch(inviteUrl, {
    method: 'POST',
    headers: serviceHeaders,
    body: JSON.stringify({ email, data: { full_name: fullName } }),
  });
  const invited = await inviteRes.json().catch(() => ({}));
  if (!inviteRes.ok) {
    const msg = String(invited.msg || invited.message || invited.error_description || invited.error || 'Invitation failed');
    const exists = /already been registered|already exists|email_exists/i.test(msg + (invited.error_code ?? ''));
    return json({ error: exists ? 'A user with that email already exists' : msg }, 400);
  }

  // The profile row is created by the on_auth_user_created trigger; set the name and role.
  const upd = await fetch(`${URL_BASE}/rest/v1/profiles?id=eq.${invited.id}`, {
    method: 'PATCH',
    headers: { ...serviceHeaders, Prefer: 'return=minimal' },
    // An administrator without price access can't create one who has it.
    body: JSON.stringify({ full_name: fullName, role, ...(role === 'admin' && profile.can_see_pricing === false ? { can_see_pricing: false } : {}) }),
  });
  if (!upd.ok) return json({ error: `Invited, but the role could not be set: ${await upd.text()}` }, 500);

  return json({ ok: true, id: invited.id });
});
