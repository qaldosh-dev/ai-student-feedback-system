import LoadingState from '../components/LoadingState';
import teacherFeedbackIllustration from '../assets/teacher-feedback-empty.webp';
import PublishedReviewCard from '../components/PublishedReviewCard';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { AccountSessionExpired } from '../api/auth';
import { getTeacherFeedback } from '../api/teacherFeedback';
import type { TeacherFeedbackGroup } from '../api/teacherFeedback';
import { useAuth } from '../auth/AuthContext';

const REVIEW_BATCH = 5;

export default function TeacherFeedbackPage() {
  const { currentUser } = useAuth();
  return <TeacherFeedback key={`${currentUser?.id}:${currentUser?.linkedTeacher?.id}`} />;
}

function TeacherFeedback() {
  const { expireSession } = useAuth();
  const [groups, setGroups] = useState<TeacherFeedbackGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(''); setGroups([]);
    getTeacherFeedback(controller.signal)
      .then(result => { if (!controller.signal.aborted) setGroups(result); })
      .catch(failure => {
        if (controller.signal.aborted) return;
        if (failure instanceof AccountSessionExpired) expireSession();
        else setError(failure instanceof Error && failure.name !== 'TypeError' && failure.name !== 'TimeoutError'
          ? failure.message : 'Could not load course feedback. Please try again.');
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [attempt, expireSession]);

  return <main id="main" className="container role-area teacher-feedback-page">
    <Link className="student-back-link" to="/teacher"><span aria-hidden="true">←</span> Back to Teacher Area</Link>
    <h1>Course Feedback</h1>
    <TeacherFeedbackContent groups={groups} loading={loading} error={error}
      onRefresh={() => { setLoading(true); setGroups([]); setAttempt(value => value + 1); }} />
  </main>;
}

export function TeacherFeedbackContent({ groups, loading, error, onRefresh }: {
  groups: TeacherFeedbackGroup[]; loading: boolean; error: string; onRefresh: () => void;
}) {
  const [selection, setSelection] = useState({ courseCode: '', term: '' });
  if (loading) return <LoadingState label="Loading course feedback…" />;
  if (error) return <div className="state-message error-message" role="alert">
    <p>{error}</p><button type="button" onClick={onRefresh}>Retry</button>
  </div>;
  if (groups.length === 0) return <section className="state-message empty-state illustrated-empty-state teacher-feedback-empty" aria-labelledby="teacher-feedback-empty-title">
    <img className="empty-state-illustration" src={teacherFeedbackIllustration} alt="" width={320} height={180} />
    <h2 id="teacher-feedback-empty-title">No published feedback yet</h2>
    <p>Student feedback for your courses will appear here after publication.</p>
    <button className="account-button teacher-feedback-refresh" type="button" onClick={onRefresh}>
      <span aria-hidden="true">↻</span> Refresh feedback
    </button>
  </section>;
  const courses = new Map(groups.map(group => [group.courseCode, group.courseName]));
  const courseCode = courses.has(selection.courseCode) ? selection.courseCode : groups[0].courseCode;
  const courseGroups = groups.filter(group => group.courseCode === courseCode);
  const terms = [...new Set(courseGroups.map(group => group.academicTerm))];
  const term = terms.includes(selection.term) ? selection.term : terms[0];
  return <>
    <button className="account-button teacher-feedback-refresh teacher-feedback-toolbar" type="button" onClick={onRefresh}>
      <span aria-hidden="true">↻</span> Refresh feedback
    </button>
    <div className="catalog-filter-bar teacher-analytics-filters" role="group" aria-label="Course feedback selection">
      <div className="catalog-filter-fields">
        <div className="catalog-filter-field catalog-filter-sort">
          <label htmlFor="feedback-course">Course</label>
          <select id="feedback-course" value={courseCode}
            onChange={event => setSelection({ courseCode: event.target.value, term: '' })}>
            {[...courses].map(([code, name]) => <option key={code} value={code}>{code} — {name}</option>)}
          </select>
        </div>
        <div className="catalog-filter-field catalog-filter-sort">
          <label htmlFor="feedback-term">Academic term</label>
          <select id="feedback-term" value={term}
            onChange={event => setSelection({ courseCode, term: event.target.value })}>
            {terms.map(option => <option key={option} value={option}>{option}</option>)}
          </select>
        </div>
      </div>
    </div>
    <ul className="schedule-list teacher-feedback-groups">
      {courseGroups.filter(group => group.academicTerm === term).map(group =>
        <FeedbackGroup key={JSON.stringify([group.courseOfferingId, group.academicTerm])} group={group} />)}
    </ul>
  </>;
}

function FeedbackGroup({ group }: { group: TeacherFeedbackGroup }) {
  const [visible, setVisible] = useState(REVIEW_BATCH);
  const count = group.feedback.length;
  return <li className="teacher-feedback-group">
    <header className="teacher-feedback-course">
      <div className="teacher-feedback-course-main">
        <h2><span className="course-code">{group.courseCode}</span>{group.courseName}</h2>
        <p><strong>Academic term:</strong> {group.academicTerm}</p>
      </div>
      <span className="teacher-feedback-count">{count} published {count === 1 ? 'review' : 'reviews'}</span>
    </header>
    <ul className="schedule-list">
      {group.feedback.slice(0, visible).map((feedback, index) => <PublishedReviewCard key={index} {...feedback} />)}
    </ul>
    {visible < count && <div className="teacher-feedback-more">
      <p role="status">Showing {visible} of {count} reviews</p>
      <button className="account-button" type="button" onClick={() => setVisible(value => value + REVIEW_BATCH)}>
        Show more reviews
      </button>
    </div>}
  </li>;
}
