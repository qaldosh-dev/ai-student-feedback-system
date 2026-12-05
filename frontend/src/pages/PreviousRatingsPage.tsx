import EmptyState from '../components/EmptyState';
import LoadingState from '../components/LoadingState';
import FeedbackContextLinks from '../components/FeedbackContextLinks';
import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { getPreviousRatings } from '../api/previousRatings';
import type { PreviousRatings } from '../api/previousRatings';
import { browseDestination, readBrowseReturn, readVisibleCount } from './catalogNavigation';
import type { BrowseReturn } from './catalogNavigation';

export default function PreviousRatingsPage() {
  const { teacherId = '', courseId = '' } = useParams();
  return <History key={JSON.stringify([teacherId, courseId])} teacherId={teacherId} courseId={courseId} />;
}

function History({ teacherId, courseId }: { teacherId: string; courseId: string }) {
  const { state } = useLocation();
  const browseReturn = readBrowseReturn(state?.browseReturn);
  const feedbackOrigin = state?.feedbackOrigin === 'teacher' || state?.feedbackOrigin === 'course'
    ? state.feedbackOrigin : undefined;
  const visibleCourses = readVisibleCount(state?.visibleCourses);
  const visibleTeachers = readVisibleCount(state?.visibleTeachers);
  const [data, setData] = useState<PreviousRatings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setData(null); setError('');
    getPreviousRatings(teacherId, courseId, controller.signal)
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(() => { if (!controller.signal.aborted) setError('Could not load previous ratings. Please try again.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [teacherId, courseId, attempt]);
  return <main id="main" className="container role-area">
    <Link className="student-back-link" to={browseDestination(browseReturn)} state={{ browseReturn }}>Back to Browse</Link>
    <h1>Previous Ratings</h1>
    <PreviousRatingsContent data={data} browseReturn={browseReturn} feedbackOrigin={feedbackOrigin}
      visibleCourses={visibleCourses} visibleTeachers={visibleTeachers} loading={loading} error={error}
      onRetry={() => { setLoading(true); setData(null); setAttempt(value => value + 1); }} />
  </main>;
}

export function PreviousRatingsContent({ data, browseReturn, feedbackOrigin, visibleCourses, visibleTeachers, loading, error, onRetry }: {
  data: PreviousRatings | null; browseReturn?: BrowseReturn; feedbackOrigin?: 'teacher' | 'course';
  visibleCourses?: number; visibleTeachers?: number; loading: boolean; error: string; onRetry: () => void;
}) {
  if (loading) return <LoadingState label="Loading previous ratings…" />;
  if (error) return <div className="state-message error-message" role="alert"><p>{error}</p><button onClick={onRetry}>Retry</button></div>;
  if (!data) return <p className="state-message">Rating history not found.</p>;
  const separateOfferings = new Set(data.ratings.map(row => row.courseOfferingId)).size > 1;
  return <>
    <FeedbackContextLinks context={data} browseReturn={browseReturn} visibleCourses={visibleCourses} visibleTeachers={visibleTeachers} />
    <Link className="student-link-button public-feedback-primary" to={`/teachers/${data.teacherId}/courses/${data.courseId}/feedback`}
      state={{ browseReturn, feedbackOrigin, visibleCourses, visibleTeachers }}>View Feedback</Link>
    {data.ratings.length === 0 ? <EmptyState title="No published ratings yet." description="Previous ratings will appear after feedback is published." /> : <>
      <p>Terms are shown as recorded, in text order. Separate course offerings are not combined.</p>
      <ul className="schedule-list">
        {data.ratings.map(row => <li key={JSON.stringify([row.courseOfferingId, row.academicTerm])} className="course-card public-feedback-review">
          <div className="previous-rating-heading">
            <h3>{row.academicTerm}</h3>
            <span className="course-teacher-rating has-feedback" role="img" aria-label={`Average rating: ${row.averageRating.toFixed(1)} out of 5`}>
              <strong><span aria-hidden="true">★ </span>{row.averageRating.toFixed(1)} / 5</strong>
            </span>
          </div>
          {separateOfferings && <p className="student-meta">Course offering {row.courseOfferingId}</p>}
          <p className="student-meta">Based on {row.publishedReviewCount} published {row.publishedReviewCount === 1 ? 'review' : 'reviews'}</p>
        </li>)}
      </ul>
    </>}
  </>;
}
