import { useEffect, useState } from 'react';
import { dashboardSummary } from '../../api/admin';

/** At a glance: job sheets submitted this week / month, and how many are waiting for review. */
export default function SummaryCard({ refreshKey }) {
  const [d, setD] = useState(null);
  useEffect(() => { dashboardSummary().then(setD).catch(() => {}); }, [refreshKey]);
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
      </div>
    </section>
  );
}
