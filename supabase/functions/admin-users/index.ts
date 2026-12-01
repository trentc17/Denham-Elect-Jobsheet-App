// Administrator-only user management (inviting new users).
// Runs on Supabase Edge Functions with the service role key, which never
// reaches the browser. The caller's JWT is checked and must belong to an
// active administrator.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const authHeader = req.headers.get('Authorization') ?? '';
  const token = authHeader.replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'Not signed in' }, 401);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  const { data: caller, error: callerError } = await admin.auth.getUser(token);
  if (callerError || !caller?.user) return json({ error: 'Not signed in' }, 401);

  const { data: profile } = await admin
    .from('profiles')
    .select('role, active')
    .eq('id', caller.user.id)
    .maybeSingle();
  if (!profile || profile.role !== 'admin' || !profile.active) {
    return json({ error: 'Administrator access required' }, 403);
  }

  let body: { action?: string; email?: string; full_name?: string; role?: string; redirect_to?: string };
  try { body = await req.json(); } catch { return json({ error: 'Invalid request' }, 400); }

  if (body.action === 'invite') {
    const email = String(body.email ?? '').trim().toLowerCase();
    const fullName = String(body.full_name ?? '').trim();
    const role = body.role === 'admin' ? 'admin' : 'electrician';
    if (!/^\S+@\S+\.\S+$/.test(email)) return json({ error: 'Enter a valid email address' }, 400);

    const redirectTo = body.redirect_to || req.headers.get('origin') || undefined;
    const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
      data: { full_name: fullName },
      redirectTo,
    });
    if (error) {
      const exists = /already been registered|already exists/i.test(error.message);
      return json({ error: exists ? 'A user with that email already exists' : error.message }, 400);
    }
    // Profile row is created by the on_auth_user_created trigger; set name and role.
    const { error: upErr } = await admin
      .from('profiles')
      .update({ full_name: fullName, role })
      .eq('id', data.user.id);
    if (upErr) return json({ error: upErr.message }, 500);
    return json({ ok: true, id: data.user.id });
  }

  return json({ error: 'Unknown action' }, 400);
});
