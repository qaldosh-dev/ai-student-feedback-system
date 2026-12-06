import EmptyState from '../components/EmptyState';
import LoadingState from '../components/LoadingState';
import TeacherAvatar from '../components/TeacherAvatar';
import { useEffect, useLayoutEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { catalogTermQuery, getCourseDetails } from '../api/catalog';
import type { CourseDetails } from '../api/catalog';
import { catalogFeedbackUrl } from '../api/publicFeedback';
import { browseDestination, readBrowseReturn, readVisibleCount } from './catalogNavigation';
import type { BrowseReturn } from './catalogNavigation';

export default function CourseDetailsPage() {
  const { courseId = '' } = useParams();
  useLayoutEffect(() => { window.scrollTo(0, 0); }, [courseId]);
  return <Details key={courseId} courseId={courseId} />;
}

function Details({ courseId }: { courseId: string }) {
  const { search, state } = useLocation();
  const term = new URLSearchParams(search).get('term') ?? new URLSearchParams(state?.browseReturn?.search).get('term') ?? '';
  const browseReturn = readBrowseReturn(state?.browseReturn);
  const fromTeacher = state?.fromTeacher;
  const teacherOrigin = Number.isSafeInteger(fromTeacher?.id) && fromTeacher.id > 0
    && typeof fromTeacher.name === 'string' && fromTeacher.name.trim() ? fromTeacher : null;
  const [course, setCourse] = useState<CourseDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(''); setCourse(null);
    getCourseDetails(courseId, controller.signal, term)
      .then(result => { if (!controller.signal.aborted) setCourse(result); })
      .catch(() => { if (!controller.signal.aborted) setError('Could not load course details. Please try again.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [courseId, attempt, term]);

  return <main id="main" className="container role-area">
    <Link className="student-back-link" to={teacherOrigin ? `/teachers/${teacherOrigin.id}${catalogTermQuery(term)}` : browseDestination(browseReturn, '#courses')}
      state={teacherOrigin ? { browseReturn, visibleCourses: readVisibleCount(state?.visibleCourses) } : { browseReturn }}>
      <span aria-hidden="true">←</span> {teacherOrigin ? `Back to ${teacherOrigin.name}` : 'Back to Browse'}
    </Link>
    <h1>Course Details</h1>
    <CourseDetailsContent course={course} browseReturn={browseReturn} term={term} initialVisible={readVisibleCount(state?.visibleTeachers)}
      loading={loading} error={error} onRetry={() => setAttempt(value => value + 1)} />
  </main>;
}

export function CourseDetailsContent({ course, browseReturn, initialVisible, loading, error, onRetry, term = '' }: {
  course: CourseDetails | null; browseReturn?: BrowseReturn; initialVisible?: number; loading: boolean; error: string; onRetry: () => void; term?: string;
}) {
  if (loading) return <LoadingState label="Loading course details…" />;
  if (error) return <div className="state-message error-message" role="alert"><p>{error}</p><button type="button" onClick={onRetry}>Retry</button></div>;
  if (!course) return <p className="state-message">Course not found.</p>;
  return <>
    <header className="verified-course-heading course-details-heading">
      <span className="course-code">{course.courseCode}</span>
      <h2>{course.courseName}</h2>
    </header>
    <CourseTeacherList course={course} browseReturn={browseReturn} initialVisible={initialVisible} term={term} />
  </>;
}

const TEACHERS_PER_BATCH = 4;

function CourseTeacherList({ course, browseReturn, initialVisible, term }: {
  course: CourseDetails; browseReturn?: BrowseReturn; initialVisible?: number; term: string;
}) {
  const [limit, setLimit] = useState(initialVisible ?? TEACHERS_PER_BATCH);
  const total = course.teacherOfferings.length;
  const visibleTeachers = Math.min(limit, total);
  return <section className="course-details-teachers" aria-labelledby="course-teachers-title">
    <h2 id="course-teachers-title">Teachers teaching this course</h2>
    {course.teacherOfferings.length === 0 ? <EmptyState title="No teachers are currently listed for this course." description="Check the public catalog again later." /> :
      <ul className="schedule-list">
        {course.teacherOfferings.slice(0, visibleTeachers).map(teacher => <li key={JSON.stringify([teacher.teacherId, teacher.academicTerm])}
          className="course-card schedule-card course-details-teacher">
          <div className="course-details-teacher-heading">
            <TeacherAvatar name={teacher.teacherName} />
            <div>
              <h3>{teacher.teacherName}</h3>
              <p className="profile-course-term"><strong>Academic Term:</strong> <span>{teacher.academicTerm}</span></p>
            </div>
            {typeof teacher.publishedReviewCount === 'number' && <span className={`course-teacher-rating${teacher.publishedReviewCount > 0 ? ' has-feedback' : ''}`}
              title="Average rating from published reviews of this teacher for this course across all terms">
              {teacher.publishedReviewCount === 0 ? 'No published reviews' : <>
                {teacher.averageRating != null && <strong><span aria-hidden="true">★ </span>{teacher.averageRating.toFixed(1)} / 5</strong>}
                <span>{teacher.publishedReviewCount} {teacher.publishedReviewCount === 1 ? 'review' : 'reviews'}</span>
              </>}
            </span>}
          </div>
          <div className="student-card-actions">
            <Link className="student-link-button" to={`/teachers/${teacher.teacherId}${catalogTermQuery(term)}`} state={{ browseReturn }}>View Teacher Profile</Link>
            <Link className={`student-link-button${teacher.publishedReviewCount === 0 ? '' : ' profile-feedback-link'}`}
              to={catalogFeedbackUrl(teacher.teacherId, course.courseId, teacher.academicTerm)}
              state={{ browseReturn, feedbackOrigin: 'course', visibleTeachers }}>View Feedback</Link>
          </div>
        </li>)}
      </ul>}
    {total > TEACHERS_PER_BATCH && <div className="teacher-profile-course-controls">
      <p className="student-meta" role="status">Showing {visibleTeachers} of {total} entries</p>
      {visibleTeachers < total && <button type="button" onClick={() => setLimit(visibleTeachers + TEACHERS_PER_BATCH)}>Show more teachers</button>}
    </div>}
  </section>;
}
