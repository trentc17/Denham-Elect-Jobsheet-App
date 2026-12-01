import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://kbpoxtqgpxhupmgcqesa.supabase.co';
const supabaseKey = 'sb_publishable_CbgyWw0kSgj_8FnAtF7f0g_6PhRbjYz';

export const supabase = createClient(supabaseUrl, supabaseKey);