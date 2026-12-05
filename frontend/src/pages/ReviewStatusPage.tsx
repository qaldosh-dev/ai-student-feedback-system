import LoadingState from '../components/LoadingState';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useParams, useSearchParams } from 'react-router';
import { AccountSessionExpired } from '../api/auth';
import { getReviewStatus } from '../api/reviews';
import type { ReviewStatusResponse } from '../api/reviews';
import { useAuth } from '../auth/AuthContext';
import PublishedReviewEditor from '../components/PublishedReviewEditor';
import ReviewCorrectionEditor from '../components/ReviewCorrectionEditor';
import { ReviewModerationMessage } from '../components/ReviewModerationStatus';
import ReviewModerationRetry from '../components/ReviewModerationRetry';
import ReviewRatingBadge from '../components/ReviewRatingBadge';
import StatusBadge from '../components/StatusBadge';
import StudentBackLink from '../components/StudentBackLink';

export default function ReviewStatusPage() {
  const { reviewId = '' } = useParams();
  const { currentUser } = useAuth();
  return <ReviewStatus key={`${currentUser?.id}:${reviewId}`} reviewId={reviewId} />;
}

function ReviewStatus({ reviewId }: { reviewId: string }) {
  const { expireSession } = useAuth();
  const { state } = useLocation();
  const [search] = useSearchParams();
  const [data, setData] = useState<ReviewStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const editRequest = search.getAll('edit');
  const startEditing = attempt === 0 && editRequest.length === 1 && editRequest[0] === '1';

  useLayoutEffect(() => { window.scrollTo(0, 0); }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(''); setData(null);
    if (!/^[1-9]\d*$/.test(reviewId)) {
      setLoading(false);
      return () => controller.abort();
    }
    getReviewStatus(reviewId, controller.signal)
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(failure => {
        if (controller.signal.aborted) return;
        if (failure instanceof AccountSessionExpired) expireSession();
        else setError('Could not load review status. Please try again.');
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [reviewId, attempt, expireSession]);

  return <main id="main" className="container role-area student-page">
    <StudentBackLink to="/student/reviews">Back to My Reviews</StudentBackLink>
    <h1>Review Details</h1>
    <ReviewStatusContent data={data} loading={loading} error={error} onSessionExpired={expireSession}
      onUpdated={setData} justSubmitted={state?.reviewSubmitted === true} startEditing={startEditing}
      onRetry={() => { setLoading(true); setData(null); setAttempt(value => value + 1); }} />
  </main>;
}

export function ReviewStatusContent({ data, loading, error, onRetry, onSessionExpired, onUpdated, justSubmitted, startEditing = false }: {
  data: ReviewStatusResponse | null; loading: boolean; error: string; onRetry: () => void; onSessionExpired?: () => void;
  onUpdated?: (result: ReviewStatusResponse) => void;
  justSubmitted?: boolean;
  startEditing?: boolean;
}) {
  if (loading) return <LoadingState label="Loading review status…" />;
  if (error) return <div className="state-message error-message" role="alert">
    <p>{error}</p><button type="button" onClick={onRetry}>Retry</button>
  </div>;
  if (!data) return <p className="state-message">Review not found or unavailable.</p>;
  return <section className="state-message area-details review-detail-card" aria-label="Review details" data-status={data.status}>
    {justSubmitted && <p className="review-detail-confirmation" role="status">Your review was submitted successfully.</p>}
    <header className="review-target-heading">
      <div className="verified-course-heading">
        <span className="course-code">{data.courseCode}</span>
        <h2>{data.courseName}</h2>
      </div>
      <div className="my-review-badges">
        <ReviewRatingBadge rating={data.rating} />
        <StatusBadge status={data.status} />
      </div>
    </header>
    {typeof data.text === 'string' && ((data.status === 'PUBLISHED' || data.status === 'SUBMITTED') && onSessionExpired
      ? <PublishedReviewAction key={data.status} reviewId={data.reviewId} rating={data.rating} text={data.text}
        onSaved={onRetry} onSessionExpired={onSessionExpired} startEditing={startEditing} availableAt={data.publishedEditAvailableAt}
        submitted={data.status === 'SUBMITTED'} />
      : <div className="review-detail-feedback-section">
        <h3>Your feedback</h3>
        <p className="review-text review-detail-feedback">{data.text}</p>
      </div>)}
    <div className="review-detail-meta">
      <span><strong>Teacher:</strong> {data.teacherName}</span>
      <span><strong>Academic Term:</strong> {data.academicTerm}</span>
      <span><strong>Submitted:</strong> <time dateTime={data.submittedAt}>{new Date(data.submittedAt).toLocaleString()}</time></span>
    </div>
    <div className="review-detail-moderation" role="group" aria-label="Submission status">
      {data.status === 'PUBLISHED' && <span className="my-review-check" aria-hidden="true">✓</span>}
      <div><ReviewModerationMessage status={data.status} moderationReasons={data.moderationReasons} /></div>
    </div>
    {data.status === 'NEEDS_CORRECTION' && typeof data.text === 'string' && <div className="review-detail-action">
      <ReviewCorrectionEditor key={`${data.reviewId}:${data.moderatedAt}`}
        reviewId={data.reviewId} initialRating={data.rating} initialText={data.text}
        attemptsRemaining={data.correctionAttemptsRemaining} availableAt={data.correctionsAvailableAt}
        onSaved={onRetry} onSessionExpired={onSessionExpired} />
    </div>}
    {data.status === 'SUBMITTED' && <div className="review-detail-retry">
      <ReviewModerationRetry key={`${data.reviewId}:${data.retryAfterSeconds}:${data.retryModerationAvailable}`}
        review={data} onUpdated={onUpdated ?? onRetry} onRefresh={onRetry} onSessionExpired={onSessionExpired} />
    </div>}
  </section>;
}

function PublishedReviewAction({ reviewId, rating, text, onSaved, onSessionExpired, startEditing, availableAt, submitted }: {
  reviewId: number; rating: number; text: string; onSaved: () => void; onSessionExpired: () => void;
  startEditing: boolean; availableAt?: string | null; submitted: boolean;
}) {
  const [editing, setEditing] = useState(startEditing);
  const editButton = useRef<HTMLButtonElement>(null);
  const restoreEditFocus = useRef(false);
  useEffect(() => {
    if (!editing && restoreEditFocus.current) {
      restoreEditFocus.current = false;
      editButton.current?.focus();
    }
  }, [editing]);
  return <div className="review-detail-feedback-section">
    <div className="review-detail-feedback-heading">
      <h3>{editing ? 'Edit your review' : 'Your feedback'}</h3>
      <button ref={editButton} type="button" className="account-button review-detail-primary" hidden={editing}
        onClick={() => setEditing(true)}>Edit Review</button>
    </div>
    {editing
      ? <PublishedReviewEditor reviewId={reviewId} initialRating={rating} initialText={text} focusFeedback availableAt={availableAt}
        onSaved={onSaved} onCancel={() => { restoreEditFocus.current = true; setEditing(false); }}
        onSessionExpired={onSessionExpired} submitted={submitted} />
      : <p className="review-text review-detail-feedback">{text}</p>}
  </div>;
}
