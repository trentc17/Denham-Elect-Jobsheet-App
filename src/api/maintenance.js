import { supabase } from '../lib/supabase';

function unwrap({ data, error }) {
  if (error) throw error;
  return data;
}

export const CATEGORIES = [
  { key: 'emergency_lights', label: 'Emergency light testing', short: 'Emergency lights', interval: 6 },
  { key: 'common_lights', label: 'Common area light checks', short: 'Common area lights', interval: 2 },
  { key: 'rcd', label: 'RCD testing', short: 'RCD testing', interval: 12 },
];

/** Every site with its dates (oldest first). */
export async function listMaintenance() {
  const rows = unwrap(await supabase
    .from('maintenance_items')
    .select('id, category, name, notes, interval_months, position, archived, dates:maintenance_dates(id, due_date, month_only, done_on, done_by, done:profiles!maintenance_dates_done_by_fkey(full_name, email))')
    .eq('archived', false)
    .order('position')
    .order('name'));
  for (const r of rows) r.dates.sort((a, b) => a.due_date.localeCompare(b.due_date));
  return rows;
}

export async function addItem({ category, name, interval_months }) {
  const { data: last } = await supabase.from('maintenance_items').select('position').order('position', { ascending: false }).limit(1);
  return unwrap(await supabase.from('maintenance_items')
    .insert({ category, name: name.trim(), interval_months: interval_months || null, position: (last?.[0]?.position || 0) + 1 })
    .select().single());
}

export async function updateItem(id, patch) {
  return unwrap(await supabase.from('maintenance_items').update(patch).eq('id', id).select().single());
}

export async function deleteItem(id) {
  unwrap(await supabase.from('maintenance_items').delete().eq('id', id));
}

export async function addDate(itemId, { due_date, month_only = false }) {
  return unwrap(await supabase.from('maintenance_dates').insert({ item_id: itemId, due_date, month_only }).select().single());
}

export async function updateDate(id, patch) {
  return unwrap(await supabase.from('maintenance_dates').update(patch).eq('id', id).select().single());
}

export async function deleteDate(id) {
  unwrap(await supabase.from('maintenance_dates').delete().eq('id', id));
}

/** Tick a date off (adds the next due date if the site repeats). */
export async function completeDate(id, doneOn) {
  return unwrap(await supabase.rpc('complete_maintenance', { p_date_id: id, p_done_on: doneOn || null }));
}

export async function undoDate(id) {
  return updateDate(id, { done_on: null, done_by: null });
}

/** How many dates are due this month or overdue (not ticked). */
export async function dueThisMonthCount() {
  const now = new Date();
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const { count, error } = await supabase.from('maintenance_dates')
    .select('id, item:maintenance_items!inner(archived)', { count: 'exact', head: true })
    .is('done_on', null).lte('due_date', iso(end)).eq('item.archived', false);
  if (error) throw error;
  return count || 0;
}
