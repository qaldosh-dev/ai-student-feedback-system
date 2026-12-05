import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router';
import AdminPage, { AdminEmpty } from '../components/AdminPage';
import ReviewRatingBadge from '../components/ReviewRatingBadge';
import { adminReviews, decideAdminReview } from '../api/adminFlaggedReviews';
import type { FlaggedReview, FlaggedReviewPage, ReviewDecision, ReviewFilters } from '../api/adminFlaggedReviews';
import { AccountSessionExpired, reviewSessionHeaders } from '../api/auth';
import { useAuth } from '../auth/AuthContext';
import LoadingState from '../components/LoadingState';
import StatusBadge from '../components/StatusBadge';

const emptyFilters: ReviewFilters = { status: '', course: '', teacher: '' };
const decisionText = {
  PUBLISHED: { confirm: 'Publish this review?', saved: 'Review published.' },
  NEEDS_CORRECTION: { confirm: 'Return this review for correction?', saved: 'Review returned for correction.' },
  REJECTED: { confirm: 'Reject this review with the selected reason?', saved: 'Review rejected.' },
} satisfies Record<ReviewDecision, { confirm: string; saved: string }>;

export default function AdminFlaggedReviewsPage({ all = false }: { all?: boolean }) {
  const { currentUser } = useAuth();
  return <ModerationQueue key={`${currentUser?.id}:${all}`} all={all} />;
}

function ModerationQueue({ all }: { all: boolean }) {
  const { currentUser, expireSession } = useAuth();
  const [page, setPage] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState<FlaggedReviewPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [result, setResult] = useState('');
  const [saving, setSaving] = useState(false);
  const [filters, setFilters] = useState<ReviewFilters | null>(all ? emptyFilters : null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    adminReviews(page, filters, controller.signal).then(response => {
      if (controller.signal.aborted) return;
      if (response.items.length === 0 && page > 0) {
        setPage(page - 1);
      } else {
        setData(response);
      }
    }).catch(failure => {
      if (controller.signal.aborted) return;
      if (failure instanceof AccountSessionExpired) expireSession();
      else setError(failure instanceof Error ? failure.message : 'Could not load reviews.');
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [attempt, expireSession, filters, page]);

  function submitFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setLoading(true);
    setPage(0);
    setFilters({
      status: String(values.get('status')) as ReviewFilters['status'],
      course: String(values.get('course')).trim(),
      teacher: String(values.get('teacher')).trim(),
    });
  }

  function refresh() {
    setLoading(true);
    setAttempt(value => value + 1);
  }

  async function decide(review: FlaggedReview, outcome: ReviewDecision, category: string | null) {
    if (saving || loading) return;
    if (!window.confirm(decisionText[outcome].confirm)) return;
    setSaving(true);
    setResult('');
    try {
      await decideAdminReview(review, outcome, category, reviewSessionHeaders(currentUser));
      setResult(decisionText[outcome].saved);
      refresh();
    } catch (failure) {
      if (failure instanceof AccountSessionExpired) expireSession();
      else setError(failure instanceof Error ? failure.message : 'Could not confirm the decision. Refresh the list.');
    } finally { setSaving(false); }
  }

  return <AdminPage title={all ? 'All Reviews' : 'Review Moderation Queue'} icon={all ? 'reviews' : 'flag'}
    description={all ? 'Find feedback by course, teacher, or publication status.'
      : 'Review feedback that needs correction or has been awaiting moderation for at least one minute.'}
    action={<button className="account-button" disabled={loading || saving}
      onClick={refresh}>{all ? 'Refresh reviews' : 'Refresh queue'}</button>}>
    <nav className="admin-review-tabs" aria-label="Review views">
      <Link to="/admin/flagged-reviews" aria-current={!all ? 'page' : undefined}>Moderation Queue</Link>
      <Link to="/admin/reviews" aria-current={all ? 'page' : undefined}>All Reviews</Link>
    </nav>
    {all && <form className="admin-panel admin-review-filters" onSubmit={submitFilters}>
      <label>Status<select name="status">
        <option value="">All statuses</option>
        <option value="SUBMITTED">Submitted</option>
        <option value="NEEDS_CORRECTION">Needs Correction</option>
        <option value="PUBLISHED">Published</option>
        <option value="REJECTED">Rejected</option>
      </select></label>
      <label>Course<input name="course" maxLength={200} placeholder="Code or name" /></label>
      <label>Teacher<input name="teacher" maxLength={200} placeholder="Teacher name" /></label>
      <button type="submit" className="account-button admin-primary" disabled={saving}>Apply filters</button>
    </form>}
    {result && <p className="admin-notice" data-tone="success" role="status">{result}</p>}
    {saving && <p className="admin-notice" role="status">Saving decision…</p>}
    {error && <p role="alert" className="admin-notice" data-tone="error">{error}</p>}
    {loading ? <LoadingState label="Loading reviews…" /> : !error && data && (data.items.length === 0
      ? <AdminEmpty icon={all ? 'reviews' : 'flag'} title={all ? 'No reviews match these filters.' : 'No reviews awaiting a decision.'} />
      : <>
        <ul className="schedule-list">
          {data.items.map(review => <ReviewCard key={review.id + review.revision} review={review}
            reasons={data.rejectionReasons} disabled={saving} onDecide={(outcome, category) => void decide(review, outcome, category)} />)}
        </ul>
        {(page > 0 || data.hasNext) && <div className="admin-actions">
          <button className="account-button" disabled={saving || page === 0} onClick={() => setPage(page - 1)}>Previous page</button>
          <span>Page {page + 1}</span>
          <button className="account-button" disabled={saving || !data.hasNext} onClick={() => setPage(page + 1)}>Next page</button>
        </div>}
      </>)}
  </AdminPage>;
}

export function ReviewCard({ review, reasons, disabled, onDecide }: {
  review: FlaggedReview; reasons: FlaggedReviewPage['rejectionReasons']; disabled: boolean;
  onDecide: (outcome: ReviewDecision, category: string | null) => void;
}) {
  const [category, setCategory] = useState('');
  const selfReview = review.flags.some(flag => flag.category === 'SELF_REVIEW');
  return <li className="admin-card">
    <header className="admin-card-header">
      <h2>{review.courseCode} — {review.courseName}</h2>
      <div className="my-review-badges"><ReviewRatingBadge rating={review.rating} /><StatusBadge status={review.status} /></div>
    </header>
    <p className="admin-muted">{review.teacherName} · {review.academicTerm}</p>
    <p className="review-text admin-review-text">{review.text}</p>
    <p className="admin-muted">Submitted <time dateTime={review.submittedAt}>{new Date(review.submittedAt).toLocaleString()}</time></p>
    {review.flags.length > 0 && <div className="admin-notice" data-tone={review.status === 'REJECTED' ? 'error' : 'warning'}><h3>Moderation reasons</h3>
      <ul>{review.flags.map(flag => <li key={flag.category}>{flag.message}</li>)}</ul>
    </div>}
    {!selfReview && <div className="admin-decision"><div className="section-search">
      <label htmlFor={`reject-reason-${review.id}`}>Reason for correction or rejection</label>
      <select id={`reject-reason-${review.id}`} value={category} disabled={disabled} onChange={e => setCategory(e.target.value)}>
        <option value="">Select a reason</option>
        {reasons.map(reason => <option key={reason.category} value={reason.category}>{reason.message}</option>)}
      </select>
    </div>
    <div className="admin-actions">
      {review.status !== 'PUBLISHED' &&
        <button className="account-button admin-primary" disabled={disabled} onClick={() => onDecide('PUBLISHED', null)}>Approve and publish</button>}
      {review.status !== 'NEEDS_CORRECTION' &&
        <button className="account-button" disabled={disabled || !category} onClick={() => onDecide('NEEDS_CORRECTION', category)}>Request correction</button>}
      {review.status !== 'REJECTED' &&
        <button className="account-button admin-danger" disabled={disabled || !category} onClick={() => onDecide('REJECTED', category)}>Reject review</button>}
    </div></div>}
  </li>;
}
