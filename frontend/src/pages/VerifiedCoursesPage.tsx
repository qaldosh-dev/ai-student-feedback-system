import EmptyState from '../components/EmptyState';
import verifiedCoursesIllustration from '../assets/verified-courses-empty.webp';
import LoadingState from '../components/LoadingState';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { AccountSessionExpired } from '../api/auth';
import { listReviewEligibilities, listVerifiedCourses } from '../api/scheduleUploads';
import type { ReviewEligibility, VerifiedCourse } from '../api/scheduleUploads';
import { getOwnReviews } from '../api/reviews';
import type { OwnReview } from '../api/reviews';
import { useAuth } from '../auth/AuthContext';
import { groupVerifiedCourses } from './verifiedCourseGroups';
import { reviewTargetQuery } from './reviewTargetQuery';
import { existingReview, reviewAction } from './reviewAction';
import StudentBackLink from '../components/StudentBackLink';
import StatusBadge from '../components/StatusBadge';

export default function VerifiedCoursesPage() {
  const { currentUser } = useAuth();
  return <VerifiedCourses key={currentUser?.id} />;
}

function VerifiedCourses() {
  const { expireSession } = useAuth();
  const [rows, setRows] = useState<VerifiedCourse[]>([]);
  const [eligible, setEligible] = useState<ReviewEligibility[]>([]);
  const [reviews, setReviews] = useState<OwnReview[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(''); setRows([]);
    // The verified-courses request saves newly matched entries before eligibility can read them.
    const verification = listVerifiedCourses(controller.signal).then(async courses => {
      controller.signal.throwIfAborted();
      const targets = await listReviewEligibilities(controller.signal);
      return { courses, targets };
    });
    Promise.all([verification, getOwnReviews(controller.signal)])
      .then(([{ courses, targets }, history]) => {
        if (controller.signal.aborted) return;
        setRows(courses);
        setEligible(targets);
        setReviews(history);
      })
      .catch(failure => {
        if (controller.signal.aborted) return;
        if (failure instanceof AccountSessionExpired) expireSession();
        else setError(failure instanceof Error ? failure.message : 'Could not load verified courses.');
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [attempt, expireSession]);

  return <main id="main" className="container role-area student-page">
    <StudentBackLink />
    <h1>Verified Courses</h1>
    <p>These schedule entries match a course and teacher relationship in the catalog.
      Academic term and group come from your schedule; the catalog does not independently confirm enrollment.</p>
    {loading ? <LoadingState label="Loading verified courses…" /> : error ? <div className="state-message error-message" role="alert">
      <p>{error}</p><button onClick={() => setAttempt(value => value + 1)}>Retry</button>
    </div> : <VerifiedCourseCards rows={rows} eligible={eligible} reviews={reviews} />}
  </main>;
}

export function VerifiedCourseCards({ rows, eligible, reviews }: {
  rows: readonly VerifiedCourse[]; eligible: readonly ReviewEligibility[]; reviews: OwnReview[];
}) {
  const courses = groupVerifiedCourses(rows);
  return courses.length === 0 ? <EmptyState title="No verified courses are available yet."
    description="Upload your SDU schedule. Courses that match the catalog will appear here."
    action={{ to: '/student/schedules', label: 'Upload Schedule' }}
    illustration={{ src: verifiedCoursesIllustration, note: 'Choose the Detailed / Full PDF so your schedule includes course and teacher details.' }} /> : <>
      <p className="student-meta">{courses.length} verified {courses.length === 1 ? 'course' : 'courses'}</p>
      <ul className="schedule-list">
        {courses.map(({ key, course: row, uploadIds, groupSections }) => {
          const review = existingReview(reviews, row);
          const action = review && reviewAction(review);
          const canReview = eligible.some(target => target.courseOfferingId === row.courseOfferingId && target.academicTerm === row.academicTerm);
          return <li key={key} className="course-card schedule-card verified-course-card review-target-card" data-status={review?.status}>
            <div className="review-target-heading">
              <header className="verified-course-heading">
                <span className="course-code">{row.courseCode}</span>
                <h2>{row.courseName}</h2>
              </header>
              {review && <StatusBadge status={review.status} />}
            </div>
            <div className="verified-course-body">
              <dl className="verified-course-details">
                <div><dt>Teacher</dt><dd>{row.teacherName}</dd></div>
                <div><dt>Group / Section</dt><dd>{groupSections.filter(Boolean).join(', ') || 'Not recorded'}</dd></div>
                <div><dt>Academic Term</dt><dd>{row.academicTerm}</dd></div>
                <div className="verified-course-source">
                  <dt>Source</dt>
                  <dd>Verified from {uploadIds.length} schedule {uploadIds.length === 1 ? 'upload' : 'uploads'}</dd>
                </div>
              </dl>
              {action ? <Link className="student-link-button review-target-action" to={action.href}
                aria-label={`${action.label} for ${row.courseCode} with ${row.teacherName}, ${row.academicTerm}`}>{action.label}</Link>
                : canReview ? <Link className="leave-review-link review-action-primary" to={`/student/reviews/new?${reviewTargetQuery(row)}`}
                  aria-label={`Leave review for ${row.courseCode} with ${row.teacherName}, ${row.academicTerm}`}>
                  Leave Review
                </Link> : <span className="student-meta">Review unavailable</span>}
            </div>
          </li>;
        })}
      </ul>
    </>;
}
