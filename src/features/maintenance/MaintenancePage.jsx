import { useCallback, useEffect, useMemo, useState } from 'react';
import { Section, Button, Field, Modal, Spinner, Notice, EmptyState } from '../../components/ui';
import Icon from '../../components/Icon';
import { useToast } from '../../components/Toast';
import { friendlyError } from '../../api/errors';
import {
  CATEGORIES, listMaintenance, addItem, updateItem, deleteItem,
  addDate, updateDate, deleteDate, completeDate, undoDate,
} from '../../api/maintenance';

// ---------------------------------------------------------------- dates
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayIso = () => iso(new Date());
const monthKey = s => s.slice(0, 7); // "2026-12"
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthTitle = key => { const [y, m] = key.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('en-AU', { month: 'long', year: 'numeric' }); };
/** "8 Feb 2027", or "Feb 2027" for a month-only date. */
function showDate(d, { year = true } = {}) {
  const x = parse(d.due_date);
  const m = `${MONTHS[x.getMonth()]}${year ? ` ${x.getFullYear()}` : ''}`;
  return d.month_only ? m : `${x.getDate()} ${m}`;
}
const showDay = s => { const x = parse(s); return `${x.getDate()} ${MONTHS[x.getMonth()]} ${x.getFullYear()}`; };
function shiftMonth(key, by) {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1 + by, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}
/** The state of a date for colouring: done, overdue, due (this month), upcoming. */
function stateOf(d, nowKey, today) {
  if (d.done_on) return 'done';
  const overdue = d.month_only ? monthKey(d.due_date) < nowKey : d.due_date < today;
  if (overdue) return 'overdue';
  return monthKey(d.due_date) === nowKey ? 'due' : 'upcoming';
}
const catOf = key => CATEGORIES.find(c => c.key === key);
const intervalText = n => (n ? (n === 12 ? 'every year' : n === 24 ? 'every 2 years' : `every ${n} month${n === 1 ? '' : 's'}`) : 'no repeat');
const INTERVALS = [0, 1, 2, 3, 4, 6, 12, 24];

// ---------------------------------------------------------------- page
export default function MaintenancePage() {
  const toast = useToast();
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const nowKey = monthKey(todayIso());
  const [month, setMonth] = useState(nowKey);
  const [tab, setTab] = useState(CATEGORIES[0].key);
  const [editingItem, setEditingItem] = useState(null); // { id?, category, name, interval_months, notes }
  const [editingDate, setEditingDate] = useState(null); // { item, date? (existing) }
  const [ticking, setTicking] = useState(null);         // { item, date }
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => listMaintenance().then(r => { setItems(r); setError(''); }).catch(e => setError(friendlyError(e))), []);
  useEffect(() => { load(); }, [load]);

  async function act(fn, message) {
    if (busy) return false;
    setBusy(true);
    try {
      await fn();
      if (message) toast.success(message);
      await load();
      return true;
    } catch (e) {
      toast.error(friendlyError(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  const today = todayIso();
  const all = useMemo(() => (items || []).flatMap(item => item.dates.map(d => ({ item, d }))), [items]);
  const dueInMonth = all
    .filter(({ d }) => !d.done_on && monthKey(d.due_date) === month)
    .sort((a, b) => a.d.due_date.localeCompare(b.d.due_date) || a.item.name.localeCompare(b.item.name));
  const overdue = month === nowKey
    ? all.filter(({ d }) => stateOf(d, nowKey, today) === 'overdue' && monthKey(d.due_date) < nowKey)
      .sort((a, b) => a.d.due_date.localeCompare(b.d.due_date))
    : [];
  const doneInMonth = all
    .filter(({ d }) => d.done_on && monthKey(d.done_on) === month)
    .sort((a, b) => b.d.done_on.localeCompare(a.d.done_on));

  if (!items) return error ? <Notice tone="danger" icon="alert">{error}</Notice> : <Spinner label="Loading the schedule…" />;
  const tabItems = items.filter(i => i.category === tab);

  const DueRow = ({ item, d, late }) => (
    <li className={`mx-row ${late ? 'is-overdue' : stateOf(d, nowKey, today) === 'overdue' ? 'is-overdue' : ''}`}>
      <div className="mx-row-main">
        <strong>{item.name}</strong>
        <span className="muted small"><span className={`mx-cat mx-cat-${item.category}`}>{catOf(item.category).short}</span> · due {showDate(d)}</span>
      </div>
      <Button size="sm" icon="check" variant="primary" onClick={() => setTicking({ item, date: d, doneOn: today })}>Tick off</Button>
    </li>
  );

  return (
    <div className="page-narrow maintenance">
      <div className="page-head-main">
        <div>
          <p className="eyebrow">Testing &amp; checks</p>
          <h1>Maintenance schedule</h1>
        </div>
      </div>

      {/* ---------------- what's due ---------------- */}
      <Section>
        <div className="mx-month">
          <button type="button" className="icon-btn" aria-label="Previous month" onClick={() => setMonth(m => shiftMonth(m, -1))}><Icon name="chevronLeft" /></button>
          <h2>Due in {monthTitle(month)}</h2>
          <button type="button" className="icon-btn" aria-label="Next month" onClick={() => setMonth(m => shiftMonth(m, 1))}><Icon name="chevronRight" /></button>
        </div>
        {month !== nowKey && <p className="center"><button type="button" className="link-btn small" onClick={() => setMonth(nowKey)}>Back to this month</button></p>}

        {overdue.length > 0 && (
          <>
            <h3 className="mx-sub mx-sub-overdue"><Icon name="alert" size={16} /> Overdue ({overdue.length})</h3>
            <ul className="mx-list">{overdue.map(({ item, d }) => <DueRow key={d.id} item={item} d={d} late />)}</ul>
          </>
        )}
        <h3 className="mx-sub">To do ({dueInMonth.length})</h3>
        {dueInMonth.length ? (
          <ul className="mx-list">{dueInMonth.map(({ item, d }) => <DueRow key={d.id} item={item} d={d} />)}</ul>
        ) : <p className="muted small">Nothing else due in {monthTitle(month)}.</p>}

        {doneInMonth.length > 0 && (
          <details className="mx-done">
            <summary>Done in {monthTitle(month)} ({doneInMonth.length})</summary>
            <ul className="mx-list">
              {doneInMonth.map(({ item, d }) => (
                <li key={d.id} className="mx-row is-done">
                  <div className="mx-row-main">
                    <strong><Icon name="check" size={14} /> {item.name}</strong>
                    <span className="muted small">{catOf(item.category).short} · done {showDay(d.done_on)}{d.done ? ` by ${d.done.full_name || d.done.email}` : ''}</span>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => act(() => undoDate(d.id), 'Tick removed.')}>Untick</Button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </Section>

      {/* ---------------- sites by category ---------------- */}
      <div className="mx-tabs" role="tablist" aria-label="Schedule type">
        {CATEGORIES.map(c => (
          <button key={c.key} type="button" role="tab" aria-selected={tab === c.key}
            className={`mx-tab ${tab === c.key ? 'is-active' : ''}`} onClick={() => setTab(c.key)}>
            {c.short} <span className="count">{items.filter(i => i.category === c.key).length}</span>
          </button>
        ))}
      </div>

      <Section title={catOf(tab).label} subtitle="Tap a date to change it or tick it off. Ticked dates are done; the rest are when it's due."
        actions={<Button size="sm" icon="plus" onClick={() => setEditingItem({ category: tab, name: '', interval_months: catOf(tab).interval, notes: '' })}>Add site</Button>}>
        {tabItems.length === 0 ? (
          <EmptyState icon="list" title="No sites yet">Add the first site for {catOf(tab).label.toLowerCase()}.</EmptyState>
        ) : (
          <ul className="mx-sites">
            {tabItems.map(item => (
              <li key={item.id} className="mx-site">
                <div className="mx-site-head">
                  <button type="button" className="mx-site-name" onClick={() => setEditingItem({ ...item })} aria-label={`Edit ${item.name}`}>
                    <strong>{item.name}</strong> <Icon name="pen" size={13} />
                  </button>
                  <span className="muted small">{intervalText(item.interval_months)}</span>
                </div>
                {item.notes && <p className="muted small mx-notes">{item.notes}</p>}
                <div className="mx-chips">
                  {item.dates.map(d => {
                    const st = stateOf(d, nowKey, today);
                    return (
                      <button key={d.id} type="button" className={`mx-chip mx-${st}`} onClick={() => setEditingDate({ item, date: d })}
                        aria-label={`${item.name} ${showDate(d)} ${st === 'done' ? 'done' : st}`}>
                        {st === 'done' && <Icon name="check" size={13} strokeWidth={3} />}
                        {showDate(d)}
                      </button>
                    );
                  })}
                  <button type="button" className="mx-chip mx-add" onClick={() => setEditingDate({ item })} aria-label={`Add a date for ${item.name}`}>
                    <Icon name="plus" size={13} /> Date
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <p className="muted small mx-legend">
        <span className="mx-chip mx-done static"><Icon name="check" size={12} strokeWidth={3} /> Done</span>
        <span className="mx-chip mx-overdue static">Overdue</span>
        <span className="mx-chip mx-due static">Due this month</span>
        <span className="mx-chip mx-upcoming static">Coming up</span>
      </p>

      {ticking && (
        <Modal open title="Tick this off?" onClose={() => setTicking(null)} size="sm"
          footer={<>
            <Button onClick={() => setTicking(null)}>No</Button>
            <Button variant="primary" icon="check" loading={busy} onClick={async () => {
              const ok = await act(() => completeDate(ticking.date.id, ticking.doneOn), `${ticking.item.name} ticked off.`);
              if (ok) setTicking(null);
            }}>Yes, done</Button>
          </>}>
          <p><strong>{ticking.item.name}</strong> – {catOf(ticking.item.category).label.toLowerCase()}, due {showDate(ticking.date)}.</p>
          <Field label="Date done" type="date" value={ticking.doneOn} onChange={v => setTicking(t => ({ ...t, doneOn: v }))} />
          {ticking.item.interval_months ? <p className="muted small">The next one ({intervalText(ticking.item.interval_months)}) is added automatically if it isn't already scheduled.</p> : null}
        </Modal>
      )}

      {editingDate && (
        <DateEditor key={editingDate.date?.id || 'new'} {...editingDate} busy={busy} today={today}
          onClose={() => setEditingDate(null)}
          onSave={async patch => { if (await act(() => (editingDate.date ? updateDate(editingDate.date.id, patch) : addDate(editingDate.item.id, patch)), editingDate.date ? 'Date updated.' : 'Date added.')) setEditingDate(null); }}
          onTick={async doneOn => { if (await act(() => completeDate(editingDate.date.id, doneOn), `${editingDate.item.name} ticked off.`)) setEditingDate(null); }}
          onUntick={async () => { if (await act(() => undoDate(editingDate.date.id), 'Tick removed.')) setEditingDate(null); }}
          onDelete={async () => { if (await act(() => deleteDate(editingDate.date.id), 'Date removed.')) setEditingDate(null); }} />
      )}

      {editingItem && (
        <ItemEditor key={editingItem.id || 'new'} item={editingItem} busy={busy}
          onClose={() => setEditingItem(null)}
          onSave={async v => {
            const ok = await act(() => (editingItem.id
              ? updateItem(editingItem.id, { name: v.name.trim(), interval_months: v.interval_months || null, notes: v.notes })
              : addItem(v)), editingItem.id ? 'Site updated.' : 'Site added – now add its next due date.');
            if (ok) setEditingItem(null);
          }}
          onDelete={async () => { if (await act(() => deleteItem(editingItem.id), 'Site removed.')) setEditingItem(null); }} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- editors
function DateEditor({ item, date, busy, today, onClose, onSave, onTick, onUntick, onDelete }) {
  const [due, setDue] = useState(date?.due_date || today);
  const [monthOnly, setMonthOnly] = useState(Boolean(date?.month_only));
  const [doneOn, setDoneOn] = useState(date?.done_on || today);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const dueValue = monthOnly ? `${due.slice(0, 7)}-01` : due;
  const changed = !date || dueValue !== date.due_date || monthOnly !== date.month_only;

  return (
    <Modal open title={date ? item.name : `Add a date – ${item.name}`} onClose={onClose} size="sm"
      footer={confirmDelete ? <>
        <Button onClick={() => setConfirmDelete(false)}>No</Button>
        <Button variant="danger" icon="trash" loading={busy} onClick={onDelete}>Yes, remove date</Button>
      </> : <>
        {date && <Button variant="ghost" icon="trash" className="danger-text" onClick={() => setConfirmDelete(true)}>Remove</Button>}
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" loading={busy} disabled={!due || !changed} onClick={() => onSave({ due_date: dueValue, month_only: monthOnly })}>{date ? 'Save date' : 'Add date'}</Button>
      </>}>
      {confirmDelete ? <p>Remove this date ({showDate(date)}) from {item.name}?</p> : (
        <>
          {monthOnly
            ? <Field label="Due (month)" type="month" value={due.slice(0, 7)} onChange={v => v && setDue(`${v}-01`)} />
            : <Field label="Due date" type="date" value={due} onChange={v => v && setDue(v)} />}
          <label className="check-inline">
            <input type="checkbox" checked={monthOnly} onChange={e => setMonthOnly(e.target.checked)} />
            <span>Just a month (no exact day)</span>
          </label>

          {date && (
            <div className="mx-tickbox">
              {date.done_on ? (
                <>
                  <p><Icon name="check" size={16} /> <strong>Done</strong> on {showDay(date.done_on)}{date.done ? ` by ${date.done.full_name || date.done.email}` : ''}.</p>
                  <Button size="sm" variant="ghost" loading={busy} onClick={onUntick}>Untick</Button>
                </>
              ) : (
                <>
                  <Field label="Date done" type="date" value={doneOn} onChange={setDoneOn} />
                  <Button size="sm" variant="primary" icon="check" loading={busy} onClick={() => onTick(doneOn)}>Tick off as done</Button>
                </>
              )}
            </div>
          )}
        </>
      )}
    </Modal>
  );
}

function ItemEditor({ item, busy, onClose, onSave, onDelete }) {
  const [v, setV] = useState({ category: item.category, name: item.name || '', interval_months: item.interval_months || 0, notes: item.notes || '' });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const cat = catOf(item.category);
  return (
    <Modal open title={item.id ? 'Edit site' : `Add a site – ${cat.label}`} onClose={onClose} size="sm"
      footer={confirmDelete ? <>
        <Button onClick={() => setConfirmDelete(false)}>No</Button>
        <Button variant="danger" icon="trash" loading={busy} onClick={onDelete}>Yes, remove site</Button>
      </> : <>
        {item.id && <Button variant="ghost" icon="trash" className="danger-text" onClick={() => setConfirmDelete(true)}>Remove</Button>}
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" loading={busy} disabled={!v.name.trim()} onClick={() => onSave(v)}>{item.id ? 'Save' : 'Add site'}</Button>
      </>}>
      {confirmDelete ? <p>Remove <strong>{item.name}</strong> and all its dates from {cat.label.toLowerCase()}? This can't be undone.</p> : (
        <>
          <Field label="Site name" value={v.name} onChange={name => setV(x => ({ ...x, name }))} autoComplete="off" />
          <div className="field">
            <label htmlFor="mx-interval">How often</label>
            <select id="mx-interval" value={v.interval_months} onChange={e => setV(x => ({ ...x, interval_months: Number(e.target.value) }))}>
              {INTERVALS.map(n => <option key={n} value={n}>{n ? intervalText(n).replace(/^every/, 'Every') : 'No repeat'}</option>)}
            </select>
            <p className="field-msg">When a date is ticked off, the next one is added this far ahead.</p>
          </div>
          <Field label="Notes (optional)" multiline rows={2} value={v.notes} onChange={notes => setV(x => ({ ...x, notes }))} placeholder="e.g. key at reception, contact name" />
        </>
      )}
    </Modal>
  );
}
