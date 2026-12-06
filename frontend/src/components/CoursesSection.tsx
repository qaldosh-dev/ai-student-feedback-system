import EmptyState from './EmptyState';
import type { ReactNode } from 'react';
import LoadingState from './LoadingState';
import { CatalogFilterBar, CatalogSearchField } from './CatalogFilterBar';
import type { Course, CourseSort } from '../api/catalog';
import { catalogTermQuery } from '../api/catalog';
import type { RelationshipContext } from '../pages/relationshipHighlights';
import type { BrowseReturn } from '../pages/catalogNavigation';
import { catalogCardId } from '../pages/catalogNavigation';
import VerifiedRelationships from './VerifiedRelationships';
import { Link } from 'react-router';

interface CoursesSectionProps {
  courses: Course[];
  browseReturn?: BrowseReturn;
  onOpenCard?: (target: BrowseReturn) => void;
  total?: number;
  relationships?: Map<number, RelationshipContext[]>;
  loading: boolean;
  error: boolean;
  showEmpty?: boolean;
  resultStatus?: ReactNode;
  scheduleFilter?: ReactNode;
  query: string;
  teacherQuery?: string;
  onTeacherQueryChange?: (query: string) => void;
  sort?: CourseSort;
  onSortChange?: (sort: CourseSort) => void;
  hasActiveSearch: boolean;
  onQueryChange: (query: string) => void;
  onRetry: () => void;
}

export default function CoursesSection({ courses, browseReturn, onOpenCard, total = courses.length, relationships,
  loading, error, showEmpty = true, resultStatus, scheduleFilter, query, teacherQuery = '', onTeacherQueryChange,
  sort = 'DEFAULT', onSortChange, hasActiveSearch, onQueryChange, onRetry }: CoursesSectionProps) {
  return (
    <section id="courses" className="catalog-section" aria-labelledby="courses-title">
      <div className="section-heading">
        <div>
          <h2 id="courses-title">Courses</h2>
          <p>Get to know the subjects in the catalog.</p>
        </div>
        {!loading && !error && <span className="count">{total} {total === 1 ? 'course' : 'courses'}</span>}
      </div>

      <CatalogFilterBar scheduleFilter={scheduleFilter}>
        <CatalogSearchField id="course-search" label="Search courses" placeholder="Course code or name"
          value={query} onChange={onQueryChange} />
        {onTeacherQueryChange && <CatalogSearchField id="course-teacher-filter" label="Filter by teacher"
          placeholder="Teacher name" value={teacherQuery} onChange={onTeacherQueryChange} filter />}
        {onSortChange && <div className="catalog-filter-field catalog-filter-sort">
          <label htmlFor="course-sort">Sort by</label>
          <select id="course-sort" value={sort} onChange={event => onSortChange(event.target.value as CourseSort)}>
            <option value="DEFAULT">Default</option>
            <option value="REVIEW_COUNT_DESC">Most reviewed</option>
            <option value="RECENTLY_REVIEWED">Recently reviewed</option>
          </select>
        </div>}
      </CatalogFilterBar>

      {resultStatus}
      {loading ? (
        <LoadingState label="Loading courses…" />
      ) : error ? (
        <div className="state-message error-message" role="alert">
          <p>We couldn’t load courses. Please try again.</p>
          <button type="button" onClick={onRetry}>Try again</button>
        </div>
      ) : courses.length === 0 ? (
        showEmpty && <EmptyState title={hasActiveSearch ? 'No courses found.' : 'No courses in the catalog yet.'}
          description={hasActiveSearch ? 'Try another search or filter.' : 'Check back later for catalog updates.'} />
      ) : (
        <ul className="card-grid course-grid">
          {courses.map((course) => {
            const verified = relationships?.get(course.id);
            const target = browseReturn && { ...browseReturn, cardId: course.id };
            const count = course.publishedReviewCount ?? 0;
            return <li id={catalogCardId('#courses', course.id)} key={course.id} className={`course-card${verified ? ' has-verified-relationship' : ''}`}>
              <div className="catalog-card-main">
                <div className="catalog-course-meta">
                  <span className="course-code">{course.code}</span>
                  <span className={`catalog-course-review-count${count ? ' has-feedback' : ''}`}>
                    {count ? `${count} ${count === 1 ? 'review' : 'reviews'}` : 'No reviews yet'}
                  </span>
                </div>
                <h3>{course.name}</h3>
                <Link to={`/courses/${course.id}${catalogTermQuery(new URLSearchParams(target?.search).get('term') ?? '')}`} state={{ browseReturn: target }} className="leave-review-link"
                  onClick={() => { if (target) onOpenCard?.(target); }}>View Course</Link>
              </div>
              <VerifiedRelationships relationships={verified} title={`${course.code} — ${course.name}`} />
            </li>;
          })}
        </ul>
      )}
    </section>
  );
}
