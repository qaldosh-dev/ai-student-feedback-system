import { after, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const server = await createServer({ root: fileURLToPath(new URL('../', import.meta.url)),
  server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
const { claimTeacher, getTeacherClaim } = await server.ssrLoadModule('/src/api/auth.ts');
const { pendingTeacherClaims, decideTeacherClaim } = await server.ssrLoadModule('/src/api/adminTeacherClaims.ts');
const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
after(() => server.close());

test('applicant sends only the selected teacher ID with CSRF and receives a pending request', async () => {
  const claim = { id: 8, teacherId: 42, teacherName: 'Example Teacher', status: 'PENDING' };
  globalThis.fetch = async (url, options) => {
    if (url === '/api/auth/csrf') return Response.json({ headerName: 'X-CSRF-TOKEN', token: 'example' });
    assert.equal(url, '/api/account/teacher-claim');
    assert.equal(options.method, 'POST');
    assert.equal(options.headers['X-CSRF-TOKEN'], 'example');
    assert.deepEqual(JSON.parse(options.body), { teacherId: 42 });
    return Response.json(claim);
  };
  assert.deepEqual(await claimTeacher(42), claim);
});

test('applicant can read their own request status and an empty response is handled', async () => {
  const signal = new AbortController().signal;
  globalThis.fetch = async url => {
    assert.equal(url, '/api/account/teacher-claim');
    return new Response(null, { status: 204 });
  };
  assert.equal(await getTeacherClaim(signal), null);
  globalThis.fetch = async () => Response.json({ id: 8, status: 'APPROVED' });
  assert.equal((await getTeacherClaim(signal)).status, 'APPROVED');
});

test('admin decisions submit only the verified address or a rejection, with CSRF', async () => {
  const calls = [];
  globalThis.fetch = async (url, options) => {
    if (url === '/api/auth/csrf') return Response.json({ headerName: 'X-CSRF-TOKEN', token: 'example' });
    calls.push({ url, options });
    return new Response(null, { status: 204 });
  };
  await decideTeacherClaim(8, 'contact@sdu.edu.kz');
  await decideTeacherClaim(8, null);
  assert.deepEqual(calls.map(call => call.url), ['/api/admin/teacher-claims/8/approve', '/api/admin/teacher-claims/8/reject']);
  assert.deepEqual(JSON.parse(calls[0].options.body), { officialEmail: 'contact@sdu.edu.kz' });
  assert.equal(calls[1].options.body, undefined);
  assert.ok(calls.every(call => call.options.headers['X-CSRF-TOKEN'] === 'example'));
});

test('admin receives a safe server error when the emails do not match', async () => {
  globalThis.fetch = async url => url === '/api/auth/csrf'
    ? Response.json({ headerName: 'X-CSRF-TOKEN', token: 'example' })
    : Response.json({ message: 'Email does not match.' }, { status: 400 });
  await assert.rejects(decideTeacherClaim(8, 'wrong@sdu.edu.kz'), /Email does not match/);
});

test('expired admin sessions cause an explicit sign-in message', async () => {
  globalThis.fetch = async () => new Response(null, { status: 401 });
  await assert.rejects(pendingTeacherClaims(0, new AbortController().signal), /session has expired/);
});
