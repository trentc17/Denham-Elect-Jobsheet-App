import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { listJobs, statusCounts, listProfiles } from '../../api/admin';
import { useAuth } from '../../auth/AuthProvider';
import { friendlyError } from '../../api/errors';
import { formatDate, formatDateTime } from '../../lib/format';
import { StatusBadge, Spinner, EmptyState, Notice, Button } from '../../components/ui';
import Icon from '../../components/Icon';
import SummaryCard from './SummaryCard';

const TABS = [
  { key: 'draft', label: 'Drafts in progress', icon: 'pen' },
  { key: 'submitted', label: 'New submissions', icon: 'send' },
  { key: 'in_review', label: 'Awaiting review', icon: 'eye' },
  { key: 'returned', label: 'Returned for correction', icon: 'alert' },
  { key: 'completed', label: 'Completed', icon: 'check' },
];
const MORE = [
  { key: 'all', label: 'All submitted jobs' },
];

export default function AdminDashboard() {
  const { canSeePricing } = useAuth();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') || 'submitted';
  const [search, setSearch] = useState(params.get('q') || '');
  const electrician = params.get('e') || '';
  const from = params.get('from') || '';
  const to = params.get('to') || '';

  const [jobs, setJobs] = useState(null);
  const [counts, setCounts] = useState({});
  const [people, setPeople] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const setParam = (k, v) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v); else next.delete(k);
    setParams(next, { replace: true });
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [rows, c] = await Promise.all([
        listJobs({ status, search: params.get('q') || '', electrician, from, to }),
        statusCounts(),
      ]);
      setJobs(rows);
      setCounts(c);
      setError('');
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setLoading(false);
    }
  }, [status, params, electrician, from, to]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { listProfiles().then(setPeople).catch(() => {}); }, []);
  useEffect(() => {
    const t = setTimeout(() => { if ((params.get('q') || '') !== search) setParam('q', search.trim()); }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);
  useEffect(() => {
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [load]);

  const filtersActive = !!(params.get('q') || electrician || from || to);
  const totalSubmitted = useMemo(
    () => Object.entries(counts).filter(([k]) => k !== 'draft').reduce((s, [, v]) => s + v, 0),
    [counts],
  );

  return (
    <div className="page-wide">
      <div className="page-head-main">
        <div>
          <p className="eyebrow">Administration</p>
          <h1>Job sheets</h1>
        </div>
        <div className="toolbar">
          <Button icon="refresh" onClick={load} loading={loading}>Refresh</Button>
          <Link className="btn btn-secondary" to="/jobs/new"><Icon name="plus" /> <span>New job sheet</span></Link>
        </div>
      </div>

      <SummaryCard refreshKey={counts} />

      <div className="stat-tabs" role="tablist" aria-label="Job status">
        {TABS.map(t => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={status === t.key}
            className={`stat-tab stat-${t.key} ${status === t.key ? 'is-active' : ''}`}
            onClick={() => setParam('status', t.key)}
          >
            <span className="stat-num">{counts[t.key] || 0}</span>
            <span className="stat-label"><Icon name={t.icon} size={14} /> {t.label}</span>
          </button>
        ))}
      </div>

      <div className="filters card">
        <div className="filter-search">
          <Icon name="search" />
          <input
            type="search"
            placeholder={canSeePricing ? 'Search invoice number, customer, address or tradesman' : 'Search customer, address or tradesman'}
            value={search}
            onChange={e => setSearch(e.target.value)}
            aria-label="Search jobs"
          />
        </div>
        <select value={status} onChange={e => setParam('status', e.target.value)} aria-label="Status">
          {[...TABS, ...MORE].map(t => <option key={t.key} value={t.key}>{t.label}{t.key === 'all' ? ` (${totalSubmitted})` : counts[t.key] ? ` (${counts[t.key]})` : ''}</option>)}
        </select>
        <select value={electrician} onChange={e => setParam('e', e.target.value)} aria-label="Electrician">
          <option value="">All electricians</option>
          {people.map(p => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
        </select>
        <label className="date-filter"><span>From</span><input type="date" value={from} onChange={e => setParam('from', e.target.value)} /></label>
        <label className="date-filter"><span>To</span><input type="date" value={to} onChange={e => setParam('to', e.target.value)} /></label>
        {filtersActive && <Button variant="ghost" size="sm" icon="x" onClick={() => { setSearch(''); setParams(new URLSearchParams(status ? { status } : {}), { replace: true }); }}>Clear</Button>}
      </div>

      {error && <Notice tone="danger" icon="alert">{error}</Notice>}
      {status === 'draft' && jobs?.length > 0 && <p className="muted small">Job sheets started by anyone that haven't been submitted yet. Open one to view it, or <strong>take it over</strong> to finish and submit it yourself.</p>}

      {!jobs ? <Spinner label="Loading jobs…" /> : jobs.length === 0 ? (
        <EmptyState icon="file" title={filtersActive ? 'No jobs match these filters' : 'Nothing here right now'}>
          {filtersActive ? 'Try a different search or date range.' : status === 'draft' ? 'Job sheets that have been started but not submitted appear here.' : 'Jobs appear here as electricians submit them.'}
        </EmptyState>
      ) : (
        <div className="card table-card">
          <table className="table table-jobs">
            <thead>
              <tr>{canSeePricing && <th>Invoice #</th>}<th>Customer / address</th><th>Electrician</th><th>Job date</th><th>{status === 'draft' ? 'Last edited' : 'Submitted'}</th><th>Status</th></tr>
            </thead>
            <tbody>
              {jobs.map(j => (
                <tr key={j.id}>
                  {canSeePricing && <td data-label="Invoice #">{j.invoice_number ? <Link to={`/admin/jobs/${j.id}`} className="job-link">{j.invoice_number}</Link> : <span className="muted">—</span>}</td>}
                  <td data-label="Customer">
                    <Link to={`/admin/jobs/${j.id}`} className="cell-main">{j.client_order || 'No customer entered'}</Link>
                    <span className="muted small">{j.address}</span>
                  </td>
                  <td data-label="Electrician">{j.creator?.full_name || j.creator?.email}</td>
                  <td data-label="Job date">{formatDate(j.job_date)}</td>
                  <td data-label={status === 'draft' ? 'Edited' : 'Submitted'}>{formatDateTime(status === 'draft' ? j.updated_at : j.submitted_at)}</td>
                  <td data-label="Status">
                    <StatusBadge status={j.status} />
                    {j.edited_after_submit_at && j.submitted_at && j.edited_after_submit_at > j.submitted_at && ['submitted', 'in_review'].includes(j.status) && (
                      <span className="edited-tag" title="Changed by the electrician after submitting">Edited</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {jobs.length >= 500 && <p className="muted small center">Showing the 500 most recent – refine the search to see older jobs.</p>}
        </div>
      )}
    </div>
  );
}
