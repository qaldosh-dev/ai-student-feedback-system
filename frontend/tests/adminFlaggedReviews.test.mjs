import { after, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const server = await createServer({ root: fileURLToPath(new URL('../', import.meta.url)),
  server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
const { ReviewCard } = await server.ssrLoadModule('/src/pages/AdminFlaggedReviewsPage.tsx');
const { adminReviews, decideAdminReview } = await server.ssrLoadModule('/src/api/adminFlaggedReviews.ts');
const { ReviewModerationMessage } = await server.ssrLoadModule('/src/components/ReviewModerationStatus.tsx');
const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
after(() => server.close());

const reason = { category: 'THREAT', message: 'Remove threatening language.' };
const review = { id: 8, revision: 'version-1', courseCode: 'ABC 101', courseName: 'Example', teacherName: 'Teacher',
  academicTerm: 'Fall 2026', rating: 4, text: '<b>Feedback</b>', submittedAt: '2026-09-01T00:00:00Z',
  status: 'NEEDS_CORRECTION', flags: [reason] };

test('admin sees escaped review text, flags and a rejection reason selector', () => {
  const html = renderToStaticMarkup(createElement(ReviewCard, { review, reasons: [reason], onDecide() {} }));
  assert.match(html, /&lt;b&gt;Feedback&lt;\/b&gt;/);
  assert.match(html, /Moderation reasons/);
  assert.match(html, /Remove threatening language/);
  assert.match(html, /Approve and publish/);
  assert.match(html, /<button[^>]*disabled[^>]*>Reject review/);
});

test('the available actions depend on the current review status', () => {
  const render = status => renderToStaticMarkup(createElement(ReviewCard, { review: { ...review, status }, reasons: [reason], onDecide() {} }));
  const published = render('PUBLISHED');
  assert.match(published, /<button[^>]*disabled[^>]*>Request correction/);
  assert.match(published, /Reject review/);
  assert.doesNotMatch(published, /Approve and publish/);
  const submitted = render('SUBMITTED');
  for (const action of ['Approve and publish', 'Request correction', 'Reject review']) assert.ok(submitted.includes(action));
  assert.doesNotMatch(render('REJECTED'), />Reject review</);
});

test('all reviews query includes filters and the queue keeps its own endpoint', async () => {
  const calls = [];
  globalThis.fetch = async url => { calls.push(url); return Response.json({ items: [], hasNext: false, rejectionReasons: [] }); };
  const signal = new AbortController().signal;
  await adminReviews(0, null, signal);
  await adminReviews(2, { status: 'PUBLISHED', course: 'ABC 101', teacher: 'A & B' }, signal);
  assert.deepEqual(calls, ['/api/admin/flagged-reviews?page=0', '/api/admin/reviews?page=2&status=PUBLISHED&course=ABC+101&teacher=A+%26+B']);
});

test('decisions send only the reviewed version, outcome and category using the session token', async () => {
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return new Response(null, { status: 204 });
  };
  await assert.rejects(decideAdminReview(review, 'PUBLISHED', null, undefined), /session has expired/);
  const headers = { 'X-CSRF-TOKEN': 'test-token' };
  await decideAdminReview(review, 'PUBLISHED', null, headers);
  await decideAdminReview(review, 'NEEDS_CORRECTION', 'THREAT', headers);
  assert.deepEqual(calls.map(call => call.url), ['/api/admin/reviews/8/decision', '/api/admin/reviews/8/decision']);
  assert.deepEqual(calls.map(call => JSON.parse(call.options.body)), [
    { revision: review.revision, outcome: 'PUBLISHED', category: null },
    { revision: review.revision, outcome: 'NEEDS_CORRECTION', category: 'THREAT' },
  ]);
  assert.ok(calls.every(call => call.options.headers['X-CSRF-TOKEN'] === 'test-token'));
});

test('the author sees rejection and the selected reason', () => {
  const html = renderToStaticMarkup(createElement(ReviewModerationMessage, { status: 'REJECTED', moderationReasons: [reason] }));
  assert.match(html, /An administrator rejected this feedback/);
  assert.match(html, /Remove threatening language/);
});

test('a self-review explains the conflict to the author and has no admin moderation actions', () => {
  const selfReview = { category: 'SELF_REVIEW', message: 'You cannot review your own teaching.' };
  const admin = renderToStaticMarkup(createElement(ReviewCard, {
    review: { ...review, status: 'REJECTED', flags: [selfReview] }, reasons: [reason], onDecide() {},
  }));
  const student = renderToStaticMarkup(createElement(ReviewModerationMessage, {
    status: 'REJECTED', moderationReasons: [selfReview],
  }));
  assert.match(admin, /You cannot review your own teaching/);
  assert.doesNotMatch(admin, /Approve and publish|Request correction|Reject review/);
  assert.match(student, /Conflict of interest/);
  assert.match(student, /excluded from public ratings and teacher analytics/);
});

test('the author sees the manual review notice only for submitted and correction statuses', () => {
  for (const status of ['SUBMITTED', 'NEEDS_CORRECTION', 'PUBLISHED', 'REJECTED']) {
    const html = renderToStaticMarkup(createElement(ReviewModerationMessage, { status, moderationReasons: [reason] }));
    assert.equal(html.includes('An administrator can also review your feedback manually.'), ['SUBMITTED', 'NEEDS_CORRECTION'].includes(status));
  }
});
