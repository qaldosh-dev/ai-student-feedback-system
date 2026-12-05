import StatusBadge from '../components/StatusBadge';
import EmptyState from '../components/EmptyState';
import reviewsIllustration from '../assets/reviews-empty.webp';
import LoadingState from '../components/LoadingState';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { AccountSessionExpired } from '../api/auth';
import type { CurrentUser } from '../api/auth';
import { listReviewEligibilities } from '../api/scheduleUploads';
import type { ReviewEligibility } from '../api/scheduleUploads';
import { useAuth } from '../auth/AuthContext';
import ReviewDraftEditor from '../components/ReviewDraftEditor';
import StudentBackLink from '../components/StudentBackLink';
import { getOwnReviews } from '../api/reviews';
import type { OwnReview } from '../api/reviews';
import { existingReview, reviewAction } from './reviewAction';
import { reviewTargetQuery } from './reviewTargetQuery';
export { reviewTargetQuery } from './reviewTargetQuery';

export function readReviewRating(search: string): number | null {
  const values = new URLSearchParams(search).getAll('rating');
  return values.length === 1 && /^[1-5]$/.test(values[0]) ? Number(values[0]) : null;
}

export function resolveReviewTarget(rows: ReviewEligibility[], search: string) {
  const query = new URLSearchParams(search);
  // Optional draft input cannot invalidate an otherwise eligible target.
  query.delete('rating');
  if (query.size === 0) return { kind: 'none' } as const;
  const id = query.get('courseOfferingId');
  const term = query.get('academicTerm');
  // The URL expresses intent only. Accept exactly one complete identity, never teacher/course IDs alone.
  if (query.size !== 2 || !id || !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))
      || !term?.trim() || query.getAll('courseOfferingId').length !== 1 || query.getAll('academicTerm').length !== 1)
    return { kind: 'unavailable' } as const;
  const matches = rows.filter(row => row.courseOfferingId === Number(id) && row.academicTerm === term);
  return matches.length === 1 ? { kind: 'selected', target: matches[0] } as const : { kind: 'unavailable' } as const;
}

export default function ReviewTargetPage() {
  const { currentUser } = useAuth();
  const [query, setQuery] = useSearchParams();
  const navigate = useNavigate();
  const search = query.toString();
  const identity = new URLSearchParams(query);
  identity.delete('rating');
  // Recheck changed targets/accounts, but retain keyboard focus when only a star changes.
  return <ReviewTargets key={`${currentUser?.id}:${identity.toString()}`} search={search}
    onSelect={target => setQuery(reviewTargetQuery(target))}
    onSubmitted={reviewId => navigate(`/student/reviews/${reviewId}/status`, {
      replace: true, state: { reviewSubmitted: true },
    })} />;
}

function ReviewTargets({ search, onSelect, onSubmitted }: SelectionProps) {
  const { currentUser, expireSession } = useAuth();
  const [rows, setRows] = useState<ReviewEligibility[]>([]);
  const [reviews, setReviews] = useState<OwnReview[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(''); setRows([]); setReviews([]);
    Promise.all([listReviewEligibilities(controller.signal), getOwnReviews(controller.signal)])
      .then(([targets, history]) => {
        if (controller.signal.aborted) return;
        // Fail closed if an older backend lacks the stable target identity.
        if (history.some(review => !Number.isSafeInteger(review.courseOfferingId) || review.courseOfferingId <= 0))
          throw new Error('Review identity unavailable.');
        setRows(targets); setReviews(history);
      })
      .catch(failure => {
        if (controller.signal.aborted) return;
        if (failure instanceof AccountSessionExpired) { setError('Sign in again to load your review targets.'); expireSession(); }
        else setError('Could not load courses available for review. Please try again.');
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [attempt, expireSession]);

  return <main id="main" className="container role-area student-page">
    <StudentBackLink />
    <h1>Review a Course</h1>
    <p>Choose the course, teacher and academic term for your feedback.</p>
    {loading ? <LoadingState label="Loading available courses…" /> : error ? <div className="state-message error-message" role="alert">
      <p>{error}</p><button type="button" onClick={() => setAttempt(value => value + 1)}>Retry</button>
    </div> : <ReviewTargetSelection rows={rows} reviews={reviews} search={search} onSelect={onSelect} onSubmitted={onSubmitted} account={currentUser} onSessionExpired={expireSession} />}
  </main>;
}

interface SelectionProps {
  search: string;
  onSelect: (target: ReviewEligibility) => void;
  onSubmitted?: (reviewId: number) => void;
  account?: CurrentUser | null;
  onSessionExpired?: () => void;
}

function TargetDetails({ target }: { target: ReviewEligibility }) {
  return <dl className="verified-course-details">
    <div><dt>Teacher</dt><dd>{target.teacherName}</dd></div>
    <div><dt>Group / Section</dt><dd>{target.groupSections.filter(Boolean).join(', ') || 'Not recorded'}</dd></div>
    <div><dt>Academic Term</dt><dd>{target.academicTerm}</dd></div>
  </dl>;
}

function focusSelectedTarget(section: HTMLElement | null) {
  section?.focus({ preventScroll: true });
  section?.scrollIntoView({ block: 'start' });
}

export function ReviewTargetSelection({ rows, reviews, search, onSelect, onSubmitted, account, onSessionExpired }: SelectionProps & { rows: ReviewEligibility[]; reviews: OwnReview[] }) {
  const selection = resolveReviewTarget(rows, search);
  const selectedReview = selection.kind === 'selected' ? existingReview(reviews, selection.target) : undefined;
  const availableTargets = rows.filter(target => !existingReview(reviews, target));
  return <>
    {selection.kind === 'unavailable' && <p className="state-message error-message" role="alert">
      This course is not available for review.
      {availableTargets.length > 0 && ' Choose an available course below.'}
    </p>}
    {selection.kind === 'selected' && <section className="state-message area-details review-target-summary" aria-labelledby="selected-target-title"
      ref={focusSelectedTarget} tabIndex={-1}>
      <header>
        <p className="student-meta">Selected review target</p>
        <div className="verified-course-heading">
          <span className="course-code">{selection.target.courseCode}</span>
          <h2 id="selected-target-title">{selection.target.courseName}</h2>
        </div>
      </header>
      <TargetDetails target={selection.target} />
      {selectedReview ? <ExistingReviewAction review={selectedReview} />
        : <div className="review-target-draft">
          <ReviewDraftEditor key={`${account?.id}:${reviewTargetQuery(selection.target)}`} target={selection.target} urlRating={readReviewRating(search)} onSubmitted={onSubmitted} account={account} onSessionExpired={onSessionExpired} />
        </div>}
    </section>}
    {rows.length === 0 ? <EmptyState title="No verified courses are currently available for review."
      description="Upload your Detailed / Full SDU schedule to see which courses you can review."
      action={{ to: '/student/schedules', label: 'Upload Schedule' }}
      illustration={{ src: reviewsIllustration }} /> : availableTargets.length === 0 ? <EmptyState
      title="You’ve reviewed all available courses"
      description="Open My Reviews to see your feedback and check its status."
      action={{ to: '/student/reviews', label: 'My Reviews' }}
      illustration={{ src: reviewsIllustration }} /> : <>
      <p className="student-meta">{availableTargets.length} available review {availableTargets.length === 1 ? 'target' : 'targets'}</p>
      <ul className="schedule-list">
        {availableTargets.map(target => {
          const selected = selection.kind === 'selected' && selection.target === target;
          const selectLabel = selected ? 'Selected' : 'Leave Review';
          return <li key={reviewTargetQuery(target).toString()}
            className={`course-card schedule-card verified-course-card review-target-card${selected ? ' selected-review-target' : ''}`}>
            <header className="review-target-heading">
              <div className="verified-course-heading">
                <span className="course-code">{target.courseCode}</span>
                <h2>{target.courseName}</h2>
              </div>
            </header>
            <div className="verified-course-body">
              <TargetDetails target={target} />
              <button type="button" className="leave-review-link review-action-primary review-target-action" aria-pressed={selected}
                aria-label={`${selectLabel}: ${target.courseCode}, ${target.teacherName}, ${target.academicTerm}`}
                onClick={() => { if (!selected) onSelect(target); }}>{selectLabel}</button>
            </div>
          </li>;
        })}
      </ul>
    </>}
  </>;
}

function ExistingReviewAction({ review }: { review: OwnReview }) {
  const action = reviewAction(review);
  return <div className="student-card-actions">
    <StatusBadge status={review.status} />
    <Link className="student-link-button" to={action.href}>{action.label}</Link>
  </div>;
}
