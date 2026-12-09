// Creates demo accounts in the LOCAL Supabase for development and testing.
//   npm run db:start && node scripts/seed-local.mjs
import { createClient } from '@supabase/supabase-js';

const URL = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
if (!/127\.0\.0\.1|localhost/.test(URL)) throw new Error('seed-local only runs against a local Supabase');
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';
const sb = createClient(URL, SERVICE, { auth: { persistSession: false } });

export const DEMO = {
  admin: { email: 'office@denham.test', password: 'Office-pass-123', full_name: 'Office Admin', role: 'admin' },
  sparky: { email: 'sam@denham.test', password: 'Sparky-pass-123', full_name: 'Sam Sparks', role: 'electrician', trade_role: 'tradesman' },
  sparky2: { email: 'alex@denham.test', password: 'Sparky-pass-123', full_name: 'Alex Volt', role: 'electrician', trade_role: 'apprentice' },
  lead: { email: 'lead@denham.test', password: 'Lead-pass-123', full_name: 'Lee Lead', role: 'admin', can_see_pricing: false },
};

export async function seed() {
  const { data: list } = await sb.auth.admin.listUsers({ perPage: 1000 });
  for (const u of Object.values(DEMO)) {
    let user = list.users.find(x => x.email === u.email);
    if (!user) {
      const { data, error } = await sb.auth.admin.createUser({
        email: u.email, password: u.password, email_confirm: true, user_metadata: { full_name: u.full_name },
      });
      if (error) throw error;
      user = data.user;
    }
    const { error } = await sb.from('profiles').update({ role: u.role, full_name: u.full_name, active: true, trade_role: u.trade_role || null, can_see_pricing: u.can_see_pricing !== false }).eq('id', user.id);
    if (error) throw error;
  }
  await sb.from('pricing_settings').update({ tradesman_rate: 110, senior_apprentice_rate: 85, apprentice_rate: 60 }).eq('id', true);
  return DEMO;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  seed().then(() => console.log('Seeded demo users:', Object.values(DEMO).map(u => `${u.email} / ${u.password}`).join(', ')));
}
