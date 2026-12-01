// Download every file in the job-files bucket (used by backup.sh) or upload
// a downloaded copy back into a project (restore).
//
//   node scripts/backup-storage.mjs <dir>            # backup
//   node scripts/backup-storage.mjs <dir> --restore  # restore into SUPABASE_URL
import { mkdir, writeFile, readFile, readdir, stat } from 'node:fs/promises';
import { join, dirname, relative, extname } from 'node:path';
import { createClient } from '@supabase/supabase-js';

const [dir, flag] = process.argv.slice(2);
if (!dir) throw new Error('Usage: node scripts/backup-storage.mjs <dir> [--restore]');
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY');
const sb = createClient(url, key, { auth: { persistSession: false } });
const bucket = sb.storage.from('job-files');

async function listAll(prefix = '') {
  const out = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await bucket.list(prefix, { limit: 1000, offset });
    if (error) throw error;
    for (const item of data) {
      const path = prefix ? `${prefix}/${item.name}` : item.name;
      if (item.id) out.push(path); else out.push(...await listAll(path));
    }
    if (data.length < 1000) return out;
  }
}

async function walk(d) {
  const out = [];
  for (const name of await readdir(d)) {
    const p = join(d, name);
    if ((await stat(p)).isDirectory()) out.push(...await walk(p)); else out.push(p);
  }
  return out;
}

const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.pdf': 'application/pdf' };

if (flag === '--restore') {
  const files = await walk(dir);
  for (const f of files) {
    const path = relative(dir, f).split('\\').join('/');
    const { error } = await bucket.upload(path, await readFile(f), { upsert: true, contentType: TYPES[extname(f).toLowerCase()] });
    if (error) throw new Error(`${path}: ${error.message}`);
  }
  console.log(`Restored ${files.length} files.`);
} else {
  const paths = await listAll();
  for (const path of paths) {
    const { data, error } = await bucket.download(path);
    if (error) throw new Error(`${path}: ${error.message}`);
    const target = join(dir, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, Buffer.from(await data.arrayBuffer()));
  }
  console.log(`Saved ${paths.length} files to ${dir}.`);
}
