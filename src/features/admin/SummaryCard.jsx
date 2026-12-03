import { useEffect, useState } from 'react';
import { dashboardSummary } from '../../api/admin';
import { formatAUD } from '../../lib/format';

/** This week / this month at a glance (completed jobs and their value). */
export default function SummaryCard({ refreshKey }) {
  const [d, setD] = useState(null);
  const [open, setOpen] = useState(false);
  useEffect(() => { dashboardSummary().then(setD).catch(() => {}); }, [refreshKey]);
  if (!d) return null;
  const money = v => formatAUD(Number(v) || 0, { blankIfEmpty: false });
  return (
    <section className="card summary-card" aria-label="Summary">
      <div className="summary-grid">
        <div className="summary-item">
          <span className="summary-label">This week</span>
          <strong className="summary-value">{money(d.week.totalIncGst)}</strong>
          <span className="muted small">{d.week.completed} job{d.week.completed === 1 ? '' : 's'} completed</span>
        </div>
        <div className="summary-item">
          <span className="summary-label">This month</span>
          <strong className="summary-value">{money(d.month.totalIncGst)}</strong>
          <span className="muted small">{d.month.completed} job{d.month.completed === 1 ? '' : 's'} completed</span>
        </div>
        <div className="summary-item">
          <span className="summary-label">Submitted this week</span>
          <strong className="summary-value">{d.week.submitted}</strong>
          <span className="muted small">{d.month.submitted} this month</span>
        </div>
        <div className="summary-item">
          <span className="summary-label">Waiting for review</span>
          <strong className="summary-value">{d.waiting}</strong>
          <span className="muted small">new and in review</span>
        </div>
      </div>
      {d.byElectrician.length > 0 && (
        <>
          <button type="button" className="link-btn small" onClick={() => setOpen(o => !o)}>{open ? 'Hide' : 'Show'} this month by electrician</button>
          {open && (
            <table className="table summary-table">
              <thead><tr><th>Electrician</th><th className="num">This week</th><th className="num">This month</th><th className="num">Value (inc GST)</th></tr></thead>
              <tbody>
                {d.byElectrician.map(e => (
                  <tr key={e.name}><td>{e.name}</td><td className="num">{e.completedWeek}</td><td className="num">{e.completedMonth}</td><td className="num">{money(e.totalMonth)}</td></tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
      <p className="muted small summary-note">Completed jobs and their priced totals (inc GST). Weeks start on Monday.</p>
    </section>
  );
}
