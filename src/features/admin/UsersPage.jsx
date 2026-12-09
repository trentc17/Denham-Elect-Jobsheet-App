import { useEffect, useState } from 'react';
import { listProfiles, updateProfile, inviteUser, sendPasswordReset } from '../../api/admin';
import { friendlyError } from '../../api/errors';
import { useAuth } from '../../auth/AuthProvider';
import { Section, Button, Field, Spinner, Modal, Notice } from '../../components/ui';
import Icon from '../../components/Icon';
import { useToast } from '../../components/Toast';
import { formatDate } from '../../lib/format';
import { TRADE_ROLES } from '../../lib/jobModel';

export default function UsersPage() {
  const { user, canSeePricing } = useAuth();
  const toast = useToast();
  const [people, setPeople] = useState(null);
  const [inviting, setInviting] = useState(false);
  const [form, setForm] = useState({ email: '', fullName: '', role: 'electrician' });
  const [busy, setBusy] = useState('');
  const [inviteError, setInviteError] = useState('');
  const [editing, setEditing] = useState(null); // { id, email, name }

  const load = () => listProfiles().then(setPeople).catch(e => toast.error(friendlyError(e)));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, []);

  async function change(p, patch, message) {
    setBusy(p.id);
    try {
      const updated = await updateProfile(p.id, patch);
      setPeople(list => list.map(x => (x.id === p.id ? updated : x)));
      toast.success(message);
      return true;
    } catch (e) {
      toast.error(friendlyError(e));
      return false;
    } finally {
      setBusy('');
    }
  }

  async function saveName() {
    const name = editing.name.trim().replace(/\s+/g, ' ').slice(0, 120);
    if (await change(editing, { full_name: name }, `Name updated to ${name || editing.email}.`)) setEditing(null);
  }

  async function invite() {
    setBusy('invite');
    setInviteError('');
    try {
      await inviteUser({ email: form.email.trim(), fullName: form.fullName.trim(), role: form.role });
      toast.success(`Invitation sent to ${form.email}.`);
      setInviting(false);
      setForm({ email: '', fullName: '', role: 'electrician' });
      load();
    } catch (e) {
      setInviteError(friendlyError(e));
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="page-narrow">
      <div className="page-head-main">
        <div>
          <p className="eyebrow">Administration</p>
          <h1>Users</h1>
        </div>
        <Button variant="primary" icon="plus" onClick={() => setInviting(true)}>Invite user</Button>
      </div>

      <Section>
        {!people ? <Spinner /> : (
          <ul className="user-list">
            {people.map(p => (
              <li key={p.id} className={p.active ? '' : 'is-inactive'}>
                <div className="user-main">
                  <span className="avatar small">{(p.full_name || p.email).slice(0, 1).toUpperCase()}</span>
                  <div>
                    <strong>
                      {p.full_name || <span className="muted">(no name)</span>} {p.id === user.id && <span className="muted small">· you</span>}
                      <button type="button" className="link-btn small" style={{ marginLeft: 8 }}
                        aria-label={`Edit name for ${p.email}`}
                        onClick={() => setEditing({ id: p.id, email: p.email, name: p.full_name || '' })}>
                        Edit name
                      </button>
                    </strong>
                    <span className="muted small">{p.email} · joined {formatDate(p.created_at)}</span>
                  </div>
                </div>
                <div className="user-actions">
                  <select
                    value={p.role}
                    aria-label={`Role for ${p.email}`}
                    disabled={busy === p.id}
                    onChange={e => change(p, { role: e.target.value }, `Role updated for ${p.full_name || p.email}.`)}
                  >
                    <option value="electrician">Electrician</option>
                    <option value="admin">Administrator</option>
                  </select>
                  <select
                    value={p.trade_role || ''}
                    aria-label={`Job role for ${p.email}`}
                    title="Job role – sets which labour line their hours go on"
                    disabled={busy === p.id}
                    onChange={e => change(p, { trade_role: e.target.value || null }, `Job role updated for ${p.full_name || p.email}.`)}
                  >
                    <option value="">No job role</option>
                    {TRADE_ROLES.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
                  </select>
                  {p.role === 'admin' && (canSeePricing ? (
                    <select
                      value={p.can_see_pricing === false ? 'no' : 'yes'}
                      aria-label={`Price access for ${p.email}`}
                      title="Whether this administrator can see prices"
                      disabled={busy === p.id}
                      onChange={e => change(p, { can_see_pricing: e.target.value === 'yes' }, e.target.value === 'yes' ? `${p.full_name || p.email} can now see prices.` : `Prices are now hidden from ${p.full_name || p.email}.`)}
                    >
                      <option value="yes">Can see prices</option>
                      <option value="no">Prices hidden</option>
                    </select>
                  ) : (
                    <span className="muted small">{p.can_see_pricing === false ? 'Prices hidden' : 'Can see prices'}</span>
                  ))}
                  <Button size="sm" variant={p.active ? 'ghost' : 'secondary'} disabled={busy === p.id || p.id === user.id}
                    onClick={() => change(p, { active: !p.active }, p.active ? 'Account deactivated.' : 'Account reactivated.')}>
                    {p.active ? 'Deactivate' : 'Reactivate'}
                  </Button>
                  <Button size="sm" variant="ghost" icon="mail" title="Send password reset email"
                    onClick={() => sendPasswordReset(p.email).then(() => toast.success(`Password reset email sent to ${p.email}.`), e => toast.error(friendlyError(e)))}>
                    Reset password
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <p className="muted small"><strong>Prices hidden</strong> – an administrator who keeps all the admin controls (reviewing, correcting, returning, users, settings, maintenance) but can't see any pricing, totals, rates or priced PDFs, and can't approve jobs. Only an administrator who can see prices can change this.</p>
      <p className="muted small">The <strong>job role</strong> (Tradesman, Senior Apprentice, Junior Apprentice) decides which labour line a person's hours are added to when they're picked on a job sheet. Deactivated users can't sign in to see or change any job. Their past jobs stay in the history.</p>

      <Modal open={!!editing} title="Edit name" onClose={() => setEditing(null)}
        footer={<>
          <Button onClick={() => setEditing(null)}>Cancel</Button>
          <Button variant="primary" icon="check" loading={busy === editing?.id} disabled={!editing?.name.trim()} onClick={saveName}>Save name</Button>
        </>}>
        {editing && <>
          <p className="muted small">{editing.email}</p>
          <Field label="Full name" value={editing.name} onChange={v => setEditing(e => ({ ...e, name: v }))} autoComplete="off" placeholder="e.g. Sam Sparks" />
          <p className="muted small">Shown in the labour name list. On job sheets it appears as first name and last initial (e.g. Sam S.). Jobs already filled in keep the name they were saved with.</p>
        </>}
      </Modal>

      <Modal open={inviting} title="Invite a user" onClose={() => setInviting(false)}
        footer={<>
          <Button onClick={() => setInviting(false)}>Cancel</Button>
          <Button variant="primary" icon="mail" loading={busy === 'invite'} disabled={!/^\S+@\S+\.\S+$/.test(form.email)} onClick={invite}>Send invitation</Button>
        </>}>
        {inviteError && <Notice tone="danger" icon="alert">{inviteError}</Notice>}
        <Field label="Full name" value={form.fullName} onChange={v => setForm(f => ({ ...f, fullName: v }))} autoComplete="off" />
        <Field label="Email" type="email" value={form.email} onChange={v => setForm(f => ({ ...f, email: v }))} autoComplete="off" required />
        <div className="field">
          <label htmlFor="invite-role">Role</label>
          <select id="invite-role" value={form.role} onChange={e => setForm(f => ({ ...f, role: e.target.value }))}>
            <option value="electrician">Electrician – fills in job sheets</option>
            <option value="admin">Administrator – reviews, prices and approves</option>
          </select>
        </div>
        <p className="muted small"><Icon name="mail" size={14} /> They'll get an email with a link to set their password.</p>
      </Modal>
    </div>
  );
}
