import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useNavigationType } from 'react-router';
import { getCatalogTerms, getCourses, getTeachers } from '../api/catalog';
import type { CatalogTerm, Course, Teacher } from '../api/catalog';
import CoursesSection from '../components/CoursesSection';
import TestSemesterCatalog from './TestSemesterCatalog';
import TeachersSection from '../components/TeachersSection';
import CatalogWelcome from '../components/CatalogWelcome';
import { useAuth } from '../auth/AuthContext';
import { AccountSessionExpired } from '../api/auth';
import { listReviewEligibilities } from '../api/scheduleUploads';
import type { ReviewEligibility } from '../api/scheduleUploads';
import { getOwnReviews } from '../api/reviews';
import type { OwnReview } from '../api/reviews';
import { relationshipHighlights } from './relationshipHighlights';
import { useCatalogResults } from './useCatalogResults';
import { catalogCardId, readBrowseHistory, readBrowseReturn, readCourseSort, readTeacherSort, rememberBrowseReturn } from './catalogNavigation';
import type { BrowseReturn } from './catalogNavigation';

const BATCH_SIZE = 24;

export default function BrowsePage() {
  const { hash, key, search, state } = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const editingFilters = navigationType === 'REPLACE' && state?.catalogEdit === true;
  const [catalogSearch, setCatalogSearch] = useState(search);
  const [terms, setTerms] = useState<CatalogTerm[]>([]);
  const filtersQuery = new URLSearchParams(catalogSearch);
  const showingCourses = hash === '#courses';
  const catalogTab = showingCourses ? '#courses' : '#teachers';
  const filters = useRef<HTMLDivElement>(null);
  const listEnd = useRef<HTMLDivElement>(null);
  const [display, setDisplay] = useState<{ rows: Teacher[] | Course[]; limit: number } | null>(null);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const restoredKey = useRef<string | null>(null);
  const { currentUser, expireSession, checking } = useAuth();
  const studentId = currentUser?.roles.includes('STUDENT') ? currentUser.id : null;
  const [eligibility, setEligibility] = useState<{ owner: number; rows: ReviewEligibility[]; reviews: OwnReview[] } | null>(null);
  const [eligibilityError, setEligibilityError] = useState<number | null>(null);
  const [eligibilityAttempt, setEligibilityAttempt] = useState(0);
  const studentReviews = eligibility?.owner === studentId ? eligibility : null;
  const highlights = useMemo(() => relationshipHighlights(
    studentReviews?.rows ?? [], studentReviews ? ['STUDENT'] : [], studentReviews?.reviews,
  ), [studentReviews]);

  useEffect(() => {
    setEligibility(null);
    setEligibilityError(null);
    if (studentId === null) return;
    const controller = new AbortController();
    Promise.all([listReviewEligibilities(controller.signal), getOwnReviews(controller.signal)])
      .then(([rows, reviews]) => {
        if (controller.signal.aborted) return;
        if (reviews.some(review => !Number.isSafeInteger(review.courseOfferingId) || review.courseOfferingId <= 0))
          throw new Error('Review identity unavailable.');
        setEligibility({ owner: studentId, rows, reviews });
      })
      .catch(error => {
        if (controller.signal.aborted) return;
        if (error instanceof AccountSessionExpired) expireSession();
        else setEligibilityError(studentId);
      });
    return () => controller.abort();
  }, [studentId, expireSession, eligibilityAttempt]);
  useLayoutEffect(() => {
    if (!editingFilters) setCatalogSearch(search);
  }, [search, key, editingFilters]);

  useEffect(() => {
    const controller = new AbortController();
    const loadTerms = () => getCatalogTerms(controller.signal).then(items => {
      setTerms(items);
      if (!items.some(item => item.id === 'Test semester')
          && new URLSearchParams(window.location.search).get('term') === 'Test semester') {
        const next = new URLSearchParams(window.location.search);
        next.delete('term');
        window.location.replace('/?' + next.toString() + window.location.hash);
      }
    }).catch(() => {});
    void loadTerms();
    window.addEventListener('focus', loadTerms);
    return () => {
      window.removeEventListener('focus', loadTerms);
      controller.abort();
    };
  }, []);

  function updateFilter(parameter: 'teacher' | 'course' | 'sort' | 'courseSort' | 'mySchedule' | 'term', value: string) {
    const next = new URLSearchParams(filtersQuery);
    if (!value || (parameter === 'sort' && value === 'NAME_ASC') || (parameter === 'courseSort' && value === 'DEFAULT')) next.delete(parameter);
    else next.set(parameter, value);
    const nextSearch = next.size ? '?' + next.toString() : '';
    if (parameter === 'mySchedule' || parameter === 'term') setDisplay(null);
    setCatalogSearch(nextSearch);
    navigate({ search: nextSearch, hash }, { replace: true, state: { catalogEdit: true } });
  }

  const teacherQuery = filtersQuery.get('teacher') ?? '';
  const courseQuery = filtersQuery.get('course') ?? '';
  const teacherSort = readTeacherSort(filtersQuery.get('sort'));
  const courseSort = readCourseSort(filtersQuery.get('courseSort'));
  const term = filtersQuery.get('term') ?? '';
  const activeTerm = terms.find(item => item.active);
  const testMode = (term || activeTerm?.id) === 'Test semester';
  const onlyFromSchedule = filtersQuery.get('mySchedule') === '1' && (studentId !== null || checking);
  const scheduleFailed = onlyFromSchedule && studentId !== null && eligibilityError === studentId;
  const waitingForSchedule = onlyFromSchedule && !studentReviews && !scheduleFailed;
  const teacherSearch = teacherQuery.trim();
  const courseSearch = courseQuery.trim();
  const searchKey = JSON.stringify([teacherSearch, courseSearch, term]);
  const loadTeachers = useCallback((signal: AbortSignal) => testMode ? Promise.resolve([]) : getTeachers(signal, teacherSearch, courseSearch, teacherSort, term),
    [teacherSearch, courseSearch, teacherSort, term, testMode]);
  const loadCourses = useCallback((signal: AbortSignal) => testMode ? Promise.resolve([]) : getCourses(signal, courseSearch, teacherSearch, courseSort, term),
    [courseSearch, teacherSearch, courseSort, term, testMode]);
  const teachers = useCatalogResults(searchKey, loadTeachers);
  const courses = useCatalogResults(searchKey, loadCourses);

  function goToFilters() {
    filters.current?.focus({ preventScroll: true });
    filters.current?.scrollIntoView({ block: 'start' });
  }

  useEffect(() => {
    const update = () => setShowBackToTop(window.scrollY > 400
      && (filters.current?.getBoundingClientRect().top ?? 0) < 0);
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  const active = showingCourses ? courses : teachers;
  const matchingSchedule = showingCourses ? highlights.courses : highlights.teachers;
  const scheduleEmpty = onlyFromSchedule && !!studentReviews && matchingSchedule.size === 0;
  const teachersShown = useMemo(() => !onlyFromSchedule ? teachers.rows
    : studentReviews ? teachers.rows?.filter(row => highlights.teachers.has(row.id)) ?? null : null,
  [highlights.teachers, onlyFromSchedule, studentReviews, teachers.rows]);
  const coursesShown = useMemo(() => !onlyFromSchedule ? courses.rows
    : studentReviews ? courses.rows?.filter(row => highlights.courses.has(row.id)) ?? null : null,
  [courses.rows, highlights.courses, onlyFromSchedule, studentReviews]);
  const rows = showingCourses ? coursesShown : teachersShown;
  const pending = active.pending || waitingForSchedule;
  const total = rows?.length ?? 0;
  const returnCandidate = readBrowseReturn(state?.browseReturn) ?? (navigationType === 'POP' ? readBrowseHistory(key) : undefined);
  const returnTarget = returnCandidate?.hash === catalogTab && returnCandidate.search === search ? returnCandidate : undefined;
  const returnCardId = returnTarget?.cardId;
  const restoring = returnCardId !== undefined && catalogSearch === search && restoredKey.current !== key;
  const targetIndex = restoring ? rows?.findIndex(row => row.id === returnCardId) ?? -1 : -1;
  const restoredLimit = restoring
    ? Math.max(returnTarget?.visibleCount ?? BATCH_SIZE, Math.ceil((targetIndex + 1) / BATCH_SIZE) * BATCH_SIZE)
    : BATCH_SIZE;
  const visibleCount = Math.min(total, Math.max(display?.rows === rows ? display.limit : BATCH_SIZE, restoredLimit));
  const catalogLabel = showingCourses ? 'courses' : 'teachers';
  const browseReturn: BrowseReturn = { search: catalogSearch, hash: catalogTab, visibleCount };
  const onOpenCard = (target: BrowseReturn) => rememberBrowseReturn(key, target);
  const updating = rows !== null && active.pending;
  const updateFailed = rows !== null && active.error;

  useLayoutEffect(() => {
    if (!restoring || pending || !rows || returnCardId === undefined) return;
    restoredKey.current = key;
    setDisplay({ rows, limit: restoredLimit });
    const card = document.getElementById(catalogCardId(catalogTab, returnCardId));
    if (card) {
      card.querySelector<HTMLElement>('.leave-review-link')?.focus({ preventScroll: true });
      card.scrollIntoView({ block: 'center', behavior: 'instant' });
    } else {
      goToFilters();
    }
  }, [catalogTab, key, pending, restoredLimit, restoring, returnCardId, rows]);

  useEffect(() => {
    if (!returnCardId && !editingFilters && (hash === '#teachers' || hash === '#courses')) goToFilters();
  }, [hash, key, editingFilters, returnCardId]);

  const scheduleFilter = studentId !== null && <label className="catalog-schedule-filter">
    <input type="checkbox" role="switch" checked={onlyFromSchedule}
      onChange={event => updateFilter('mySchedule', event.target.checked ? '1' : '')} />
    <span className="workspace-icon icon-schedule" aria-hidden="true" />
    <span>Only from my schedule</span>
    <span className="catalog-schedule-switch" aria-hidden="true" />
  </label>;
  const resultStatus = (
    <>
      {scheduleEmpty && <p className="state-message">No verified {catalogLabel} in your schedule yet. <Link to="/student/verified-courses">View Verified Courses</Link></p>}
      <div className="catalog-search-status">
        <span role="status">{waitingForSchedule ? 'Loading your verified schedule…' : updating ? 'Searching…'
          : updateFailed ? 'Could not update results. Showing previous results.' : ''}</span>
        {updateFailed && <button className="account-button" type="button" onClick={active.retry}>Try again</button>}
      </div>
    </>
  );

  useEffect(() => {
    const end = listEnd.current;
    if (!end || !rows || pending || visibleCount >= total) return;

    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      setDisplay({ rows, limit: visibleCount + BATCH_SIZE });
    });
    observer.observe(end);
    return () => {
      observer.disconnect();
      observer.takeRecords();
    };
  }, [rows, pending, total, visibleCount]);

  return (
      <main id="main" className="container" tabIndex={-1}>
        {!checking && !currentUser && !hash ? <CatalogWelcome catalogSearch={catalogSearch} /> : <section className="intro catalog-hero" aria-labelledby="catalog-title">
          <div>
            <h1 id="catalog-title">Explore teachers &amp; courses.</h1>
            <p className="intro-description">Find your courses, see who teaches them, and read published student feedback.</p>
          </div>
          <div className="catalog-hero-links">
            <Link to={{ search: catalogSearch, hash: '#teachers' }}><span className="workspace-icon icon-overview" aria-hidden="true" /> Browse teachers <span aria-hidden="true">↗</span></Link>
            <Link to={{ search: catalogSearch, hash: '#courses' }}><span className="workspace-icon icon-catalog" aria-hidden="true" /> Browse courses <span aria-hidden="true">↗</span></Link>
          </div>
        </section>}

        {!testMode && studentId !== null && eligibilityError === studentId && <div className="state-message" role="status">
          <p>{scheduleFailed ? 'Could not load your verified schedule. Try again or turn off the schedule filter.'
            : 'Your review actions could not be loaded. You can still browse the catalog.'}</p>
          <button type="button" onClick={() => setEligibilityAttempt(value => value + 1)}>Try again</button>
        </div>}
        <div className="catalog-controls" ref={filters} tabIndex={-1}>
          <nav className="catalog-views" aria-label="Browse catalog">
            <Link to={{ search: catalogSearch, hash: '#teachers' }} aria-current={!showingCourses ? 'page' : undefined}>Teachers</Link>
            <Link to={{ search: catalogSearch, hash: '#courses' }} aria-current={showingCourses ? 'page' : undefined}>Courses</Link>
          </nav>
          {terms.length > 0 && <label className="catalog-term-filter">Academic term
            <select value={term} onChange={event => updateFilter('term', event.target.value)}>
              {(!activeTerm || activeTerm.id !== term) && <option value="">{activeTerm ? `${activeTerm.label} · Current` : 'All terms'}</option>}
              {terms.filter(item => !item.active || item.id === term).map(item => <option key={item.id} value={item.id}>{item.label}{item.active ? ' · Current' : ''}</option>)}
              {activeTerm && <option value="all">{terms.some(item => item.id === 'Test semester') ? 'All real terms' : 'All terms'}</option>}
            </select>
          </label>}
        </div>
        <div className="catalog-results-region">
          {testMode ? <TestSemesterCatalog courses={showingCourses} teacher={teacherQuery} course={courseQuery}
            onTeacher={value => updateFilter('teacher', value)} onCourse={value => updateFilter('course', value)} />
          : !showingCourses ? <TeachersSection
            browseReturn={browseReturn}
            onOpenCard={onOpenCard}
            relationships={highlights.teachers}
            teachers={teachersShown?.slice(0, visibleCount) ?? []}
            total={total}
            loading={rows === null && pending && !scheduleFailed}
            error={!scheduleFailed && teachers.rows === null && teachers.error}
            showEmpty={!updating && !updateFailed && !scheduleEmpty && !scheduleFailed}
            resultStatus={resultStatus}
            scheduleFilter={scheduleFilter}
            query={teacherQuery}
            courseQuery={courseQuery}
            onCourseQueryChange={value => updateFilter('course', value)}
            sort={teacherSort}
            onSortChange={value => updateFilter('sort', value)}
            hasActiveSearch={Boolean(teacherSearch || courseSearch || onlyFromSchedule)}
            onQueryChange={value => updateFilter('teacher', value)}
            onRetry={teachers.retry}
          /> : <CoursesSection
            browseReturn={browseReturn}
            onOpenCard={onOpenCard}
            relationships={highlights.courses}
            courses={coursesShown?.slice(0, visibleCount) ?? []}
            total={total}
            loading={rows === null && pending && !scheduleFailed}
            error={!scheduleFailed && courses.rows === null && courses.error}
            showEmpty={!updating && !updateFailed && !scheduleEmpty && !scheduleFailed}
            resultStatus={resultStatus}
            scheduleFilter={scheduleFilter}
            query={courseQuery}
            teacherQuery={teacherQuery}
            onTeacherQueryChange={value => updateFilter('teacher', value)}
            sort={courseSort}
            onSortChange={value => updateFilter('courseSort', value)}
            hasActiveSearch={Boolean(teacherSearch || courseSearch || onlyFromSchedule)}
            onQueryChange={value => updateFilter('course', value)}
            onRetry={courses.retry}
          />}
          {!testMode && total > BATCH_SIZE && <div className="catalog-progress">
            <span role="status">
              {visibleCount < total ? `Showing ${visibleCount} of ${total} ${catalogLabel}` : `All ${catalogLabel} loaded`}
            </span>
            {visibleCount < total && <progress aria-label={`${catalogLabel} shown`} value={visibleCount} max={total} />}
            {visibleCount < total && <div className="catalog-list-end" ref={listEnd} aria-hidden="true" />}
          </div>}
        </div>
        <button className={`catalog-back-to-top${showBackToTop ? ' is-visible' : ''}`} type="button" onClick={goToFilters}>
          <span aria-hidden="true">↑</span> Back to top
        </button>
      </main>
  );
}
