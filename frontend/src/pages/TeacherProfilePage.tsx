import EmptyState from '../components/EmptyState';
import LoadingState from '../components/LoadingState';
import { useEffect, useLayoutEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { catalogTermQuery, getTeacherProfile } from '../api/catalog';
import type { TeacherProfile } from '../api/catalog';
import { catalogFeedbackUrl } from '../api/publicFeedback';
import OverallRatingStats from '../components/OverallRatingStats';
import TeacherAvatar from '../components/TeacherAvatar';
import { browseDestination, readBrowseReturn, readVisibleCount } from './catalogNavigation';
import type { BrowseReturn } from './catalogNavigation';

export default function TeacherProfilePage() {
  const { teacherId = '' } = useParams();
  useLayoutEffect(() => { window.scrollTo(0, 0); }, [teacherId]);
  return <Profile key={teacherId} teacherId={teacherId} />;
}

function Profile({ teacherId }: { teacherId: string }) {
  const { search, state } = useLocation();
  const term = new URLSearchParams(search).get('term') ?? new URLSearchParams(state?.browseReturn?.search).get('term') ?? '';
  const browseReturn = readBrowseReturn(state?.browseReturn);
  const [profile, setProfile] = useState<TeacherProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(''); setProfile(null);
    getTeacherProfile(teacherId, controller.signal, term)
      .then(result => { if (!controller.signal.aborted) setProfile(result); })
      .catch(() => { if (!controller.signal.aborted) setError('Could not load teacher profile. Please try again.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [teacherId, attempt, term]);

  return <main id="main" className="container role-area">
    <Link className="student-back-link" to={browseDestination(browseReturn)} state={{ browseReturn }}><span aria-hidden="true">←</span> Back to Browse</Link>
    <h1>Teacher Profile</h1>
    <TeacherProfileContent profile={profile} browseReturn={browseReturn} term={term} initialVisible={readVisibleCount(state?.visibleCourses)}
      loading={loading} error={error} onRetry={() => setAttempt(value => value + 1)} />
  </main>;
}

export function TeacherProfileContent({ profile, browseReturn, initialVisible, loading, error, onRetry, term = '' }: {
  profile: TeacherProfile | null; browseReturn?: BrowseReturn; initialVisible?: number; loading: boolean; error: string; onRetry: () => void; term?: string;
}) {
  if (loading) return <LoadingState label="Loading teacher profile…" />;
  if (error) return <div className="state-message error-message" role="alert"><p>{error}</p><button type="button" onClick={onRetry}>Retry</button></div>;
  if (!profile) return <p className="state-message">Teacher not found.</p>;
  return <div className="teacher-profile-layout">
    <header className="state-message teacher-profile-identity">
      <TeacherAvatar name={profile.name} />
      <div>
        <h2>{profile.name}</h2>
        {profile.department?.trim() && <p>{profile.department}</p>}
      </div>
    </header>
    <OverallRatingStats key={profile.id} teacherId={profile.id} />
    <TeacherProfileCourses profile={profile} browseReturn={browseReturn} initialVisible={initialVisible} term={term} />
  </div>;
}

const COURSES_PER_BATCH = 4;

function TeacherProfileCourses({ profile, browseReturn, initialVisible, term }: {
  profile: TeacherProfile; browseReturn?: BrowseReturn; initialVisible?: number; term: string;
}) {
  const [limit, setLimit] = useState(initialVisible ?? COURSES_PER_BATCH);
  const total = profile.courseOfferings.length;
  const visible = Math.min(limit, total);
  return <section className="teacher-profile-courses" aria-labelledby="profile-courses-title">
      {profile.name === 'Lyazzat Atymtayeva' && <DemoReviews />}
      <h2 id="profile-courses-title">Courses taught</h2>
      {profile.courseOfferings.length === 0 ? <EmptyState title="No courses listed for this teacher yet." description="Check the public catalog again later." /> :
        <ul className="schedule-list">
          {profile.courseOfferings.slice(0, visible).map(course => <li key={JSON.stringify([course.courseId, course.academicTerm])} className="course-card schedule-card profile-course-card">
            <div className="profile-course-heading">
              <div className="verified-course-heading">
                <span className="course-code">{course.courseCode}</span>
                <h3>{course.courseName}</h3>
              </div>
              {typeof course.publishedReviewCount === 'number' && <span className={`count${course.publishedReviewCount > 0 ? ' has-feedback' : ''}`} title="Published reviews across all terms for this course">
                {course.publishedReviewCount === 0 ? 'No published reviews' :
                  `${course.publishedReviewCount} published ${course.publishedReviewCount === 1 ? 'review' : 'reviews'}`}
              </span>}
            </div>
            <p className="profile-course-term"><strong>Academic Term:</strong> <span>{course.academicTerm}</span></p>
            <div className="student-card-actions">
              <Link className="student-link-button" to={`/courses/${course.courseId}${catalogTermQuery(term)}`}
                state={{ browseReturn, visibleCourses: visible, fromTeacher: { id: profile.id, name: profile.name } }}>View Course</Link>
              <Link className="student-link-button profile-feedback-link" to={catalogFeedbackUrl(profile.id, course.courseId, course.academicTerm)}
                state={{ browseReturn, feedbackOrigin: 'teacher', visibleCourses: visible }}>View Feedback</Link>
            </div>
          </li>)}
        </ul>}
      {total > COURSES_PER_BATCH && <div className="teacher-profile-course-controls">
        <p className="student-meta" role="status">Showing {visible} of {total} courses</p>
        {visible < total && <button type="button" onClick={() => setLimit(visible + COURSES_PER_BATCH)}>Show more courses</button>}
      </div>}
    </section>;
}

type DemoGroup = { courseCode: string; feedback: { rating: number; text: string }[] };

function DemoReviews() {
  const [groups, setGroups] = useState<DemoGroup[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/demo/teacher-feedback', { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error();
        return response.json();
      })
      .then(setGroups)
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, []);
  if (failed) return <p role="alert">Demo reviews unavailable. Reload to try again.</p>;
  if (!groups.length) return null;
  return <section className="state-message" style={{ marginBottom: '1.25rem' }} aria-label="Demo reviews">
    <h2>{groups.reduce((sum, group) => sum + group.feedback.length, 0)} demo reviews</h2>
    <p>Fictional examples for Teacher Analytics. These do not affect the public rating.</p>
    {groups.map(group => <details key={group.courseCode} style={{ marginTop: '0.75rem' }}>
      <summary style={{ cursor: 'pointer' }}><strong>{group.courseCode} · {group.feedback.length} demo reviews</strong></summary>
      <ul className="schedule-list">
        {group.feedback.map((item, index) => <li key={index} className="course-card schedule-card">
          <strong>Demo · {item.rating}/5</strong>
          <p>{item.text}</p>
        </li>)}
      </ul>
    </details>)}
  </section>;
}
