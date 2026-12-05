import type { ReviewEligibility } from '../api/scheduleUploads';
import type { OwnReview } from '../api/reviews';

export interface RelationshipContext {
  key: string; label: string; term: string; target: ReviewEligibility;
  review?: Pick<OwnReview, 'reviewId' | 'status'>;
}

// Identity comes from the backend's offering + term, never a course/teacher name alone.
export function relationshipHighlights(rows: ReviewEligibility[], roles: readonly string[], reviews: OwnReview[] = []) {
  const teachers = new Map<number, RelationshipContext[]>();
  const courses = new Map<number, RelationshipContext[]>();
  if (!roles.includes('STUDENT')) return { teachers, courses };
  const reviewsByTarget = new Map(reviews.map(review => [
    JSON.stringify([review.courseOfferingId, review.academicTerm]), { reviewId: review.reviewId, status: review.status },
  ]));
  const seen = new Set<string>();
  for (const row of rows) {
    const key = JSON.stringify([row.courseOfferingId, row.academicTerm]);
    if (seen.has(key)) continue;
    seen.add(key);
    const context = { key, term: row.academicTerm, target: row, review: reviewsByTarget.get(key) };
    teachers.set(row.teacherId, [...(teachers.get(row.teacherId) ?? []),
      { ...context, label: `${row.courseCode} — ${row.courseName}` }]);
    courses.set(row.courseId, [...(courses.get(row.courseId) ?? []),
      { ...context, label: row.teacherName }]);
  }
  return { teachers, courses };
}
