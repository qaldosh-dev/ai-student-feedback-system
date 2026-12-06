import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const server = await createServer({ root: fileURLToPath(new URL('../', import.meta.url)),
  server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
after(() => server.close());
const { CatalogResult } = await server.ssrLoadModule('/src/pages/AdminCatalogPage.tsx');
const summary = { teachersReused: 1, coursesReused: 1, offeringsReused: 1, conflicts: [] };
function render(fields = {}, applied = false, skippedCourseCodes = [], readOnly = false) {
  const changes = { teachers: [], courses: [], offerings: [], nameChanges: [], conflictingCourseCodes: [], summary, ...fields };
  const preview = { source: 'CACHE', pages: 2, cards: 3, skippedCards: 1, excludedRelationships: 2, skippedCourseCodes, changes,
    skippedReasons: ['Course 10: no teacher listed'] };
  return renderToStaticMarkup(createElement(CatalogResult, { preview, applied, readOnly, onApply() {}, onSkip() {} }));
}

test('unchanged offline snapshot shows reuse and exclusions without offering an apply action', () => {
  const html = render();
  for (const text of ['Saved snapshot', 'Existing matches', '1 skipped cards', '2 excluded', 'already matches']) {
    assert.ok(html.includes(text));
  }
  assert.doesNotMatch(html, /Apply changes/);
});

test('admin sees exact additions and both spellings before applying', () => {
  const html = render({ teachers: ['11 · New Teacher'], nameChanges: [
    { kind: 'Course', key: 'CSS 101', before: 'PROGRAMMING', after: 'Programming' }] });
  for (const text of ['11 · New Teacher', 'CSS 101', 'PROGRAMMING', 'Programming', 'Apply changes']) assert.ok(html.includes(text));
});

test('conflicts block application even with eligible additions, and completion removes the button', () => {
  const blocked = render({ teachers: ['11 · New Teacher'], summary: { ...summary, conflicts: ['Conflicting course CSS 101'] } });
  assert.match(blocked, /Conflicting course CSS 101/);
  assert.doesNotMatch(blocked, /Apply changes/);
  assert.doesNotMatch(blocked, /Skip conflicting courses/);
  const done = render({ courses: ['CSS 101 · Example'] }, true);
  assert.match(done, /Catalog updated/);
  assert.doesNotMatch(done, /Apply changes/);
});

test('course conflicts offer a new preview and skipped codes remain visible before applying', () => {
  const blocked = render({ conflictingCourseCodes: ['MDE 172'], summary: { ...summary, conflicts: ['Course MDE 172'] } });
  assert.match(blocked, /Skip conflicting courses and preview again/);
  assert.doesNotMatch(blocked, /Apply changes/);
  const filtered = render({ courses: ['CSS 901 · Eligible course'] }, false, ['MDE 172']);
  assert.match(filtered, /Courses skipped for this update.*MDE 172/);
  assert.match(filtered, /Apply changes/);
});

test('history exposes the saved additions, skipped cards and conflicts without mutation controls', () => {
  const archive = render({ teachers: ['New Teacher'], conflictingCourseCodes: ['CSS 101'],
    summary: { ...summary, conflicts: ['Conflicting names for CSS 101'] } }, false, [], true);
  for (const text of ['Saved preview', 'New Teacher', 'no teacher listed', 'Conflicting names for CSS 101']) {
    assert.ok(archive.includes(text));
  }
  assert.doesNotMatch(archive, /Apply changes|Skip conflicting courses/);
});
