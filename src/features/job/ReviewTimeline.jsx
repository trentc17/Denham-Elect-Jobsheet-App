import { useEffect, useState } from 'react';
import { getReviews } from '../../api/jobs';
import { formatDateTime } from '../../lib/format';
import { Section } from '../../components/ui';
import Icon from '../../components/Icon';

const LABELS = {
  submitted: ['send', 'Submitted'],
  review_started: ['eye', 'Review started'],
  returned: ['alert', 'Returned for correction'],
  approved: ['check', 'Approved'],
  completed: ['check', 'Completed'],
  reopened: ['refresh', 'Reopened'],
  files_removed: ['trash', 'Photos and PDFs removed from the cloud'],
  taken_over: ['user', 'Draft taken over'],
};

export default function ReviewTimeline({ jobId, refreshKey }) {
  const [items, setItems] = useState(null);
  useEffect(() => {
    let live = true;
    getReviews(jobId).then(r => live && setItems(r)).catch(() => live && setItems([]));
    return () => { live = false; };
  }, [jobId, refreshKey]);
  if (!items?.length) return null;
  return (
    <Section title="History">
      <ol className="timeline">
        {items.map(ev => {
          const [icon, label] = LABELS[ev.action] || ['clock', ev.action];
          return (
            <li key={ev.id} className={`tl-${ev.action}`}>
              <span className="tl-icon"><Icon name={icon} size={14} strokeWidth={2.5} /></span>
              <div>
                <strong>{label}</strong>
                <span className="muted small"> · {ev.actor?.full_name || ev.actor?.email || ''} · {formatDateTime(ev.created_at)}</span>
                {ev.comments && <p className="tl-comment prewrap">{ev.comments}</p>}
              </div>
            </li>
          );
        })}
      </ol>
    </Section>
  );
}
