import { test, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Routes, Route } from 'react-router';

const server = await createServer({ root: fileURLToPath(new URL('../', import.meta.url)), server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
after(() => server.close());
const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
const { default: CourseDetailsPage, CourseDetailsContent } = await server.ssrLoadModule('/src/pages/CourseDetailsPage.tsx');
const { getCourseDetails } = await server.ssrLoadModule('/src/api/catalog.ts');
const { TeacherProfileContent } = await server.ssrLoadModule('/src/pages/TeacherProfilePage.tsx');
const { default: CoursesSection } = await server.ssrLoadModule('/src/components/CoursesSection.tsx');
const teacher = { teacherId: 7, teacherName: 'Alex Person', academicTerm: 'Fall 2026' };
const course = { courseId: 10, courseCode: 'ABC 100', courseName: 'Alpha Subject', teacherOfferings: [teacher,
  { ...teacher, academicTerm: 'Spring 2025' }, { ...teacher, teacherId: 8, teacherName: 'Morgan Person' }] };
const routed = element => renderToStaticMarkup(createElement(MemoryRouter, null, element));
const render = (props = {}) => routed(createElement(CourseDetailsContent, { course, loading: false, error: '', onRetry() {}, ...props }));

test('course details render code/name, all teachers and separate terms with correct profile links', () => {
  const html = render();
  for (const text of ['ABC 100', 'Alpha Subject', 'Teachers teaching this course', 'Alex Person', 'Morgan Person', 'Fall 2026', 'Spring 2025']) assert.ok(html.includes(text));
  assert.equal((html.match(/<li /g) ?? []).length, 3);
  assert.equal((html.match(/href="\/teachers\/7"/g) ?? []).length, 2);
  assert.equal((html.match(/href="\/teachers\/8"/g) ?? []).length, 1);
  assert.equal((html.match(/>View Teacher Profile<\/a>/g) ?? []).length, 3);
});
test('empty offerings keep the course and show a clear empty state', () => {
  const html = render({ course: { ...course, teacherOfferings: [] } });
  assert.match(html, /ABC 100/); assert.match(html, /No teachers are currently listed for this course/);
  assert.doesNotMatch(html, /Course not found/);
});
test('teacher cards show course ratings and the zero state without a separate summary', () => {
  const rated = { ...teacher, averageRating: 4.5, publishedReviewCount: 2 };
  const html = render({ course: { ...course, publishedReviewCount: 2, teacherOfferings: [
    rated, { ...rated, academicTerm: 'Spring 2025' },
    { ...teacher, teacherId: 8, teacherName: 'Morgan Person', averageRating: null, publishedReviewCount: 0 },
  ] } });
  assert.doesNotMatch(html, /Course Summary/);
  assert.match(html, /4\.5 \/ 5<\/strong><span>2 reviews<\/span>/);
  assert.match(html, /No published reviews/);
});
test('a long teacher list starts with four entries and restores the expanded count on return', () => {
  const many = { ...course, teacherOfferings: Array.from({ length: 9 }, (_, i) => ({
    ...teacher, teacherId: 10 + i, teacherName: `Teacher ${i + 1}`,
  })) };
  assert.equal((render({ course: many }).match(/class="course-card schedule-card course-details-teacher"/g) ?? []).length, 4);
  assert.match(render({ course: many }), /Showing 4 of 9 entries/);
  assert.match(render({ course: many }), /Show more teachers/);
  assert.equal((render({ course: many, initialVisible: 8 }).match(/class="course-card schedule-card course-details-teacher"/g) ?? []).length, 8);
  assert.doesNotMatch(render(), /Show more teachers/);
});
test('not-found state is safe', () => { assert.match(render({ course: null }), /Course not found/); });
test('loading and error hide previous data; retry calls reload', () => {
  assert.match(render({ loading: true }), /Loading course details/);
  assert.doesNotMatch(render({ loading: true }), /Alpha Subject|Alex Person/);
  const html = render({ error: 'Could not load course details. Please try again.' });
  assert.match(html, /role="alert"/); assert.match(html, /Retry/); assert.doesNotMatch(html, /Alpha Subject|Alex Person/);
  let retries = 0;
  CourseDetailsContent({ course, loading: false, error: 'Could not load', onRetry: () => retries++ }).props.children[1].props.onClick();
  assert.equal(retries, 1);
});
test('public view escapes source text and ignores private/review/statistic fields without management controls', () => {
  const html = render({ course: { ...course, courseName: '<script>unsafe()</script>', reviews: [{ text: 'Private feedback' }], averageRating: 4.5,
    teacherOfferings: [{ ...teacher, email: 'private@example.test', roles: ['ADMIN'], passwordHash: 'private hash',
      moodleTeacherId: 99999, section: '15-P', studentName: 'Private Student', moderationStatus: 'PUBLISHED' }] } });
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>|Private feedback|4\.5|private@example|ADMIN|private hash|99999|15-P|Private Student|PUBLISHED/);
  assert.doesNotMatch(html, /edit|manage|<input|<button|<select|<canvas/i);
});
const renderCourseRoute = entry => renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [entry] },
  createElement(Routes, null, createElement(Route, { path: '/courses/:courseId', element: createElement(CourseDetailsPage) }))));

test('direct public route initializes without auth or navigation state', () => {
  const html = renderCourseRoute('/courses/10');
  assert.match(html, /Course Details/); assert.match(html, /Loading course details/); assert.match(html, /Back to Browse/);
  assert.ok(html.includes('href="/#courses"'));
});
test('course opened from a teacher profile links directly back to that teacher', () => {
  const html = renderCourseRoute({ pathname: '/courses/10', state: { fromTeacher: { id: 7, name: 'Alex Person' } } });
  assert.ok(html.includes('href="/teachers/7"'));
  assert.match(html, /Back to Alex Person/);
  assert.doesNotMatch(html, /Back to Browse/);
});
test('course with an invalid source still links back to the courses catalog', () => {
  const html = renderCourseRoute({ pathname: '/courses/10', state: { fromTeacher: { id: 'https://example.test/', name: 'Alex Person' } } });
  assert.ok(html.includes('href="/#courses"'));
  assert.doesNotMatch(html, /Back to Alex Person/);
});
test('course details link back to the catalog tab and filters used to open it', () => {
  const html = renderCourseRoute({
    pathname: '/courses/10',
    state: { browseReturn: { search: '?course=ABC+100&teacher=Alex', hash: '#courses' } },
  });
  assert.ok(html.includes('href="/?course=ABC+100&amp;teacher=Alex#courses"'));
});
test('API independently fetches backend data on direct navigation and refresh, and retains cancellation', async () => {
  const calls = [];
  globalThis.fetch = async (url, options) => { calls.push({ url, options }); return { ok: true, status: 200, json: async () => course }; };
  const controller = new AbortController();
  for (let i = 0; i < 2; i++) assert.deepEqual(await getCourseDetails('10', controller.signal), course);
  assert.equal(calls.length, 2);
  for (const { url, options } of calls) {
    assert.equal(url, '/api/courses/10'); assert.equal(options.body, undefined); assert.ok(options.signal instanceof AbortSignal);
  }
  controller.abort(); assert.ok(calls.every(call => call.options.signal.aborted));
});
test('404 and invalid IDs become not-found without exposing response details', async () => {
  globalThis.fetch = async () => ({ ok: false, status: 404 });
  assert.equal(await getCourseDetails('987654', new AbortController().signal), null);
  globalThis.fetch = async () => { assert.fail('Invalid ID must not be fetched'); };
  for (const id of ['0', '-1', 'abc', '1/secret', '']) assert.equal(await getCourseDetails(id, new AbortController().signal), null);
});
test('backend errors use safe text; network failures cannot become successful data', async () => {
  globalThis.fetch = async () => ({ ok: false, status: 500, json: async () => ({ message: 'Private SQL' }) });
  await assert.rejects(getCourseDetails('10', new AbortController().signal), { message: 'Could not load course details. Please try again.' });
  globalThis.fetch = async () => { throw new TypeError('Connection failed'); };
  await assert.rejects(getCourseDetails('10', new AbortController().signal));
});
test('Browse Courses links correct course identities to details', () => {
  const html = routed(createElement(CoursesSection, { courses: [{ id: 10, code: 'ABC 100', name: 'Alpha Subject' }, { id: 11, code: 'DEF 200', name: 'Beta Subject' }],
    loading: false, error: false, query: '', hasActiveSearch: false, onQueryChange() {}, onRetry() {} }));
  assert.match(html, /href="\/courses\/10"[^>]*>View Course/); assert.match(html, /href="\/courses\/11"[^>]*>View Course/);
});
test('catalog course sorting preserves server order and shows published review counts', async () => {
  const { getCourses } = await server.ssrLoadModule('/src/api/catalog.ts');
  const signal = new AbortController().signal;
  const rows = [
    { id: 31, code: 'XYZ 999', name: 'Recent course', publishedReviewCount: 1 },
    { id: 30, code: 'ABC 100', name: 'Older course', publishedReviewCount: 22 },
    { id: 32, code: 'EMPTY 101', name: 'Unreviewed course', publishedReviewCount: 0 },
  ];
  const calls = [];
  globalThis.fetch = async url => { calls.push(url); return { ok: true, json: async () => rows }; };
  assert.deepEqual(await getCourses(signal, 'Engineering', 'Alex', 'RECENTLY_REVIEWED'), rows);
  await getCourses(signal, '', '', 'REVIEW_COUNT_DESC');
  await getCourses(signal);
  assert.deepEqual(calls, [
    '/api/courses?q=Engineering&teacherQ=Alex&sort=RECENTLY_REVIEWED',
    '/api/courses?sort=REVIEW_COUNT_DESC', '/api/courses',
  ]);
  const html = routed(createElement(CoursesSection, { courses: rows, sort: 'RECENTLY_REVIEWED', onSortChange() {},
    loading: false, error: false, query: '', hasActiveSearch: false, onQueryChange() {}, onRetry() {} }));
  assert.match(html, /Most reviewed/);
  assert.match(html, /value="RECENTLY_REVIEWED" selected=""/);
  assert.match(html, /1 review</);
  assert.match(html, /22 reviews</);
  assert.match(html, /No reviews yet/);
  assert.ok(html.indexOf('Recent course') < html.indexOf('Older course'));
});
test('Teacher Profile links to the same Course Details across different terms', () => {
  const html = routed(createElement(TeacherProfileContent, { profile: { id: 7, name: 'Alex Person', courseOfferings:
    ['Fall 2026', 'Spring 2025'].map(academicTerm => ({ courseId: 10, courseCode: 'ABC 100', courseName: 'Alpha Subject', academicTerm })) },
    loading: false, error: '', onRetry() {} }));
  assert.equal((html.match(/href="\/courses\/10"/g) ?? []).length, 2);
  assert.match(html, /href="\/teachers\/7\/courses\/10\/feedback\?catalogTerm=Fall\+2026"[^>]*>View Feedback/);
  assert.match(html, /href="\/teachers\/7\/courses\/10\/feedback\?catalogTerm=Spring\+2025"[^>]*>View Feedback/);
  assert.match(html, /Fall 2026/); assert.match(html, /Spring 2025/);
});
test('production course and teacher routes remain public', async () => {
  const routes = await readFile(new URL('../src/main.tsx', import.meta.url), 'utf8');
  assert.match(routes, /path="\/courses\/:courseId" element={<CourseDetailsPage \/>}/);
  assert.match(routes, /path="\/teachers\/:teacherId" element={<TeacherProfilePage \/>}/);
});
