import EmptyState from '../components/EmptyState';
import DevOpsDemoFeedback from '../components/DevOpsDemoFeedback';
import LoadingState from '../components/LoadingState';
import PublishedReviewCard from '../components/PublishedReviewCard';
import FeedbackContextLinks from '../components/FeedbackContextLinks';
import { useEffect, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router';
import { getCatalogFeedback, getPublicFeedback, publicFeedbackUrl } from '../api/publicFeedback';
import type { PublicFeedback } from '../api/publicFeedback';
import { browseDestination, readBrowseReturn, readVisibleCount } from './catalogNavigation';
import type { BrowseReturn } from './catalogNavigation';

export default function PublicFeedbackPage() {
  const { teacherId = '', courseId = '' } = useParams();
  const [query] = useSearchParams();
  const term = query.get('term');
  const offeringId = query.get('offering');
  const catalogTerm = term === null && offeringId === null ? query.get('catalogTerm') : null;
  return <Feedback key={JSON.stringify([teacherId, courseId, term, offeringId, catalogTerm])}
    teacherId={teacherId} courseId={courseId} term={term} offeringId={offeringId} catalogTerm={catalogTerm} />;
}

function Feedback({ teacherId, courseId, term, offeringId, catalogTerm }: {
  teacherId: string; courseId: string; term: string | null; offeringId: string | null; catalogTerm: string | null;
}) {
  const { state } = useLocation();
  const browseReturn = readBrowseReturn(state?.browseReturn);
  const origin = state?.feedbackOrigin === 'teacher' || state?.feedbackOrigin === 'course'
    ? state.feedbackOrigin : undefined;
  const visibleCourses = readVisibleCount(state?.visibleCourses);
  const visibleTeachers = readVisibleCount(state?.visibleTeachers);
  const [data, setData] = useState<PublicFeedback | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setData(null); setError('');
    const request = catalogTerm === null
      ? getPublicFeedback(teacherId, courseId, term, offeringId, controller.signal)
      : getCatalogFeedback(teacherId, courseId, catalogTerm, controller.signal);
    request
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(() => { if (!controller.signal.aborted) setError('Could not load published feedback. Please try again.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [teacherId, courseId, term, offeringId, catalogTerm, attempt]);
  return <main id="main" className="container role-area">
    <div className="student-card-actions">
      {origin === 'teacher' && <Link className="student-back-link" to={`/teachers/${teacherId}`}
        state={{ browseReturn, visibleCourses }}><span aria-hidden="true">←</span> Back to Teacher Profile</Link>}
      {origin === 'course' && <Link className="student-back-link" to={`/courses/${courseId}`}
        state={{ browseReturn, visibleTeachers }}><span aria-hidden="true">←</span> Back to Course Details</Link>}
      <Link className="student-back-link" to={browseDestination(browseReturn, origin === 'course' ? '#courses' : '#teachers')} state={{ browseReturn }}>Back to Browse</Link>
    </div>
    <h1>Published Feedback</h1>
    <PublicFeedbackContent data={data} browseReturn={browseReturn} feedbackOrigin={origin}
      visibleCourses={visibleCourses} visibleTeachers={visibleTeachers} loading={loading} error={error}
      onRetry={() => { setLoading(true); setData(null); setAttempt(value => value + 1); }} />
  </main>;
}

export function PublicFeedbackContent({ data, browseReturn, feedbackOrigin, visibleCourses, visibleTeachers, loading, error, onRetry }: {
  data: PublicFeedback | null; browseReturn?: BrowseReturn; feedbackOrigin?: 'teacher' | 'course';
  visibleCourses?: number; visibleTeachers?: number; loading: boolean; error: string; onRetry: () => void;
}) {
  if (loading) return <LoadingState label="Loading published feedback…" />;
  if (error) return <div className="state-message error-message" role="alert"><p>{error}</p><button onClick={onRetry}>Retry</button></div>;
  if (!data) return <p className="state-message">Feedback selection not found.</p>;
  return <>
    <FeedbackContextLinks context={data} browseReturn={browseReturn} visibleCourses={visibleCourses} visibleTeachers={visibleTeachers} />
    <DevOpsDemoFeedback teacherName={data.teacherName} courseCode={data.courseCode} />
    <Link className="student-link-button public-feedback-primary" to={`/teachers/${data.teacherId}/courses/${data.courseId}/ratings/history`}
      state={{ browseReturn, feedbackOrigin, visibleCourses, visibleTeachers }}>
      <span aria-hidden="true">☆</span> Previous Ratings
    </Link>
    {data.availableTargets.length > 0 && <nav className="public-feedback-terms" aria-label="Academic term selection">
      <p>Choose an academic term:</p>
      <ul>
        {data.availableTargets.map(target => {
          const hasSeveralOfferings = data.availableTargets.filter(item => item.academicTerm === target.academicTerm).length > 1;
          const isSelected = target.courseOfferingId === data.courseOfferingId && target.academicTerm === data.academicTerm;
          return <li key={JSON.stringify([target.courseOfferingId, target.academicTerm])}>
            <Link className="student-link-button" to={publicFeedbackUrl(data.teacherId, data.courseId, target.academicTerm, target.courseOfferingId)}
              state={{ browseReturn, feedbackOrigin, visibleCourses, visibleTeachers }}
              aria-current={isSelected ? 'page' : undefined}>
              {isSelected && <span aria-hidden="true">✓</span>}
              {target.academicTerm}{hasSeveralOfferings ? ` — Course offering ${target.courseOfferingId}` : ''}
            </Link>
          </li>;
        })}
      </ul>
    </nav>}
    {data.courseOfferingId === null ? (
      data.availableTargets.length > 0
        ? <p className="state-message">Choose a term and, if listed separately, a course offering to read its feedback.</p>
        : <EmptyState title="No published feedback yet for this course." description="Check back later for published feedback." />
    ) : <>
      <p className="public-feedback-current-term"><strong>Academic Term:</strong> {data.academicTerm}</p>
      {data.feedback.length === 0 ? <EmptyState title="No published feedback yet for this course and term." description="Try another available term or check again later." /> :
        <ul className="schedule-list">
          {data.feedback.map((feedback, index) => <PublishedReviewCard key={index} {...feedback} />)}
        </ul>}
    </>}
  </>;
}
