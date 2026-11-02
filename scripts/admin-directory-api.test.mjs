import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { handleAdminDirectory } from '../server/adminDirectory.js';
import { isAllowed, limitFor } from '../server/authGate.js';

const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };
let calls = [];
let reply;
before(() => {
  process.env.SUPABASE_A_URL = 'https://directory-test.invalid';
  process.env.SUPABASE_A_PUBLISHABLE_KEY = 'example-publishable-key';
  process.env.SUPABASE_A_SECRET_KEY = 'example-secret-must-not-be-used';
  globalThis.fetch = async (url, options) => {
    calls.push({ url, ...options });
    if (reply instanceof Error) throw reply;
    return new Response(JSON.stringify(reply?.body ?? { doctors: [], hasMore: false, nextCursor: null }), { status: reply?.status ?? 200 });
  };
});
after(() => { globalThis.fetch = originalFetch; process.env = originalEnv; });

async function invoke(input = {}, options = {}) {
  calls = [];
  reply = options.reply;
  const headers = {};
  let response;
  const req = { method: options.method || 'POST', auth: { isPlatformAdmin: options.admin ?? true }, headers: { authorization: 'Bearer example-user-token' } };
  const handled = await handleAdminDirectory(req, { setHeader: (key, value) => { headers[key] = value; } },
    options.path || '/api/admin/patient-doctors', (status, body) => { response = { status, body, headers }; },
    async (_req, limit) => { assert.equal(limit, 8192); if (options.badJson) throw new Error('invalid JSON'); return input; });
  return { handled, ...response };
}

test('both routes are platform-admin only and share the finder rate limit', () => {
  for (const route of ['/api/admin/patient-doctors', '/api/admin/patient-search', '/api/admin/directory-overview']) {
    for (const role of ['owner', 'doctor', 'receptionist']) assert.equal(isAllowed({ role, isPlatformAdmin: false }, route), false);
    assert.equal(isAllowed({ isPlatformAdmin: true }, route), true);
    assert.deepEqual(limitFor(route, 'POST'), { name: 'admin-find', limit: 60 });
  }
});
test('forwards only the user token and publishable key to a fixed RPC', async () => {
  const result = await invoke({ q: ' example ' });
  assert.equal(result.status, 200);
  assert.equal(result.headers['Cache-Control'], 'no-store');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://directory-test.invalid/rest/v1/rpc/admin_directory_doctors');
  assert.equal(calls[0].headers.Authorization, 'Bearer example-user-token');
  assert.equal(calls[0].headers.apikey, 'example-publishable-key');
  assert.deepEqual(JSON.parse(calls[0].body), { p_query: 'example', p_cursor: null });
  assert.ok(!JSON.stringify(calls).includes('example-secret-must-not-be-used'));
});
test('passes doctor, clinic and cursor together, without putting search text in the URL', async () => {
  const doctorId = '10000000-0000-4000-8000-000000000001';
  const clinicId = '20000000-0000-4000-8000-000000000001';
  const cursor = { createdAt: '2026-01-01T00:00:00Z', id: doctorId };
  await invoke({ q: 'CLINIC-0042', doctorId, clinicId, cursor }, { path: '/api/admin/patient-search' });
  assert.deepEqual(JSON.parse(calls[0].body), { p_query: 'CLINIC-0042', p_doctor_id: doctorId, p_clinic_id: clinicId, p_cursor: cursor });
  assert.ok(!calls[0].url.includes('CLINIC'));
});
test('denied role and wrong HTTP method never reach the database', async () => {
  assert.equal((await invoke({}, { admin: false })).status, 403);
  assert.equal(calls.length, 0);
  assert.equal((await invoke({}, { method: 'GET' })).status, 405);
  assert.equal(calls.length, 0);
});
test('malformed bodies and identifiers are refused before RPC calls', async () => {
  for (const input of [null, [], { q: 12 }, { q: 'a'.repeat(61) }, { q: 'a\nb' }, { doctorId: 'PEACE' }, { clinicId: [] }, { cursor: [] }]) {
    assert.equal((await invoke(input)).status, 400);
    assert.equal(calls.length, 0);
  }
  assert.equal((await invoke({}, { badJson: true })).status, 400);
});
test('database refusal is fail-closed and does not expose SQL error details', async () => {
  for (const [code, status, message] of [['42501', 403, 'ADMIN_DIRECTORY_FORBIDDEN'], ['22023', 400, 'INVALID_CURSOR'],
    ['PGRST202', 503, 'missing function'], ['P0001', 503, 'DIRECTORY_AUDIT_UNAVAILABLE'], ['XX000', 502, 'private diagnostic']]) {
    const result = await invoke({}, { reply: { status: 400, body: { code, message, details: 'private diagnostic' } } });
    assert.equal(result.status, status);
    assert.ok(!('doctors' in result.body));
    assert.ok(!JSON.stringify(result.body).includes('private diagnostic'));
  }
});
test('network failure returns a bounded directory error', async () => {
  const result = await invoke({}, { reply: new Error('private connection details') });
  assert.equal(result.status, 502);
  assert.ok(!JSON.stringify(result.body).includes('private connection'));
});

test('the overview route sends no parameters, only the user token, to a fixed RPC', async () => {
  const result = await invoke({ q: 'ignored', doctorId: '10000000-0000-4000-8000-000000000001' }, { path: '/api/admin/directory-overview', reply: { body: { totals: {}, clinics: [], truncated: false } } });
  assert.equal(result.status, 200);
  assert.equal(result.headers['Cache-Control'], 'no-store');
  assert.equal(calls[0].url, 'https://directory-test.invalid/rest/v1/rpc/admin_directory_overview');
  assert.equal(calls[0].body, '{}');
  assert.equal(calls[0].headers.Authorization, 'Bearer example-user-token');
  assert.ok(!JSON.stringify(calls).includes('example-secret-must-not-be-used'));
  const denied = await invoke({}, { path: '/api/admin/directory-overview', admin: false });
  assert.equal(denied.status, 403);
  assert.equal(calls.length, 0);
  const wrongMethod = await invoke({}, { path: '/api/admin/directory-overview', method: 'GET' });
  assert.equal(wrongMethod.status, 405);
});
