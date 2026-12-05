import { test, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const server = await createServer({ root: fileURLToPath(new URL('../', import.meta.url)), server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
after(() => server.close());
const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
const { ReviewStatusContent } = await server.ssrLoadModule('/src/pages/ReviewStatusPage.tsx');
const { getReviewStatus } = await server.ssrLoadModule('/src/api/reviews.ts');
const data = { reviewId: 7, status: 'SUBMITTED', submittedAt: '2026-09-28T07:00:00Z', courseOfferingId: 100,
  courseCode: 'ABC 100', courseName: 'Alpha Subject', teacherName: 'Alex Example', academicTerm: '2026-2027 1 term', rating: 4,
  moderatedAt: null, moderationReasons: [], text: 'Useful examples', retryModerationAvailable: true, retryAfterSeconds: 0 };
const render = (props = {}) => renderToStaticMarkup(createElement(ReviewStatusContent, { data, loading: false, error: '', onRetry() {}, onSessionExpired() {}, ...props }));

test('Submitted remains awaiting moderation and never implies publication', () => {
  const html = render();
  for (const text of ['Your feedback was saved', 'ABC 100', 'Alpha Subject', 'Alex Example', '2026-2027 1 term', '4 / 5', 'Submission status', 'Submitted']) assert.ok(html.includes(text));
  assert.doesNotMatch(html, /Published|Approved|AI checked|Correct|My Reviews|history|<form|textarea/);
  assert.match(html, /Edit Review/);
  assert.match(html, /Retry Moderation/);
  assert.match(html, /awaiting moderation/);
  assert.match(html, /Useful examples/);
});
test('Published shows the full feedback and opens the published edit action', () => {
  const html = render({ data: { ...data, status: 'PUBLISHED', moderatedAt: '2026-10-06T01:00:00Z' } });
  assert.match(html, /Published/); assert.match(html, /passed moderation/);
  assert.match(html, /Your feedback/); assert.match(html, /Useful examples/); assert.match(html, /Edit Review/);
  assert.doesNotMatch(html, /awaiting moderation|Fix Feedback|Retry Moderation|<form|textarea/);
});
test('edit shortcut opens the editor for published and submitted reviews', () => {
  const published = render({ startEditing: true, data: { ...data, status: 'PUBLISHED' } });
  assert.match(published, /Useful examples<\/textarea>/);
  assert.match(published, /Save Changes/);
  assert.doesNotMatch(published, /review-detail-feedback">Useful examples/);
  const submitted = render({ startEditing: true });
  assert.match(submitted, /Useful examples<\/textarea>/);
  assert.match(submitted, /Save changes before moderation finishes/);
  for (const status of ['NEEDS_CORRECTION', 'REJECTED']) {
    assert.doesNotMatch(render({ startEditing: true, data: { ...data, status } }), /<textarea|Save Changes/);
  }
  assert.doesNotMatch(render({ startEditing: true, data: null }), /<textarea/);
});
test('Needs correction displays backend-defined reasons and Fix Feedback, without provider internals', () => {
  const html = render({ data: { ...data, status: 'NEEDS_CORRECTION', text: 'Flagged feedback', moderationReasons: [
    { category: 'THREAT', message: 'Remove threatening language.' },
    { category: 'PERSONAL_INSULT', message: 'Remove personal insults and focus on the learning experience.' },
  ], rawResponse: 'private provider payload', email: 'private@example.test' } });
  assert.match(html, /Needs Correction/); assert.match(html, /Remove threatening language/); assert.match(html, /Remove personal insults/);
  assert.match(html, /Fix Feedback/);
  assert.match(html, /Flagged feedback/);
  assert.doesNotMatch(html, /private provider|private@example|<form|textarea/);
});
test('renders the owner feedback as text and ignores extra identity fields', () => {
  const html = render({ data: { ...data, authorId: 123456, email: 'private@example.test', author: { name: 'Private Person' }, text: '<script>example</script>\nMore feedback' } });
  assert.match(html, /&lt;script&gt;example&lt;\/script&gt;\nMore feedback/);
  assert.doesNotMatch(html, /123456|private@example|Private Person|<script>/);
});
test('rejected feedback shows the decision without a submission success message', () => {
  const html = render({ data: { ...data, status: 'REJECTED', moderationReasons: [
    { category: 'THREAT', message: 'Remove threatening language.' },
  ] } });
  assert.match(html, /An administrator rejected this feedback/);
  assert.match(html, /Remove threatening language/);
  assert.match(html, /Useful examples/);
  assert.doesNotMatch(html, /submitted successfully|Retry Moderation|Edit Review|Fix Feedback/);
});
test('details put the complete feedback below the heading and before metadata and moderation', () => {
  const feedback = 'First paragraph.\n\n' + 'Long feedback. '.repeat(40) + 'Last line.';
  const html = render({ data: { ...data, text: feedback } });
  assert.match(html, /<header[^>]*>[\s\S]*?class="course-code">ABC 100<\/span><h2>Alpha Subject<\/h2>[\s\S]*?★★★★☆[\s\S]*?Submitted<\/span><\/div><\/header>/);
  assert.match(html, /class="review-detail-meta"[\s\S]*?<time dateTime="2026-09-28T07:00:00Z"/i);
  assert.match(html, /class="review-detail-moderation"[\s\S]*?awaiting moderation/);
  assert.ok(html.includes(`class="review-text review-detail-feedback">${feedback}</p>`));
  assert.ok(html.indexOf('Last line.') < html.indexOf('class="review-detail-meta"'));
  assert.ok(html.indexOf('class="review-detail-meta"') < html.indexOf('Retry Moderation'));
});
test('shows the submission confirmation on arrival after creating a review', () => {
  assert.match(render({ justSubmitted: true }), /role="status">Your review was submitted successfully/);
  assert.doesNotMatch(render(), /submitted successfully/);
  assert.doesNotMatch(render({ justSubmitted: true, data: null }), /submitted successfully/);
});
test('loading hides old data', () => {
  const html = render({ loading: true });
  assert.match(html, /role="status"/); assert.match(html, /Loading review status/); assert.doesNotMatch(html, /Alpha Subject/);
});
test('missing/inaccessible status uses the same safe not-found view', () => {
  const html = render({ data: null });
  assert.match(html, /Review not found or unavailable/); assert.doesNotMatch(html, /Alex Example|Submitted/);
});
test('network errors expose retry without stale review information', () => {
  const html = render({ error: 'Could not load review status. Please try again.' });
  assert.match(html, /role="alert"/); assert.match(html, /Retry/); assert.doesNotMatch(html, /Alex Example/);
});
test('each status read independently fetches the route ID with session and cancellation, no draft/navigation state', async () => {
  const calls = [];
  globalThis.fetch = async (url, options) => { calls.push({ url, options }); return { ok: true, status: 200, json: async () => data }; };
  for (let i = 0; i < 2; i++) assert.deepEqual(await getReviewStatus('7', new AbortController().signal), data);
  assert.equal(calls.length, 2);
  for (const { url, options } of calls) {
    assert.equal(url, '/api/student/reviews/7/status'); assert.equal(options.credentials, 'same-origin');
    assert.ok(options.signal instanceof AbortSignal); assert.equal(options.body, undefined);
  }
});
test('404 has no data and 401 expires authentication', async () => {
  globalThis.fetch = async () => ({ ok: false, status: 404 });
  assert.equal(await getReviewStatus('7', new AbortController().signal), null);
  globalThis.fetch = async () => ({ ok: false, status: 401 });
  await assert.rejects(getReviewStatus('7', new AbortController().signal), /session has expired/);
});
for (const status of [403, 500]) test(`HTTP ${status} exposes safe message only`, async () => {
  globalThis.fetch = async () => ({ ok: false, status, json: async () => ({ message: 'SQL private detail' }) });
  await assert.rejects(getReviewStatus('7', new AbortController().signal), error => !error.message.includes('SQL'));
});
