import { Link } from 'react-router';
import type { PublicFeedback } from '../api/publicFeedback';
import type { BrowseReturn } from '../pages/catalogNavigation';
import TeacherAvatar from './TeacherAvatar';

export default function FeedbackContextLinks({ context, browseReturn, visibleCourses, visibleTeachers }: {
  context: Pick<PublicFeedback, 'teacherId' | 'teacherName' | 'courseId' | 'courseCode' | 'courseName'>;
  browseReturn?: BrowseReturn;
  visibleCourses?: number;
  visibleTeachers?: number;
}) {
  return <div className="public-feedback-context">
    <Link className="state-message public-feedback-context-link" to={`/teachers/${context.teacherId}`}
      state={{ browseReturn, visibleCourses }}>
      <TeacherAvatar name={context.teacherName} />
      <span><strong>{context.teacherName}</strong><span>View teacher profile</span></span>
    </Link>
    <Link className="state-message public-feedback-context-link" to={`/courses/${context.courseId}`}
      state={{ browseReturn, visibleTeachers }}>
      <span className="course-code">{context.courseCode}</span>
      <span><strong>{context.courseName}</strong><span>View course details</span></span>
    </Link>
  </div>;
}
