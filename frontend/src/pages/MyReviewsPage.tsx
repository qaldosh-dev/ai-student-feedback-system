import EmptyState from '../components/EmptyState';
import reviewsIllustration from '../assets/reviews-empty.webp';
import LoadingState from '../components/LoadingState';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { AccountSessionExpired } from '../api/auth';
import { getOwnReviews } from '../api/reviews';
import type { OwnReview } from '../api/reviews';
import { useAuth } from '../auth/AuthContext';
import PublishedReviewEditor from '../components/PublishedReviewEditor';
import ReviewRatingBadge from '../components/ReviewRatingBadge';
import { ManualReviewNotice } from '../components/ReviewModerationStatus';
import StatusBadge from '../components/StatusBadge';
import StudentBackLink from '../components/StudentBackLink';
import { requestedReviewEdit, reviewAction } from './reviewAction';

export default function MyReviewsPage() {
  const { currentUser } = useAuth();
  const [query] = useSearchParams();
  return <MyReviews key={`${currentUser?.id}:${query.toString()}`} search={query.toString()} />;
}

function MyReviews({ search }: { search: string }) {
  const { expireSession } = useAuth();
  const [reviews, setReviews] = useState<OwnReview[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState<number | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    getOwnReviews(controller.signal)
      .then(result => {
        if (!controller.signal.aborted) {
          setReviews(result);
          if (attempt === 0) setEditing(requestedReviewEdit(result, search));
        }
      })
      .catch(failure => {
        if (controller.signal.aborted) return;
        if (failure instanceof AccountSessionExpired) expireSession();
        else setError('Could not load your reviews. Please try again.');
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [attempt, expireSession, search]);

  function refresh() { setEditing(null); setLoading(true); setAttempt(value => value + 1); }
  return <main id="main" className="container role-area student-page">
    <StudentBackLink />
    <h1>My Reviews</h1>
    <MyReviewsContent reviews={reviews} loading={loading} error={error} editing={editing}
      onCancel={() => setEditing(null)} onRefresh={refresh} onSessionExpired={expireSession} />
  </main>;
}

export function MyReviewsContent({ reviews, loading, error, editing, onCancel, onRefresh, onSessionExpired }: {
  reviews: OwnReview[]; loading: boolean; error: string; editing: number | null;
  onCancel: () => void; onRefresh: () => void; onSessionExpired: () => void;
}) {
  return <>
    {loading && <LoadingState label="Loading your reviews…" />}
    {error && <p role="alert">{error} Previously loaded reviews may be out of date.</p>}
    <button type="button" disabled={loading || editing !== null} onClick={onRefresh}>Refresh reviews</button>
    {!loading && !error && reviews.length === 0 && <EmptyState title="No reviews yet."
      description="Write your first review for a verified course. You’ll see it and its moderation status here."
      action={{ to: '/student/reviews/new', label: 'Review a Course' }}
      illustration={{ src: reviewsIllustration }} />}
    <ul className="schedule-list my-reviews-list">
      {reviews.map(review => {
        const published = review.status === 'PUBLISHED';
        const needsCorrection = review.status === 'NEEDS_CORRECTION';
        const action = published
          ? { label: 'View Review', href: `/student/reviews/${review.reviewId}/status` }
          : reviewAction(review);
        const issueCount = review.moderationReasons.length;
        const selfReview = review.status === 'REJECTED' && review.moderationReasons.some(reason => reason.category === 'SELF_REVIEW');
        const actionsAvailable = !loading && !error;
        return <li key={review.reviewId} className="state-message schedule-card my-review-card" data-status={review.status}>
          <header className="my-review-heading">
            <h2>{review.courseCode} — {review.courseName}</h2>
            <div className="my-review-badges">
              <ReviewRatingBadge rating={review.rating} />
              <StatusBadge status={review.status} />
            </div>
          </header>
          <div className="my-review-meta">
            <span><strong>Teacher:</strong> {review.teacherName}</span>
            <span><strong>Academic Term:</strong> {review.academicTerm}</span>
          </div>
          <blockquote className="my-review-quote" aria-label="Your feedback">
            <p className="my-review-preview">{reviewPreview(review.text)}</p>
          </blockquote>
          <ManualReviewNotice status={review.status} />
          {selfReview && <p className="my-review-issue-count">Conflict of interest · Review of your own teaching</p>}
          {published && actionsAvailable && editing === review.reviewId &&
            <PublishedReviewEditor reviewId={review.reviewId} initialRating={review.rating} initialText={review.text}
              availableAt={review.publishedEditAvailableAt} onSaved={onRefresh} onCancel={onCancel} onSessionExpired={onSessionExpired} />}
          {(published || actionsAvailable || (needsCorrection && issueCount > 0)) &&
            <div className="my-review-actions">
              {(published || actionsAvailable) &&
                <Link className="student-link-button" to={action.href}>{action.label}</Link>}
              {actionsAvailable && review.status === 'SUBMITTED' &&
                <Link className="student-link-button" to={`/student/reviews/${review.reviewId}/status?edit=1`}>Edit Review</Link>}
              {needsCorrection && issueCount > 0 &&
                <span className="my-review-issue-count">{issueCount} {issueCount === 1 ? 'issue' : 'issues'} to fix</span>}
            </div>
          }
        </li>;
      })}
    </ul>
  </>;
}

function reviewPreview(text: string) {
  const characters = Array.from(text.trim().replace(/\s+/g, ' '));
  return characters.length > 140 ? characters.slice(0, 140).join('').trimEnd() + '…' : characters.join('');
}
