import EmptyState from './EmptyState';
import type { ReactNode } from 'react';
import LoadingState from './LoadingState';
import { CatalogFilterBar, CatalogSearchField } from './CatalogFilterBar';
import type { Teacher, TeacherSort } from '../api/catalog';
import { catalogTermQuery } from '../api/catalog';
import type { RelationshipContext } from '../pages/relationshipHighlights';
import { catalogCardId } from '../pages/catalogNavigation';
import type { BrowseReturn } from '../pages/catalogNavigation';
import VerifiedRelationships, { RelationshipReviewLink } from './VerifiedRelationships';
import { Link } from 'react-router';

interface TeachersSectionProps {
  teachers: Teacher[];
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
  courseQuery?: string;
  onCourseQueryChange?: (query: string) => void;
  sort: TeacherSort;
  onSortChange: (sort: TeacherSort) => void;
  hasActiveSearch: boolean;
  onQueryChange: (query: string) => void;
  onRetry: () => void;
}

function TeacherRating({ averageRating, publishedReviewCount }: Teacher) {
  if (averageRating == null || publishedReviewCount <= 0) {
    return <div className="teacher-rating is-unrated">No reviews yet</div>;
  }

  const score = averageRating.toFixed(1);
  const rounded = Number(score);
  const tone = rounded >= 4.5 ? 'high' : rounded >= 3.5 ? 'mid' : 'low';
  return <div className={`teacher-rating is-${tone}`}>
    <strong aria-hidden="true">★ {score}</strong>
    <span className="teacher-rating-accessible">{score} out of 5</span>
    <span className="teacher-rating-count">{publishedReviewCount} {publishedReviewCount === 1 ? 'review' : 'reviews'}</span>
  </div>;
}

export default function TeachersSection({ teachers, browseReturn, onOpenCard, total = teachers.length, relationships,
  loading, error, showEmpty = true, resultStatus, scheduleFilter, query, courseQuery = '', onCourseQueryChange,
  sort, onSortChange, hasActiveSearch, onQueryChange, onRetry }: TeachersSectionProps) {
  const ratingHint = sort === 'RATING_ASC' || sort === 'RATING_DESC'
    ? 'Teachers with 3 or more published reviews appear first.' : undefined;
  return (
    <section id="teachers" className="catalog-section" aria-labelledby="teachers-title">
      <div className="section-heading">
        <div>
          <h2 id="teachers-title">Teachers</h2>
          <p>Meet the people behind the courses.</p>
        </div>
        {!loading && !error && <span className="count">{total} {total === 1 ? 'teacher' : 'teachers'}</span>}
      </div>

      <CatalogFilterBar scheduleFilter={scheduleFilter} hint={ratingHint}>
        <CatalogSearchField id="teacher-search" label="Search teachers" placeholder="Teacher name"
          value={query} onChange={onQueryChange} />
        {onCourseQueryChange && <CatalogSearchField id="teacher-course-filter" label="Filter by course"
          placeholder="Course code or name" value={courseQuery} onChange={onCourseQueryChange} filter />}
        <div className="catalog-filter-field catalog-filter-sort">
          <label htmlFor="teacher-sort">Sort by</label>
          <select id="teacher-sort" value={sort} aria-describedby={ratingHint ? 'teacher-sort-hint' : undefined}
            onChange={event => onSortChange(event.target.value as TeacherSort)}>
            <option value="NAME_ASC">Name A–Z</option>
            <option value="NAME_DESC">Name Z–A</option>
            <option value="RATING_DESC">Highest rated</option>
            <option value="RATING_ASC">Lowest rated</option>
            <option value="REVIEW_COUNT_DESC">Most reviewed</option>
            <option value="HAS_FEEDBACK_FIRST">Has published feedback first</option>
          </select>
        </div>
      </CatalogFilterBar>

      {resultStatus}
      {loading ? (
        <LoadingState label="Loading teachers…" />
      ) : error ? (
        <div className="state-message error-message" role="alert">
          <p>We couldn’t load teachers. Please try again.</p>
          <button type="button" onClick={onRetry}>Try again</button>
        </div>
      ) : teachers.length === 0 ? (
        showEmpty && <EmptyState title={hasActiveSearch ? 'No teachers found.' : 'No teachers in the catalog yet.'}
          description={hasActiveSearch ? 'Try another search or filter.' : 'Check back later for catalog updates.'} />
      ) : (
        <ul className="card-grid teacher-grid">
          {teachers.map((teacher) => {
            const verified = relationships?.get(teacher.id) ?? [];
            const target = browseReturn && { ...browseReturn, cardId: teacher.id };
            return <li id={catalogCardId('#teachers', teacher.id)} key={teacher.id} className={`teacher-card${verified.length ? ' has-verified-relationship' : ''}`}>
              <div>
                <div className="teacher-card-header">
                  <div className="avatar" aria-hidden="true">
                    {teacher.name.split(' ').filter(Boolean).slice(0, 2).map((part) => part[0]).join('')}
                  </div>
                  <div className="catalog-card-main">
                    <h3>{teacher.name}</h3>
                    {teacher.department && <p>{teacher.department}</p>}
                  </div>
                  <TeacherRating {...teacher} />
                </div>
                <VerifiedRelationships relationships={verified} showActions={verified.length > 1} title={teacher.name} />
              </div>
              <div className="teacher-card-actions">
                <Link to={`/teachers/${teacher.id}${catalogTermQuery(new URLSearchParams(target?.search).get('term') ?? '')}`} state={{ browseReturn: target }} className="leave-review-link"
                  onClick={() => { if (target) onOpenCard?.(target); }}>View Profile</Link>
                {verified.length === 1 && <RelationshipReviewLink row={verified[0]} />}
              </div>
            </li>;
          })}
        </ul>
      )}
    </section>
  );
}
