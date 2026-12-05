import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { AccountSessionExpired } from '../api/auth';
import { listScheduleUploads } from '../api/scheduleUploads';
import type { ScheduleUploadView } from '../api/scheduleUploads';
import StatusBadge from './StatusBadge';

const actions = [
  { to: '/student/verified-courses', title: 'Verified Courses', description: 'See which courses you can review.', icon: 'verified' },
  { to: '/student/reviews/new', title: 'Review a Course', description: 'Choose a verified course and leave feedback.', icon: 'write' },
  { to: '/student/reviews', title: 'My Reviews', description: 'Check review statuses or edit your feedback.', icon: 'reviews' },
];

export default function StudentDashboard({ onSessionExpired }: { onSessionExpired?: () => void }) {
  const [latest, setLatest] = useState<ScheduleUploadView | null | undefined>(undefined);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    listScheduleUploads(controller.signal)
      .then(uploads => { if (!controller.signal.aborted) setLatest(uploads[0] ?? null); })
      .catch(error => {
        if (controller.signal.aborted) return;
        if (error instanceof AccountSessionExpired) onSessionExpired?.();
        else setUnavailable(true);
      });
    return () => controller.abort();
  }, [onSessionExpired]);

  return <>
    <div className="workspace-get-started">
      <section className="workspace-hero" aria-labelledby="workspace-hero-title">
        <div className="workspace-hero-copy">
          <h2 id="workspace-hero-title">Start with your schedule.</h2>
          <p>Upload your Detailed Schedule PDF to check which courses you can review.</p>
          <Link className="student-action-card workspace-upload" to="/student/schedules">
            Upload Schedule <span aria-hidden="true">↗</span>
          </Link>
        </div>
        <div className="workspace-hero-art" aria-hidden="true">
          <div className="workspace-paper-back" />
          <div className="workspace-paper">
            <i /><i /><i /><i />
          </div>
          <div className="workspace-paper-mark"><span className="workspace-icon icon-verified" /></div>
        </div>
      </section>

      <section className="workspace-latest" aria-labelledby="workspace-latest-title">
        <span className="workspace-icon icon-schedule" aria-hidden="true" />
        <h2 id="workspace-latest-title">Latest schedule</h2>
        {unavailable ? <p role="status">Schedule status is unavailable. Open Schedules to try again.</p>
          : latest === undefined ? <p role="status">Loading your schedule…</p>
          : latest === null ? <p>No schedule uploaded yet.</p>
          : <>
            <p className="workspace-file">{latest.originalFilename}</p>
            <p><strong>PDF:</strong> <StatusBadge status={latest.status} /></p>
            {latest.status === 'VALID' && <p>{latest.extractedCount} extracted entries</p>}
            {latest.validationMessage && <p>{latest.validationMessage}</p>}
            <Link to={latest.status === 'VALID' ? `/student/schedules/${latest.id}` : '/student/schedules'}>
              {latest.status === 'VALID' ? 'View schedule details' : 'View uploads'} <span aria-hidden="true">→</span>
            </Link>
          </>}
      </section>
    </div>

    <nav className="workspace-actions" aria-label="Student actions">
      {actions.map(({ to, title, description, icon }) => <Link key={to} to={to} className="student-action-card workspace-card">
        <span className={`workspace-icon icon-${icon}`} aria-hidden="true" />
        <span className="workspace-card-arrow" aria-hidden="true">↗</span>
        <h2>{title}</h2>
        <p>{description}</p>
      </Link>)}
    </nav>
  </>;
}
