import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { dashboardSummary } from '../../api/admin';
import { dueThisMonthCount } from '../../api/maintenance';

/** At a glance: job sheets submitted this week / month, and how many are waiting for review. */
export default function SummaryCard({ refreshKey }) {
  const [d, setD] = useState(null);
  const [mx, setMx] = useState(null);
  useEffect(() => {
    dashboardSummary().then(setD).catch(() => {});
    dueThisMonthCount().then(setMx).catch(() => {});
  }, [refreshKey]);
  if (!d) return null;
  const items = [
    ['Submitted this week', d.week.submitted],
    ['Submitted this month', d.month.submitted],
    ['Waiting for review', d.waiting],
  ];
  return (
    <section className="card summary-card" aria-label="Summary">
      <div className="summary-grid">
        {items.map(([label, value]) => (
          <div className="summary-item" key={label}>
            <span className="summary-label">{label}</span>
            <strong className="summary-value">{value}</strong>
          </div>
        ))}
        {mx !== null && (
          <Link to="/maintenance" className="summary-item summary-link">
            <span className="summary-label">Maintenance due</span>
            <strong className="summary-value">{mx}</strong>
            <span className="muted small">this month &amp; overdue →</span>
          </Link>
        )}
      </div>
    </section>
  );
}
