import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { reviewTargetQuery } from '../src/pages/reviewTargetQuery.ts';

const server = await createServer({ root: fileURLToPath(new URL('../', import.meta.url)), server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
after(() => server.close());
const { VerifiedCourseCards } = await server.ssrLoadModule('/src/pages/VerifiedCoursesPage.tsx');
const { resolveReviewTarget } = await server.ssrLoadModule('/src/pages/ReviewTargetPage.tsx');
const source = {
  verifiedCourseId: 1, courseOfferingId: 100, uploadId: 21, sourceEntryId: 10,
  courseCode: 'ABC 123', courseName: 'Example Subject', teacherName: 'Alex Example',
  groupSection: '01-N', academicTerm: '2026-2027 1 term',
};
const render = (rows, reviews = [], eligible = rows) =>
  renderToStaticMarkup(createElement(MemoryRouter, null, createElement(VerifiedCourseCards, { rows, reviews, eligible })));
const links = html => [...html.matchAll(/href="([^"]*\/student\/reviews\/new\?[^"]+)"/g)].map(match => match[1].replaceAll('&amp;', '&'));

test('every logical card has an accessible direct link using only the existing offering and term query', () => {
  const rows = [source, { ...source, courseOfferingId: 101, teacherName: 'Jamie Example' }, { ...source, academicTerm: '2025-2026 2 term' }];
  const html = render(rows);
  assert.equal(links(html).length, 3);
  assert.match(html, /3 verified courses/);
  for (const [index, href] of links(html).entries()) {
    assert.equal(href, `/student/reviews/new?${reviewTargetQuery(rows[index])}`);
    const url = new URL(href, 'http://localhost');
    assert.deepEqual([...url.searchParams.keys()], ['courseOfferingId', 'academicTerm']);
    const selected = resolveReviewTarget(rows, url.search).target;
    assert.equal(selected.courseOfferingId, rows[index].courseOfferingId);
    assert.equal(selected.academicTerm, rows[index].academicTerm);
    assert.equal(selected.teacherName, rows[index].teacherName);
  }
  assert.match(html, /aria-label="Leave review for ABC 123 with Alex Example, 2026-2027 1 term"/);
});

test('multiple sections and three uploads keep one card, one action and source traceability', () => {
  const rows = [21, 23, 24].flatMap(uploadId => ['01-N', '02-P'].map(groupSection => ({ ...source, uploadId, groupSection })));
  const before = JSON.stringify(rows);
  const html = render(rows);
  assert.equal(links(html).length, 1);
  assert.match(html, /1 verified course</);
  assert.match(html, /01-N, 02-P/);
  assert.match(html, /Verified from 3 schedule uploads/);
  assert.equal(JSON.stringify(rows), before);
});

test('independent semantic action adds no nested interactive card, profile route or review form', () => {
  const html = render([source]);
  assert.ok(html.includes('<span class="course-code">ABC 123</span><h2>Example Subject</h2>'));
  assert.match(html, /<dl class="verified-course-details">/);
  assert.ok(html.includes('<dt>Teacher</dt><dd>Alex Example</dd>'));
  assert.ok(html.includes('<dt>Academic Term</dt><dd>2026-2027 1 term</dd>'));
  assert.ok(html.includes('<dt>Group / Section</dt><dd>01-N</dd>'));
  assert.match(html, /<dt>Academic Term<\/dt><dd>2026-2027 1 term<\/dd><\/div><div class="verified-course-source"><dt>Source<\/dt><dd>Verified from 1 schedule upload/);
  assert.match(html, /<a class="leave-review-link review-action-primary"/);
  assert.doesNotMatch(html, /<button|<form|<textarea|<a[^>]*>[\s\S]*<a|\/teachers\/|\/courses\//);
});

test('empty verified courses retain empty state without a review shortcut', () => {
  const html = render([]);
  assert.match(html, /No verified courses are available yet/);
  assert.equal(links(html).length, 0);
});

test('verified courses resolve review actions by offering and term and respect eligibility', () => {
  const past = { ...source, academicTerm: '2025-2026 2 term' };
  const other = { ...source, courseOfferingId: 101 };
  const html = render([source, past, other], [
    { ...source, reviewId: 17, status: 'PUBLISHED' },
    { ...past, reviewId: 18, status: 'NEEDS_CORRECTION' },
  ], [source, past]);
  assert.match(html, /\/student\/reviews\/17\/status\?edit=1[^>]*>Edit Review/);
  assert.match(html, /\/student\/reviews\/18\/status[^>]*>Fix Feedback/);
  assert.match(html, /Review unavailable/);
  assert.equal(links(html).length, 0);
});
