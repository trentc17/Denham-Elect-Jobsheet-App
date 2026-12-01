import { createClient } from '@supabase/supabase-js';

// The publishable (anon) key is designed to be public: all data access is
// enforced by Row Level Security in the database. Values can be overridden
// per environment with VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY.
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://kbpoxtqgpxhupmgcqesa.supabase.co';
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_CbgyWw0kSgj_8FnAtF7f0g_6PhRbjYz';

export const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

export const STORAGE_BUCKET = 'job-files';
