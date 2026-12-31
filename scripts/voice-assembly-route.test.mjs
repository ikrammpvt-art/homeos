// The AssemblyAI consultation assembly routes (/api/ai-voice/assembly/start and /status) with
// fake Supabase REST/Storage, fake AssemblyAI answers and the real auth gate + route wiring.
// Nothing leaves this machine. Run from the project root:
//   npx -p node@22.23.4 node --test scripts/voice-assembly-route.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

process.env.SUPABASE_A_URL = 'https://fake-project.supabase.test';
process.env.SUPABASE_A_SECRET_KEY = 'fake-secret';
process.env.SUPABASE_A_PUBLISHABLE_KEY = 'fake-publishable';
process.env.ASSEMBLYAI_API_KEY = 'super-secret-assembly-key';
process.env.ASSEMBLYAI_BASE_URL = 'https://assembly.fake.test';
process.env.OPENAI_API_KEY = 'fake-openai';
delete process.env.GEMINI_API_KEY;

const { handleRepertoryApi } = await import('../server/repertoryApi.js');
const { resetRateLimits, limitFor } = await import('../server/authGate.js');
const { resetGeminiModelCache } = await import('../server/geminiModels.js');

const KEY = 'super-secret-assembly-key';
const BASE = 'https://assembly.fake.test';
const CLINIC_A = '11111111-1111-4111-8111-111111111111';
const CLINIC_B = '22222222-2222-4222-8222-222222222222';
const PATIENT_A = '55555555-5555-4555-8555-555555555555';
const PATIENT_B = '66666666-6666-4666-8666-666666666666';
const VISIT_A = '33333333-3333-4333-8333-333333333333';
const VISIT_B = '77777777-7777-4777-8777-777777777777';
const SESSION_A = '44444444-4444-4444-8444-444444444444';
const JOB_ID = '88888888-8888-4888-8888-888888888888';
const USER_DOCTOR = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_RECEPTION = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const USER_OTHER = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const USER_ADMIN = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const USERS = {
  doctor: { id: USER_DOCTOR, role: 'doctor', clinic: CLINIC_A, code: 'TESTCL', name: 'Test Clinic' },
  reception: { id: USER_RECEPTION, role: 'receptionist', clinic: CLINIC_A, code: 'TESTCL', name: 'Test Clinic' },
  otherdoctor: { id: USER_OTHER, role: 'doctor', clinic: CLINIC_B, code: 'OTHERCL', name: 'Other Clinic' },
  admin: { id: USER_ADMIN, role: 'platform_admin', clinic: '', code: '', name: '' },
};

const realFetch = globalThis.fetch;
const realLog = console.log;
const realWarn = console.warn;
const realError = console.error;
let logs = [];
console.log = (...args) => { logs.push(args.map(String).join(' ')); };
console.warn = (...args) => { logs.push(args.map(String).join(' ')); };
console.error = (...args) => { logs.push(args.map(String).join(' ')); };
test.after(() => {
  globalThis.fetch = realFetch;
  console.log = realLog;
  console.warn = realWarn;
  console.error = realError;
});

const jsonResponse = (body, { ok = true, status = 200 } = {}) => ({
  ok,
  status,
  json: async () => body,
  text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  arrayBuffer: async () => {
    if (!Buffer.isBuffer(body)) throw new Error('not binary');
    return body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength);
  },
});
const binaryResponse = buffer => ({
  ok: true,
  status: 200,
  text: async () => '',
  arrayBuffer: async () => buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength),
});
const notFoundResponse = () => ({
  ok: false,
  status: 404,
  text: async () => '{"error":"not found"}',
  arrayBuffer: async () => { throw new Error('no body'); },
});

function headerValue(headers, name) {
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers || {})) {
    if (key.toLowerCase() === target) return value;
  }
  return undefined;
}

function parseBody(opts) {
  if (typeof opts.body !== 'string') return opts.body;
  try { return JSON.parse(opts.body); } catch { return opts.body; }
}

const state = {};
function resetState() {
  Object.assign(state, {
    visits: new Map([[VISIT_A, { id: VISIT_A, clinic_id: CLINIC_A, patient_id: PATIENT_A }]]),
    jobs: new Map(),
    staging: new Map(),
    calls: {
      visits: [], jobInserts: [], jobPatches: [], jobSelects: [],
      storageGet: [], storageDelete: [],
      upload: [], transcript: [], fetchTranscript: [], deleteTranscript: [],
      geminiModels: [], gemini: [],
    },
    geminiMode: 'ok',
    geminiAnswer: null,
    geminiHold: null,
    assembly: {
      upload: () => jsonResponse({ upload_url: 'https://cdn.assembly.fake/upload/1' }),
      submit: () => jsonResponse({ id: 'prov-job-1', status: 'queued' }),
      fetch: () => jsonResponse({ id: 'prov-job-1', status: 'processing' }),
      delete: () => jsonResponse({}),
    },
    fail: { visitLookup: false, jobInsert: false, jobLookup: false, jobPatch: false },
    storageGetHook: null,
  });
}

globalThis.fetch = async (rawUrl, opts = {}) => {
  const url = new URL(String(rawUrl));
  const method = String(opts.method || 'GET').toUpperCase();
  const headers = opts.headers || {};

  if (url.origin === 'https://fake-project.supabase.test') {
    if (url.pathname === '/auth/v1/user') {
      const token = String(headerValue(headers, 'authorization') || '').replace(/^Bearer\s+/i, '');
      const user = USERS[token];
      if (!user) return jsonResponse({ message: 'bad token' }, { ok: false, status: 401 });
      return jsonResponse({ id: user.id, email: `${token}@example.test`, user_metadata: {} });
    }
    if (url.pathname === '/rest/v1/clinic_members') {
      const userId = String(url.searchParams.get('user_id') || '').replace(/^eq\./, '');
      const user = Object.values(USERS).find(u => u.id === userId);
      if (!user) return jsonResponse([]);
      return jsonResponse([{
        role: user.role,
        clinic_id: user.clinic,
        clinics: { code: user.code, name: user.name },
      }]);
    }
    if (url.pathname === '/rest/v1/platform_admins') {
      const userId = String(url.searchParams.get('user_id') || '').replace(/^eq\./, '');
      const user = Object.values(USERS).find(u => u.id === userId);
      return jsonResponse(user?.role === 'platform_admin' ? [{ user_id: user.id }] : []);
    }
    if (url.pathname === '/rest/v1/access_pins') return jsonResponse([{ email: 'x' }]);
    if (url.pathname === '/rest/v1/suspended_users') return jsonResponse([]);

    if (url.pathname === '/rest/v1/visits' && method === 'GET') {
      state.calls.visits.push({ url: String(rawUrl), headers });
      if (state.fail.visitLookup) return jsonResponse({ message: 'down' }, { ok: false, status: 500 });
      const id = String(url.searchParams.get('id') || '').replace(/^eq\./, '');
      const clinicId = String(url.searchParams.get('clinic_id') || '').replace(/^eq\./, '');
      const rows = [...state.visits.values()]
        .filter(v => v.id === id && v.clinic_id === clinicId)
        .map(v => ({ id: v.id, clinic_id: v.clinic_id, patient_id: v.patient_id }));
      return jsonResponse(rows);
    }

    if (url.pathname === '/rest/v1/voice_diarization_jobs') {
      if (method === 'POST') {
        const body = parseBody(opts);
        state.calls.jobInserts.push({ url: String(rawUrl), headers, body });
        if (state.fail.jobInsert) return jsonResponse({ message: 'down' }, { ok: false, status: 500 });
        state.jobs.set(body.id, {
          provider_job_id: null,
          error_code: null,
          result_turns: null,
          result_language: null,
          expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
          ...body,
        });
        return jsonResponse(null, { status: 201 });
      }
      if (method === 'GET') {
        state.calls.jobSelects.push({ url: String(rawUrl), headers });
        if (state.fail.jobLookup) return jsonResponse({ message: 'down' }, { ok: false, status: 500 });
        const id = String(url.searchParams.get('id') || '').replace(/^eq\./, '');
        const clinicId = String(url.searchParams.get('clinic_id') || '').replace(/^eq\./, '');
        const job = state.jobs.get(id);
        return jsonResponse(job && job.clinic_id === clinicId ? [job] : []);
      }
      if (method === 'PATCH') {
        const id = String(url.searchParams.get('id') || '').replace(/^eq\./, '');
        const body = parseBody(opts);
        state.calls.jobPatches.push({ id, body, headers, url: String(rawUrl) });
        if (state.fail.jobPatch) return jsonResponse({ message: 'down' }, { ok: false, status: 500 });
        const job = state.jobs.get(id);
        if (job) Object.assign(job, body);
        return jsonResponse(null, { status: 204 });
      }
    }

    if (url.pathname.startsWith('/storage/v1/object/') && method === 'GET') {
      const rest = url.pathname.slice('/storage/v1/object/'.length);
      const slash = rest.indexOf('/');
      const bucket = decodeURIComponent(rest.slice(0, slash));
      const name = rest.slice(slash + 1).split('/').map(decodeURIComponent).join('/');
      state.calls.storageGet.push({ bucket, name, headers });
      if (bucket !== 'voice-staging') return jsonResponse({ message: 'bad bucket' }, { ok: false, status: 400 });
      if (typeof state.storageGetHook === 'function') await state.storageGetHook(name);
      const buffer = state.staging.get(name);
      return buffer ? binaryResponse(buffer) : notFoundResponse();
    }

    if (url.pathname.startsWith('/storage/v1/object/') && method === 'DELETE') {
      const bucket = decodeURIComponent(url.pathname.slice('/storage/v1/object/'.length));
      const body = parseBody(opts);
      state.calls.storageDelete.push({ bucket, prefixes: body?.prefixes, headers });
      for (const name of body?.prefixes || []) state.staging.delete(name);
      return jsonResponse([{ name: 'deleted' }]);
    }
  }

  if (url.origin === BASE) {
    if (url.pathname === '/v2/upload' && method === 'POST') {
      state.calls.upload.push({ url: String(rawUrl), headers, body: opts.body });
      return state.assembly.upload({ headers, body: opts.body });
    }
    if (url.pathname === '/v2/transcript' && method === 'POST') {
      const payload = JSON.parse(opts.body);
      state.calls.transcript.push({ url: String(rawUrl), headers, payload, rawBody: opts.body });
      return state.assembly.submit({ headers, payload });
    }
    if (url.pathname.startsWith('/v2/transcript/')) {
      const id = decodeURIComponent(url.pathname.slice('/v2/transcript/'.length));
      if (method === 'GET') {
        state.calls.fetchTranscript.push({ id, url: String(rawUrl), headers });
        return state.assembly.fetch({ id, headers });
      }
      if (method === 'DELETE') {
        state.calls.deleteTranscript.push({ id, url: String(rawUrl), headers });
        return state.assembly.delete({ id, headers });
      }
    }
  }

  if (url.origin === 'https://generativelanguage.googleapis.com') {
    if (url.pathname === '/v1beta/models' && method === 'GET') {
      state.calls.geminiModels.push({ url: String(rawUrl), headers });
      return jsonResponse({
        models: [{
          name: 'models/gemini-2.5-flash',
          supportedGenerationMethods: ['generateContent'],
          outputTokenLimit: 65536,
        }],
      });
    }
    if (url.pathname.endsWith(':generateContent') && method === 'POST') {
      state.calls.gemini.push({ url: String(rawUrl), headers, body: JSON.parse(opts.body) });
      if (typeof state.geminiHold === 'function') await state.geminiHold();
      if (state.geminiMode === 'http-error') {
        return jsonResponse({
          error: { message: `secret-provider-detail ${KEY}`, status: 'INTERNAL' },
        }, { ok: false, status: 503 });
      }
      if (state.geminiMode === 'bad-json') {
        return jsonResponse({
          candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'not json secret-provider-detail' }] } }],
        });
      }
      const text = typeof state.geminiAnswer === 'string'
        ? state.geminiAnswer
        : JSON.stringify(state.geminiAnswer);
      return jsonResponse({
        candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }],
      });
    }
  }

  throw new Error(`unexpected fetch in test: ${method} ${rawUrl}`);
};

async function withGeminiKey(fn) {
  const prev = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'super-secret-gemini-key';
  resetGeminiModelCache();
  try {
    return await fn();
  } finally {
    if (prev === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prev;
    resetGeminiModelCache();
  }
}

function fakeReq(method, url, body, token = 'doctor') {
  const chunks = body === undefined ? [] : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))];
  const req = Readable.from(chunks);
  req.method = method;
  req.url = url;
  req.headers = { 'content-type': 'application/json' };
  if (token) req.headers.authorization = `Bearer ${token}`;
  req.socket = { remoteAddress: '127.0.0.1' };
  return req;
}

function call(method, url, body, token) {
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200, headers: {}, headersSent: false, writableEnded: false,
      setHeader(k, v) { this.headers[k] = v; },
      writeHead(s, h) { this.statusCode = s; Object.assign(this.headers, h || {}); this.headersSent = true; },
      end(b) {
        this.writableEnded = true;
        const raw = String(b ?? '');
        assert.equal(raw.includes(KEY), false, 'response must never include the API key');
        assert.equal(raw.includes('secret-provider-detail'), false, 'response must never include provider text');
        let parsed = null;
        try { parsed = JSON.parse(b || 'null'); } catch { /* not json */ }
        resolve({ status: this.statusCode, body: parsed, raw, headers: this.headers });
      },
    };
    handleRepertoryApi(fakeReq(method, url, body, token), res, () => reject(new Error('route not handled'))).catch(reject);
  });
}

function makeWav(pcm, { sampleRate = 16000, channels = 1, bitsPerSample = 16 } = {}) {
  const blockAlign = channels * (bitsPerSample / 8);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 4, 'ascii');
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8, 4, 'ascii');
  header.write('fmt ', 12, 4, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * blockAlign, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 4, 'ascii');
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

const validBody = { visitId: VISIT_A, sessionId: SESSION_A, pieceCount: 2, language: 'en-IN' };

function stagingPaths({ clinic = CLINIC_A, visit = VISIT_A, session = SESSION_A, count = 2 } = {}) {
  return Array.from({ length: count }, (_, i) => `${clinic}/${visit}/${session}/${i}.wav`);
}

function seedStaging(parts = [Buffer.from([1, 2, 3, 4]), Buffer.from([5, 6, 7, 8])]) {
  const paths = stagingPaths({ count: parts.length });
  paths.forEach((name, i) => state.staging.set(name, makeWav(parts[i])));
  return paths;
}

function seedJob(overrides = {}) {
  const job = {
    id: JOB_ID,
    clinic_id: CLINIC_A,
    patient_id: PATIENT_A,
    visit_id: VISIT_A,
    created_by: USER_DOCTOR,
    session_id: SESSION_A,
    piece_count: 2,
    language: 'en-IN',
    provider_job_id: 'prov-job-1',
    status: 'processing',
    error_code: null,
    result_turns: null,
    result_language: null,
    expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    ...overrides,
  };
  state.jobs.set(job.id, job);
  return job;
}

function assertNoSecretLeak(r, label = 'response') {
  assert.equal(r.raw.includes(KEY), false, `${label} must never include the API key`);
  assert.equal(r.raw.includes('secret-provider-detail'), false, `${label} must never include provider text`);
}

test.beforeEach(() => {
  resetRateLimits();
  resetState();
  logs = [];
  process.env.ASSEMBLYAI_API_KEY = KEY;
  process.env.ASSEMBLYAI_BASE_URL = BASE;
  process.env.OPENAI_API_KEY = 'fake-openai';
});

test.afterEach(() => {
  const all = logs.join('\n');
  assert.equal(all.includes(KEY), false, 'API key must never be logged');
  assert.equal(all.includes('secret-provider-detail'), false, 'provider body must never be logged');
});

test('start and status need a signed-in doctor; receptionist is refused before any work', async () => {
  seedStaging();
  let r = await call('POST', '/api/ai-voice/assembly/start', validBody, null);
  assert.equal(r.status, 401);
  assert.equal(r.body.error, 'AUTH_REQUIRED');
  r = await call('GET', `/api/ai-voice/assembly/status?jobId=${JOB_ID}`, undefined, null);
  assert.equal(r.status, 401);

  r = await call('POST', '/api/ai-voice/assembly/start', validBody, 'reception');
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'FORBIDDEN_ROLE');
  r = await call('GET', `/api/ai-voice/assembly/status?jobId=${JOB_ID}`, undefined, 'reception');
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'FORBIDDEN_ROLE');

  assert.equal(state.calls.storageGet.length, 0);
  assert.equal(state.calls.upload.length, 0);
  assert.equal(state.calls.transcript.length, 0);
  assert.equal(state.calls.jobInserts.length, 0);
});

test('a signed-in platform admin without a clinic is refused with 403 NO_CLINIC', async () => {
  seedStaging();
  let r = await call('POST', '/api/ai-voice/assembly/start', validBody, 'admin');
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'NO_CLINIC');
  r = await call('GET', `/api/ai-voice/assembly/status?jobId=${JOB_ID}`, undefined, 'admin');
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'NO_CLINIC');
  assert.equal(state.calls.storageGet.length, 0);
  assert.equal(state.calls.upload.length, 0);
  assert.equal(state.calls.jobInserts.length, 0);
});

test('wrong methods are refused with 405 and no work', async () => {
  let r = await call('GET', '/api/ai-voice/assembly/start');
  assert.equal(r.status, 405);
  assert.equal(r.body.error, 'METHOD_NOT_ALLOWED');
  r = await call('POST', `/api/ai-voice/assembly/status?jobId=${JOB_ID}`, {});
  assert.equal(r.status, 405);
  assert.equal(r.body.error, 'METHOD_NOT_ALLOWED');
  assert.equal(state.calls.storageGet.length, 0);
  assert.equal(state.calls.upload.length, 0);
});

test('limitFor gives assembly start and status their own limits', () => {
  assert.deepEqual(limitFor('/api/ai-voice/assembly/start', 'POST'), { name: 'ai-assembly-start', limit: 20 });
  assert.deepEqual(limitFor('/api/ai-voice/assembly/status', 'GET'), { name: 'ai-assembly-status', limit: 240 });
});

test('voice status reports assemblyKeySet true/false and never leaks the key', async () => {
  let r = await call('GET', '/api/ai-voice/status');
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.body).sort(), [
    'assemblyKeySet', 'geminiKeySet', 'success', 'transcriber',
  ]);
  assert.equal(r.body.assemblyKeySet, true);
  assert.equal(r.body.transcriber, 'assemblyai');
  assert.equal(r.raw.includes(KEY), false);

  process.env.ASSEMBLYAI_API_KEY = '';
  r = await call('GET', '/api/ai-voice/status');
  assert.equal(r.status, 200);
  assert.equal(r.body.assemblyKeySet, false);
  assert.equal(r.body.transcriber, 'assemblyai');
});

test('missing key returns 503 before any provider, storage or job call', async () => {
  delete process.env.ASSEMBLYAI_API_KEY;
  seedStaging();
  const r = await call('POST', '/api/ai-voice/assembly/start', validBody);
  assert.equal(r.status, 503);
  assert.deepEqual(r.body, {
    success: false,
    notSetUp: true,
    error: 'The speech service is not set up on the server.',
  });
  assert.equal(state.calls.upload.length, 0);
  assert.equal(state.calls.transcript.length, 0);
  assert.equal(state.calls.storageGet.length, 0);
  assert.equal(state.calls.storageDelete.length, 0);
  assert.equal(state.calls.jobInserts.length, 0);
  assert.equal(state.calls.jobPatches.length, 0);
});

test('malformed body, UUIDs, pieceCount and language are refused with 400', async () => {
  const badBodies = [
    '{not json',
    { ...validBody, visitId: 'not-a-uuid' },
    { ...validBody, sessionId: 'nope' },
    { ...validBody, visitId: PATIENT_A, sessionId: 'bad' },
    { ...validBody, pieceCount: 0 },
    { ...validBody, pieceCount: 501 },
    { ...validBody, pieceCount: 1.5 },
    { ...validBody, pieceCount: '2' },
    { ...validBody, language: 123 },
    { ...validBody, language: 'abcdefghijklm' },
  ];
  for (const body of badBodies) {
    const r = await call('POST', '/api/ai-voice/assembly/start', body);
    assert.equal(r.status, 400, `body ${JSON.stringify(body)}`);
    assert.equal(r.body.success, false);
  }
  const tooBig = await call('POST', '/api/ai-voice/assembly/start', {
    ...validBody, pad: 'x'.repeat(17 * 1024),
  });
  assert.equal(tooBig.status, 413);
  assert.equal(state.calls.storageGet.length, 0);
  assert.equal(state.calls.jobInserts.length, 0);
});

test('visit lookup failure is 502; foreign or missing visit is 404 with no storage or provider calls', async () => {
  seedStaging();
  state.fail.visitLookup = true;
  let r = await call('POST', '/api/ai-voice/assembly/start', validBody);
  assert.equal(r.status, 502);
  assert.equal(r.body.error, 'LOOKUP_FAILED');
  assert.equal(state.calls.storageGet.length, 0);
  assert.equal(state.calls.jobInserts.length, 0);

  resetState();
  seedStaging();
  state.visits.set(VISIT_B, { id: VISIT_B, clinic_id: CLINIC_B, patient_id: PATIENT_B });
  r = await call('POST', '/api/ai-voice/assembly/start', { ...validBody, visitId: VISIT_B });
  assert.equal(r.status, 404);
  assert.deepEqual(r.body, {
    success: false,
    error: 'VISIT_NOT_FOUND',
    message: 'That visit was not found.',
  });
  assert.equal(state.calls.storageGet.length, 0);
  assert.equal(state.calls.upload.length, 0);
  assert.equal(state.calls.jobInserts.length, 0);

  r = await call('POST', '/api/ai-voice/assembly/start', {
    ...validBody, visitId: '99999999-9999-4999-8999-999999999999',
  });
  assert.equal(r.status, 404);
  assert.equal(r.body.error, 'VISIT_NOT_FOUND');
});

test('missing piece gives 409 and keeps the remaining pieces, no job or provider call', async () => {
  const paths = seedStaging();
  state.staging.delete(paths[1]);
  const r = await call('POST', '/api/ai-voice/assembly/start', validBody);
  assert.equal(r.status, 409);
  assert.equal(r.body.error, 'AUDIO_PIECES_MISSING');
  assert.deepEqual(state.calls.storageGet.map(c => c.name), paths);
  assert.equal(state.calls.upload.length, 0);
  assert.equal(state.calls.transcript.length, 0);
  assert.equal(state.calls.jobInserts.length, 0);
  assert.equal(state.calls.storageDelete.length, 0);
  assert.equal(state.staging.has(paths[0]), true);
  assert.equal(state.staging.has(paths[1]), false);
});

test('bad or mismatched WAV pieces give 422 and delete the staging pieces', async () => {
  let paths = seedStaging();
  state.staging.set(paths[0], Buffer.from('not a wav file'));
  let r = await call('POST', '/api/ai-voice/assembly/start', validBody);
  assert.equal(r.status, 422);
  assert.equal(r.body.error, 'BAD_AUDIO');
  assert.equal(state.calls.upload.length, 0);
  assert.equal(state.calls.jobInserts.length, 0);
  assert.equal(state.calls.storageDelete.length, 1);
  assert.equal(state.calls.storageDelete[0].bucket, 'voice-staging');
  assert.deepEqual(state.calls.storageDelete[0].prefixes, paths);

  resetState();
  paths = stagingPaths();
  state.staging.set(paths[0], makeWav(Buffer.from([1, 2]), { sampleRate: 16000 }));
  state.staging.set(paths[1], makeWav(Buffer.from([3, 4]), { sampleRate: 44100 }));
  r = await call('POST', '/api/ai-voice/assembly/start', validBody);
  assert.equal(r.status, 422);
  assert.equal(r.body.error, 'BAD_AUDIO');
  assert.equal(state.calls.storageDelete.length, 1);
  assert.deepEqual(state.calls.storageDelete[0].prefixes, paths);
});

test('job insert failure returns 502 SAVE_FAILED and cleans staging without provider calls', async () => {
  const paths = seedStaging();
  state.fail.jobInsert = true;
  const r = await call('POST', '/api/ai-voice/assembly/start', validBody);
  assert.equal(r.status, 502);
  assert.equal(r.body.error, 'SAVE_FAILED');
  assert.equal(state.calls.jobInserts.length, 1);
  assert.equal(state.calls.upload.length, 0);
  assert.equal(state.calls.transcript.length, 0);
  assert.equal(state.calls.storageDelete.length, 1);
  assert.deepEqual(state.calls.storageDelete[0].prefixes, paths);
});

test('start downloads and joins pieces, submits one STT-3.7 diarization job, saves it and returns 202', async () => {
  const paths = seedStaging();
  // clinicId/patientId in the body are ignored: identity comes only from the token + DB visit row.
  const r = await call('POST', '/api/ai-voice/assembly/start', {
    ...validBody, clinicId: CLINIC_B, patientId: PATIENT_B,
  });
  assert.equal(r.status, 202);
  assert.equal(r.body.success, true);
  assert.equal(r.body.status, 'queued');
  assert.match(r.body.jobId, UUID_RE);
  assert.deepEqual(Object.keys(r.body).sort(), ['jobId', 'status', 'success']);

  assert.deepEqual(state.calls.storageGet.map(c => c.name), paths);
  for (const c of state.calls.storageGet) assert.equal(c.bucket, 'voice-staging');

  assert.equal(state.calls.upload.length, 1);
  const wav = state.calls.upload[0].body;
  assert.ok(Buffer.isBuffer(wav));
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
  assert.equal(wav.indexOf('RIFF'), 0);
  assert.equal(wav.lastIndexOf('RIFF'), 0);
  assert.equal(wav.length, 44 + 8);
  assert.equal(wav.readUInt32LE(40), 8);
  assert.deepEqual(wav.subarray(44), Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]));
  assert.equal(headerValue(state.calls.upload[0].headers, 'authorization'), KEY);
  assert.equal(headerValue(state.calls.upload[0].headers, 'content-type'), 'audio/wav');

  assert.equal(state.calls.transcript.length, 1);
  assert.equal(headerValue(state.calls.transcript[0].headers, 'authorization'), KEY);
  assert.equal(headerValue(state.calls.transcript[0].headers, 'content-type'), 'application/json');
  assert.deepEqual(state.calls.transcript[0].payload, {
    audio_url: 'https://cdn.assembly.fake/upload/1',
    speech_models: ['assemblyai-stt-3-7'],
    speaker_labels: true,
    speaker_options: { include_speaker_confidence: true },
    language_codes: ['hi', 'en'],
  });

  assert.equal(state.calls.jobInserts.length, 1);
  const insert = state.calls.jobInserts[0];
  assert.equal(insert.url, 'https://fake-project.supabase.test/rest/v1/voice_diarization_jobs');
  assert.equal(headerValue(insert.headers, 'prefer'), 'return=minimal');
  assert.deepEqual(insert.body, {
    id: r.body.jobId,
    clinic_id: CLINIC_A,
    patient_id: PATIENT_A,
    visit_id: VISIT_A,
    created_by: USER_DOCTOR,
    session_id: SESSION_A,
    piece_count: 2,
    language: 'en-IN',
    status: 'uploading',
  });

  assert.equal(state.calls.jobPatches.length, 1);
  assert.equal(state.calls.jobPatches[0].id, r.body.jobId);
  assert.equal(headerValue(state.calls.jobPatches[0].headers, 'prefer'), 'return=minimal');
  assert.deepEqual(state.calls.jobPatches[0].body, { provider_job_id: 'prov-job-1', status: 'queued' });
  const row = state.jobs.get(r.body.jobId);
  assert.equal(row.clinic_id, CLINIC_A);
  assert.equal(row.patient_id, PATIENT_A);
  assert.equal(row.visit_id, VISIT_A);
  assert.equal(row.created_by, USER_DOCTOR);
  assert.equal(row.status, 'queued');
  assert.equal(row.provider_job_id, 'prov-job-1');

  assert.equal(state.calls.storageDelete.length, 0);
  assert.equal(state.calls.deleteTranscript.length, 0);
  assertNoSecretLeak(r);
  const startLog = logs.find(line => line.includes('[AI Voice assembly] started'));
  assert.ok(startLog, 'start logs a plain timing line');
  assert.match(
    startLog,
    /^\[AI Voice assembly\] started status=queued pieces=2 downloadMs=\d+ joinMs=\d+ providerMs=\d+ totalMs=\d+$/,
  );
});

test('multi-piece start downloads up to 6 pieces in parallel, joins in index order and logs timings', async () => {
  const parts = Array.from({ length: 10 }, (_, i) => Buffer.from([i + 1, i + 101]));
  const paths = seedStaging(parts);
  let active = 0;
  let maxActive = 0;
  state.storageGetHook = async () => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    await new Promise(resolve => setTimeout(resolve, 15));
    active -= 1;
  };
  const r = await call('POST', '/api/ai-voice/assembly/start', { ...validBody, pieceCount: parts.length });
  assert.equal(r.status, 202);
  assert.equal(r.body.success, true);
  assert.equal(state.calls.storageGet.length, parts.length);
  assert.deepEqual(
    state.calls.storageGet.map(c => c.name).sort(),
    paths.slice().sort(),
    'every staging piece is downloaded once',
  );
  assert.equal(maxActive, 6, 'downloads are bounded to 6 at a time');
  assert.equal(state.calls.upload.length, 1);
  const wav = state.calls.upload[0].body;
  assert.equal(wav.length, 44 + parts.length * 2);
  assert.deepEqual(wav.subarray(44), Buffer.concat(parts), 'pieces are joined in index order');
  assert.equal(state.calls.storageDelete.length, 0);
  const startLog = logs.find(line => line.includes('[AI Voice assembly] started'));
  assert.match(
    startLog,
    /^\[AI Voice assembly\] started status=queued pieces=10 downloadMs=\d+ joinMs=\d+ providerMs=\d+ totalMs=\d+$/,
  );
});

test('missing piece in a multi-piece start returns 409, leaves staging untouched and starts no job', async () => {
  const parts = Array.from({ length: 8 }, (_, i) => Buffer.from([i + 1]));
  const paths = seedStaging(parts);
  const missingPath = paths[3];
  state.staging.delete(missingPath);
  state.storageGetHook = async () => {
    await new Promise(resolve => setTimeout(resolve, 10));
  };
  const r = await call('POST', '/api/ai-voice/assembly/start', { ...validBody, pieceCount: parts.length });
  assert.equal(r.status, 409);
  assert.equal(r.body.error, 'AUDIO_PIECES_MISSING');
  assert.equal(state.calls.upload.length, 0);
  assert.equal(state.calls.transcript.length, 0);
  assert.equal(state.calls.jobInserts.length, 0);
  assert.equal(state.calls.storageDelete.length, 0);
  for (const path of paths) {
    assert.equal(state.staging.has(path), path !== missingPath, path);
  }
});

test('start keeps provider processing status and defaults unknown provider status to queued', async () => {
  seedStaging([Buffer.from([1, 2])]);
  state.assembly.submit = () => jsonResponse({ id: 'prov-job-2', status: 'processing' });
  let r = await call('POST', '/api/ai-voice/assembly/start', { ...validBody, pieceCount: 1 });
  assert.equal(r.status, 202);
  assert.equal(r.body.status, 'processing');
  assert.equal(state.calls.jobPatches[0].body.status, 'processing');

  resetState();
  seedStaging([Buffer.from([1, 2])]);
  state.assembly.submit = () => jsonResponse({ id: 'prov-job-3', status: 'weird' });
  r = await call('POST', '/api/ai-voice/assembly/start', { ...validBody, pieceCount: 1 });
  assert.equal(r.status, 202);
  assert.equal(r.body.status, 'queued');
  assert.equal(state.calls.jobPatches[0].body.status, 'queued');
});

test('start provider failures map to plain fixed errors, mark the job failed, clean staging, never leak', async () => {
  const scenarios = [
    {
      name: 'rejected 400',
      setup: () => {
        state.assembly.submit = () => jsonResponse({ error: `secret-provider-detail ${KEY}` }, { ok: false, status: 400 });
      },
      status: 422,
      body: { success: false, rejected: true, error: 'The speech service could not read this recording.' },
      code: 'REJECTED',
    },
    {
      name: 'busy 429',
      setup: () => {
        state.assembly.submit = () => jsonResponse({ error: `secret-provider-detail ${KEY}` }, { ok: false, status: 429 });
      },
      status: 429,
      body: { success: false, busy: true, retry: true, error: 'The speech service is busy. Try again in a moment.' },
      code: 'BUSY',
      retryAfterHeader: true,
    },
    {
      name: 'server 503',
      setup: () => {
        state.assembly.submit = () => jsonResponse({ error: `secret-provider-detail ${KEY}` }, { ok: false, status: 503 });
      },
      status: 502,
      body: { success: false, retry: true, error: 'The speech service did not answer. Try again.' },
      code: 'PROVIDER_ERROR',
    },
    {
      name: 'network error',
      setup: () => {
        state.assembly.upload = () => { throw new Error(`secret-provider-detail ${KEY}`); };
      },
      status: 502,
      body: { success: false, retry: true, error: 'The speech service did not answer. Try again.' },
      code: 'PROVIDER_ERROR',
    },
    {
      name: 'key refused 401',
      setup: () => {
        state.assembly.upload = () => jsonResponse({ error: `secret-provider-detail ${KEY}` }, { ok: false, status: 401 });
      },
      status: 503,
      body: { success: false, notSetUp: true, error: 'The speech service is not set up on the server.' },
      code: 'NOT_SET_UP',
    },
  ];

  for (const scenario of scenarios) {
    resetRateLimits();
    resetState();
    logs = [];
    const paths = seedStaging();
    scenario.setup();
    const r = await call('POST', '/api/ai-voice/assembly/start', validBody);
    assert.equal(r.status, scenario.status, scenario.name);
    assert.deepEqual(r.body, scenario.body, scenario.name);
    if (scenario.retryAfterHeader) {
      assert.ok(Number(r.headers['Retry-After']) >= 20, scenario.name);
    } else {
      assert.equal(r.headers['Retry-After'], undefined, scenario.name);
    }
    assert.equal(state.calls.jobInserts.length, 1, scenario.name);
    assert.equal(state.calls.jobPatches.length, 1, scenario.name);
    assert.equal(state.calls.jobPatches[0].body.status, 'failed', scenario.name);
    assert.equal(state.calls.jobPatches[0].body.error_code, scenario.code, scenario.name);
    assert.equal(state.calls.storageDelete.length, 1, scenario.name);
    assert.deepEqual(state.calls.storageDelete[0].prefixes, paths, scenario.name);
    assert.equal(state.calls.deleteTranscript.length, 0, scenario.name);
    const row = [...state.jobs.values()][0];
    assert.equal(row.status, 'failed', scenario.name);
    assertNoSecretLeak(r, scenario.name);
    assert.equal(logs.join('\n').includes(KEY), false, `${scenario.name} log leak`);
    assert.equal(logs.join('\n').includes('secret-provider-detail'), false, `${scenario.name} log leak`);
  }
});

test('status validates jobId, checks lookup, and returns 404 for a missing or other-clinic job', async () => {
  let r = await call('GET', '/api/ai-voice/assembly/status?jobId=not-a-uuid');
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'BAD_JOB_ID');
  r = await call('GET', '/api/ai-voice/assembly/status');
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'BAD_JOB_ID');

  state.fail.jobLookup = true;
  r = await call('GET', `/api/ai-voice/assembly/status?jobId=${JOB_ID}`);
  assert.equal(r.status, 502);
  assert.equal(r.body.error, 'LOOKUP_FAILED');

  resetState();
  r = await call('GET', `/api/ai-voice/assembly/status?jobId=${JOB_ID}`);
  assert.equal(r.status, 404);
  assert.equal(r.body.error, 'JOB_NOT_FOUND');

  seedJob({ clinic_id: CLINIC_B, patient_id: PATIENT_B, visit_id: VISIT_B });
  r = await call('GET', `/api/ai-voice/assembly/status?jobId=${JOB_ID}`);
  assert.equal(r.status, 404);
  assert.equal(r.body.error, 'JOB_NOT_FOUND');
  assert.equal(state.calls.fetchTranscript.length, 0);
  assert.equal(state.calls.jobPatches.length, 0);
});

test('status returns cached uploading and failed states without provider or storage calls', async () => {
  seedJob({ status: 'uploading', provider_job_id: null });
  let r = await call('GET', `/api/ai-voice/assembly/status?jobId=${JOB_ID}`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { success: true, status: 'uploading' });

  seedJob({ status: 'failed', error_code: 'NO_SPEECH' });
  r = await call('GET', `/api/ai-voice/assembly/status?jobId=${JOB_ID}`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { success: true, status: 'failed', errorCode: 'NO_SPEECH' });

  seedJob({ status: 'failed', error_code: null });
  r = await call('GET', `/api/ai-voice/assembly/status?jobId=${JOB_ID}`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { success: true, status: 'failed', errorCode: 'PROVIDER_ERROR' });

  assert.equal(state.calls.fetchTranscript.length, 0);
  assert.equal(state.calls.storageGet.length, 0);
  assert.equal(state.calls.storageDelete.length, 0);
  assert.equal(state.calls.jobPatches.length, 0);
});

test('queued job polls provider processing, updates the row, and unknown status becomes processing', async () => {
  seedJob({ status: 'queued', provider_job_id: 'prov-job-1' });
  state.assembly.fetch = () => jsonResponse({ id: 'prov-job-1', status: 'processing' });
  let r = await call('GET', `/api/ai-voice/assembly/status?jobId=${JOB_ID}`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { success: true, status: 'processing' });
  assert.equal(state.calls.fetchTranscript.length, 1);
  assert.equal(state.calls.fetchTranscript[0].id, 'prov-job-1');
  assert.equal(headerValue(state.calls.fetchTranscript[0].headers, 'authorization'), KEY);
  assert.equal(state.calls.jobPatches.length, 1);
  assert.deepEqual(state.calls.jobPatches[0].body, { status: 'processing' });
  assert.equal(state.jobs.get(JOB_ID).status, 'processing');
  assert.equal(state.calls.storageDelete.length, 0);
  assert.equal(state.calls.deleteTranscript.length, 0);

  // Job already processing and provider still processing: no redundant PATCH.
  r = await call('GET', `/api/ai-voice/assembly/status?jobId=${JOB_ID}`);
  assert.deepEqual(r.body, { success: true, status: 'processing' });
  assert.equal(state.calls.jobPatches.length, 1);

  // Unknown provider status is normalised to processing.
  state.assembly.fetch = () => jsonResponse({ id: 'prov-job-1', status: 'warming-up' });
  r = await call('GET', `/api/ai-voice/assembly/status?jobId=${JOB_ID}`);
  assert.deepEqual(r.body, { success: true, status: 'processing' });
  assert.equal(state.calls.jobPatches.length, 1);
});

test('status without a provider job id marks the job failed with a fixed code', async () => {
  seedJob({ status: 'processing', provider_job_id: null });
  const r = await call('GET', `/api/ai-voice/assembly/status?jobId=${JOB_ID}`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { success: true, status: 'failed', errorCode: 'PROVIDER_ERROR' });
  assert.equal(state.calls.fetchTranscript.length, 0);
  assert.equal(state.calls.jobPatches.length, 1);
  assert.deepEqual(state.calls.jobPatches[0].body, { status: 'failed', error_code: 'PROVIDER_ERROR' });
});

test('completed job stores ordered turns/language, cleans staging + provider, and repeat status is cached', async () => {
  const paths = seedStaging();
  seedJob({
    status: 'processing',
    provider_job_id: 'prov-job-1',
    language: 'en-IN',
    created_at: new Date(Date.now() - 5000).toISOString(),
  });
  const utterances = [
    { speaker: 'A', text: 'नमस्ते डॉक्टर साहेब', start: 0, end: 1200.4, speaker_confidence: 0.91 },
    { speaker: 'B', text: 'नमस्कार, मला दोन आठवड्यांपासून डोकेदुखी आहे', start: 1300, end: 4200.6, speaker_confidence: 0.88 },
    { speaker: 'A', text: 'ठीक है, और कुछ?', start: 4300, end: 5100 },
  ];
  state.assembly.fetch = () => jsonResponse({
    id: 'prov-job-1', status: 'completed', language_code: 'hi', utterances,
  });
  const expectedTurns = [
    { id: 'turn-1', speakerId: '1', role: 'unknown', text: 'नमस्ते डॉक्टर साहेब', startMs: 0, endMs: 1200, speakerConfidence: 0.91 },
    { id: 'turn-2', speakerId: '2', role: 'unknown', text: 'नमस्कार, मला दोन आठवड्यांपासून डोकेदुखी आहे', startMs: 1300, endMs: 4201, speakerConfidence: 0.88 },
    { id: 'turn-3', speakerId: '1', role: 'unknown', text: 'ठीक है, और कुछ?', startMs: 4300, endMs: 5100 },
  ];

  const r = await call('GET', `/api/ai-voice/assembly/status?jobId=${JOB_ID}`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, {
    success: true,
    status: 'completed',
    turns: expectedTurns,
    language: 'hi',
    model: 'assemblyai-stt-3-7',
  });
  assertNoSecretLeak(r);

  assert.equal(state.calls.jobPatches.length, 1);
  const saved = state.calls.jobPatches[0].body;
  assert.equal(saved.status, 'completed');
  assert.deepEqual(saved.result_turns, expectedTurns);
  assert.equal(saved.result_language, 'hi');
  assert.equal(saved.error_code, null);
  assert.equal(typeof saved.expires_at, 'string');
  const expiresInMs = new Date(saved.expires_at).getTime() - Date.now();
  assert.ok(expiresInMs > 55 * 60 * 1000 && expiresInMs <= 61 * 60 * 1000, 'expires about one hour ahead');

  assert.equal(state.calls.storageDelete.length, 1);
  assert.equal(state.calls.storageDelete[0].bucket, 'voice-staging');
  assert.deepEqual(state.calls.storageDelete[0].prefixes, paths);
  for (const p of paths) assert.equal(state.staging.has(p), false);
  assert.equal(state.calls.deleteTranscript.length, 1);
  assert.equal(state.calls.deleteTranscript[0].id, 'prov-job-1');
  assert.equal(headerValue(state.calls.deleteTranscript[0].headers, 'authorization'), KEY);
  const completedLog = logs.find(line => line.includes('[AI Voice assembly] completed'));
  assert.ok(completedLog, 'completion logs a plain timing line');
  assert.match(completedLog, /^\[AI Voice assembly\] completed turns=3 totalMs=\d+$/);

  const counts = {
    fetch: state.calls.fetchTranscript.length,
    patches: state.calls.jobPatches.length,
    storageGet: state.calls.storageGet.length,
    storageDelete: state.calls.storageDelete.length,
    upload: state.calls.upload.length,
    deleteTranscript: state.calls.deleteTranscript.length,
  };
  state.assembly.fetch = () => { throw new Error('provider must not be called for cached result'); };
  const cached = await call('GET', `/api/ai-voice/assembly/status?jobId=${JOB_ID}`);
  assert.equal(cached.status, 200);
  assert.deepEqual(cached.body, {
    success: true,
    status: 'completed',
    turns: expectedTurns,
    language: 'hi',
    model: 'assemblyai-stt-3-7',
  });
  assert.equal(state.calls.fetchTranscript.length, counts.fetch);
  assert.equal(state.calls.jobPatches.length, counts.patches);
  assert.equal(state.calls.storageGet.length, counts.storageGet);
  assert.equal(state.calls.storageDelete.length, counts.storageDelete);
  assert.equal(state.calls.upload.length, counts.upload);
  assert.equal(state.calls.deleteTranscript.length, counts.deleteTranscript);
});

test('completed provider result with no turns fails NO_SPEECH and cleans staging + provider', async () => {
  const paths = seedStaging();
  seedJob({ status: 'processing' });
  state.assembly.fetch = () => jsonResponse({ status: 'completed', utterances: [], words: [] });
  const r = await call('GET', `/api/ai-voice/assembly/status?jobId=${JOB_ID}`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { success: true, status: 'failed', errorCode: 'NO_SPEECH' });
  assert.deepEqual(state.calls.jobPatches[0].body, { status: 'failed', error_code: 'NO_SPEECH' });
  assert.deepEqual(state.calls.storageDelete[0].prefixes, paths);
  assert.equal(state.calls.deleteTranscript.length, 1);
});

test('oversized completed result fails RESULT_TOO_LARGE and cleans staging + provider', async () => {
  const paths = seedStaging();
  seedJob({ status: 'processing' });
  state.assembly.fetch = () => jsonResponse({
    status: 'completed',
    utterances: [{ speaker: 'A', text: 'x'.repeat(4 * 1024 * 1024 + 1024) }],
  });
  const r = await call('GET', `/api/ai-voice/assembly/status?jobId=${JOB_ID}`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { success: true, status: 'failed', errorCode: 'RESULT_TOO_LARGE' });
  assert.deepEqual(state.calls.jobPatches[0].body, { status: 'failed', error_code: 'RESULT_TOO_LARGE' });
  assert.deepEqual(state.calls.storageDelete[0].prefixes, paths);
  assert.equal(state.calls.deleteTranscript.length, 1);
});

test('provider error status fails PROVIDER_ERROR, cleans up, and never leaks provider text', async () => {
  const paths = seedStaging();
  seedJob({ status: 'processing' });
  state.assembly.fetch = () => jsonResponse({
    id: 'prov-job-1', status: 'error', error: `secret-provider-detail ${KEY}`,
  });
  const r = await call('GET', `/api/ai-voice/assembly/status?jobId=${JOB_ID}`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { success: true, status: 'failed', errorCode: 'PROVIDER_ERROR' });
  assertNoSecretLeak(r);
  assert.deepEqual(state.calls.jobPatches[0].body, { status: 'failed', error_code: 'PROVIDER_ERROR' });
  assert.ok(
    state.calls.jobPatches[0].url.includes('status=in.(uploading,queued,processing)'),
    'failure PATCH only touches open jobs, never a completed job',
  );
  assert.deepEqual(state.calls.storageDelete[0].prefixes, paths);
  assert.equal(state.calls.deleteTranscript.length, 1);
});

test('status provider key refusal fails NOT_SET_UP and cleans staging', async () => {
  const paths = seedStaging();
  seedJob({ status: 'processing' });
  state.assembly.fetch = () => jsonResponse({ error: `secret-provider-detail ${KEY}` }, { ok: false, status: 401 });
  const r = await call('GET', `/api/ai-voice/assembly/status?jobId=${JOB_ID}`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { success: true, status: 'failed', errorCode: 'NOT_SET_UP' });
  assertNoSecretLeak(r);
  assert.deepEqual(state.calls.jobPatches[0].body, { status: 'failed', error_code: 'NOT_SET_UP' });
  assert.deepEqual(state.calls.storageDelete[0].prefixes, paths);
  assert.equal(state.calls.deleteTranscript.length, 0);
});

test('status network error and provider 5xx return 502 retry and leave the job unchanged', async () => {
  const paths = seedStaging();
  seedJob({ status: 'processing' });
  state.assembly.fetch = () => { throw new Error(`secret socket detail ${KEY}`); };
  let r = await call('GET', `/api/ai-voice/assembly/status?jobId=${JOB_ID}`);
  assert.equal(r.status, 502);
  assert.deepEqual(r.body, {
    success: false, retry: true, error: 'The speech service could not be reached. Try again.',
  });
  assertNoSecretLeak(r);
  assert.equal(state.calls.jobPatches.length, 0);
  assert.equal(state.jobs.get(JOB_ID).status, 'processing');
  assert.equal(state.calls.storageDelete.length, 0);
  assert.equal(state.calls.deleteTranscript.length, 0);

  state.assembly.fetch = () => jsonResponse({ error: `secret-provider-detail ${KEY}` }, { ok: false, status: 500 });
  r = await call('GET', `/api/ai-voice/assembly/status?jobId=${JOB_ID}`);
  assert.equal(r.status, 502);
  assert.deepEqual(r.body, {
    success: false, retry: true, error: 'The speech service could not be reached. Try again.',
  });
  assertNoSecretLeak(r);
  assert.equal(state.calls.jobPatches.length, 0);
  assert.equal(state.jobs.get(JOB_ID).status, 'processing');
  assert.equal(state.calls.storageDelete.length, 0);
  assert.equal(state.staging.has(paths[0]), true);
});

test('completed job romanizes non-Latin turns through Gemini, keeps originals, and caches both', async () => {
  await withGeminiKey(async () => {
    const paths = seedStaging();
    seedJob({ status: 'processing', provider_job_id: 'prov-job-1', language: 'en-IN' });
    const utterances = [
      { speaker: 'A', text: 'नमस्ते डॉक्टर साहेब', start: 0, end: 1200, speaker_confidence: 0.91 },
      { speaker: 'B', text: 'मुझे fever भी है', start: 1300, end: 2400 },
      { speaker: 'A', text: 'Take rest', start: 2500, end: 3100 },
    ];
    state.assembly.fetch = () => jsonResponse({
      id: 'prov-job-1', status: 'completed', language_code: 'hi', utterances,
    });
    state.geminiAnswer = JSON.stringify({
      turns: [
        { id: 'turn-1', text: 'Namaste doctor sahab' },
        { id: 'turn-2', text: 'Mujhe fever bhi hai' },
      ],
    });

    const r = await call('GET', `/api/ai-voice/assembly/status?jobId=${JOB_ID}`);
    assert.equal(r.status, 200);
    assert.equal(r.raw.includes('super-secret-gemini-key'), false);
    assertNoSecretLeak(r);
    const nativeTurns = [
      { id: 'turn-1', speakerId: '1', role: 'unknown', text: 'नमस्ते डॉक्टर साहेब', startMs: 0, endMs: 1200, speakerConfidence: 0.91 },
      { id: 'turn-2', speakerId: '2', role: 'unknown', text: 'मुझे fever भी है', startMs: 1300, endMs: 2400 },
      { id: 'turn-3', speakerId: '1', role: 'unknown', text: 'Take rest', startMs: 2500, endMs: 3100 },
    ];
    const romanizedTurns = [
      { ...nativeTurns[0], text: 'Namaste doctor sahab' },
      { ...nativeTurns[1], text: 'Mujhe fever bhi hai' },
      nativeTurns[2],
    ];
    assert.deepEqual(r.body, {
      success: true,
      status: 'completed',
      turns: romanizedTurns,
      originalTurns: nativeTurns,
      language: 'hi',
      model: 'assemblyai-stt-3-7',
    });

    assert.equal(state.calls.geminiModels.length, 1);
    assert.equal(state.calls.gemini.length, 1);
    const request = state.calls.gemini[0];
    assert.equal(request.url.includes('super-secret-gemini-key'), false);
    assert.equal(headerValue(request.headers, 'x-goog-api-key'), 'super-secret-gemini-key');
    assert.equal(request.body.generationConfig.temperature, 0);
    assert.equal(request.body.generationConfig.thinkingConfig.thinkingBudget, 0);
    assert.equal(request.body.generationConfig.responseMimeType, 'application/json');
    const prompt = request.body.contents[0].parts[0].text;
    assert.match(prompt, /Never translate/);
    assert.match(prompt, /नमस्ते डॉक्टर साहेब/);
    assert.match(prompt, /मुझे fever भी है/);
    assert.equal(prompt.includes('Take rest'), false, 'English-only turn is not sent to Gemini');

    assert.equal(state.calls.jobPatches.length, 1);
    assert.deepEqual(state.calls.jobPatches[0].body.result_turns, [
      { ...romanizedTurns[0], originalText: nativeTurns[0].text },
      { ...romanizedTurns[1], originalText: nativeTurns[1].text },
      romanizedTurns[2],
    ]);
    assert.equal(state.calls.storageDelete.length, 1);
    assert.deepEqual(state.calls.storageDelete[0].prefixes, paths);
    assert.equal(state.calls.deleteTranscript.length, 1);
    assert.equal(logs.join('\n').includes('super-secret-gemini-key'), false);
    assert.equal(logs.join('\n').includes('नमस्ते'), false, 'logs never include patient text');

    const geminiCalls = state.calls.gemini.length;
    const cached = await call('GET', `/api/ai-voice/assembly/status?jobId=${JOB_ID}`);
    assert.equal(cached.status, 200);
    assert.deepEqual(cached.body, r.body);
    assert.equal(state.calls.gemini.length, geminiCalls, 'cached status does not call Gemini again');
  });
});

test('completed job keeps native turns when Gemini fails or its answer fails validation', async () => {
  const nativeTurn = {
    id: 'turn-1', speakerId: '1', role: 'unknown', text: 'मेरा BP 120/80 है', startMs: 0, endMs: 900,
  };
  await withGeminiKey(async () => {
    const scenarios = [
      { name: 'provider error', mode: 'http-error', answer: null },
      { name: 'bad json', mode: 'bad-json', answer: null },
      { name: 'changed number', mode: 'ok', answer: JSON.stringify({ turns: [{ id: 'turn-1', text: 'Mera BP 130/80 hai' }] }) },
      { name: 'left native script', mode: 'ok', answer: JSON.stringify({ turns: [{ id: 'turn-1', text: 'Mera BP 120/80 है' }] }) },
      { name: 'dropped word', mode: 'ok', answer: JSON.stringify({ turns: [{ id: 'turn-1', text: 'Mera BP hai' }] }) },
    ];
    for (const scenario of scenarios) {
      resetState();
      seedStaging();
      seedJob({ status: 'processing', provider_job_id: 'prov-job-1' });
      state.assembly.fetch = () => jsonResponse({
        id: 'prov-job-1',
        status: 'completed',
        language_code: 'hi',
        utterances: [{ speaker: 'A', text: 'मेरा BP 120/80 है', start: 0, end: 900 }],
      });
      state.geminiMode = scenario.mode;
      state.geminiAnswer = scenario.answer;

      const r = await call('GET', `/api/ai-voice/assembly/status?jobId=${JOB_ID}`);
      assert.equal(r.status, 200, scenario.name);
      assert.equal(r.raw.includes('super-secret-gemini-key'), false, scenario.name);
      assertNoSecretLeak(r);
      assert.deepEqual(r.body, {
        success: true,
        status: 'completed',
        turns: [nativeTurn],
        language: 'hi',
        model: 'assemblyai-stt-3-7',
      }, scenario.name);
      assert.equal('originalTurns' in r.body, false, scenario.name);
      assert.deepEqual(state.calls.jobPatches[0].body.result_turns, [nativeTurn], scenario.name);
      assert.equal(state.calls.storageDelete.length, 1, scenario.name);
      assert.equal(state.calls.deleteTranscript.length, 1, scenario.name);
      assert.equal(logs.join('\n').includes('मेरा'), false, `${scenario.name} log text leak`);
      if (scenario.mode === 'ok') {
        assert.equal(state.calls.gemini.length >= 1, true, scenario.name);
      }
    }
  });
});

test('completed job with only English turns never calls Gemini even when a key is set', async () => {
  await withGeminiKey(async () => {
    seedStaging();
    seedJob({ status: 'processing', provider_job_id: 'prov-job-1' });
    state.assembly.fetch = () => jsonResponse({
      id: 'prov-job-1',
      status: 'completed',
      language_code: 'en',
      utterances: [{ speaker: 'A', text: 'Take rest and come back', start: 0, end: 900 }],
    });
    const r = await call('GET', `/api/ai-voice/assembly/status?jobId=${JOB_ID}`);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, {
      success: true,
      status: 'completed',
      turns: [{ id: 'turn-1', speakerId: '1', role: 'unknown', text: 'Take rest and come back', startMs: 0, endMs: 900 }],
      language: 'en',
      model: 'assemblyai-stt-3-7',
    });
    assert.equal(state.calls.geminiModels.length, 0);
    assert.equal(state.calls.gemini.length, 0);
    assert.equal('originalTurns' in r.body, false);
  });
});

test('overlapping status polls run one provider/Gemini pass and the second request stays processing', async () => {
  await withGeminiKey(async () => {
    seedStaging();
    seedJob({ status: 'processing', provider_job_id: 'prov-job-1' });
    state.assembly.fetch = () => jsonResponse({
      id: 'prov-job-1',
      status: 'completed',
      language_code: 'hi',
      utterances: [{ speaker: 'A', text: 'नमस्ते डॉक्टर', start: 0, end: 800 }],
    });
    state.geminiAnswer = JSON.stringify({ turns: [{ id: 'turn-1', text: 'Namaste doctor' }] });
    let release;
    let enteredResolve;
    const gate = new Promise(resolve => { release = resolve; });
    const entered = new Promise(resolve => { enteredResolve = resolve; });
    state.geminiHold = async () => { enteredResolve(); await gate; };

    const firstPromise = call('GET', `/api/ai-voice/assembly/status?jobId=${JOB_ID}`);
    await entered;
    const second = await call('GET', `/api/ai-voice/assembly/status?jobId=${JOB_ID}`);
    assert.equal(second.status, 200);
    assert.deepEqual(second.body, { success: true, status: 'processing' });
    assert.equal(state.calls.fetchTranscript.length, 1);
    assert.equal(state.calls.gemini.length, 1, 'second poll does not call Gemini');

    release();
    const first = await firstPromise;
    assert.equal(first.status, 200);
    assert.deepEqual(first.body.turns, [
      { id: 'turn-1', speakerId: '1', role: 'unknown', text: 'Namaste doctor', startMs: 0, endMs: 800 },
    ]);
    assert.equal(state.jobs.get(JOB_ID).status, 'completed');
    assert.equal(state.calls.gemini.length, 1);
  });
});

test('romanized row over the 4 MB job cap falls back to the native turns instead of failing', async () => {
  await withGeminiKey(async () => {
    seedStaging();
    seedJob({ status: 'processing', provider_job_id: 'prov-job-1' });
    const MAX = 4 * 1024 * 1024;
    const turns = [
      { id: 'turn-1', speakerId: '1', role: 'unknown', text: '', startMs: 0, endMs: 1 },
      { id: 'turn-2', speakerId: '2', role: 'unknown', text: 'नमस्ते', startMs: 2, endMs: 3 },
    ];
    turns[0].text = 'a'.repeat(MAX);
    const baseBytes = Buffer.byteLength(JSON.stringify(turns), 'utf8');
    if (baseBytes > MAX) turns[0].text = turns[0].text.slice(0, turns[0].text.length - (baseBytes - MAX));
    const exactBytes = Buffer.byteLength(JSON.stringify(turns), 'utf8');
    if (exactBytes < MAX) turns[0].text += 'a'.repeat(MAX - exactBytes);
    assert.equal(Buffer.byteLength(JSON.stringify(turns), 'utf8'), MAX);

    state.assembly.fetch = () => jsonResponse({
      id: 'prov-job-1',
      status: 'completed',
      language_code: 'hi',
      words: [
        { speaker: 'A', text: turns[0].text, start: 0, end: 1 },
        { speaker: 'B', text: 'नमस्ते', start: 2, end: 3 },
      ],
    });
    state.geminiAnswer = JSON.stringify({ turns: [{ id: 'turn-2', text: 'Namaste' }] });

    const r = await call('GET', `/api/ai-voice/assembly/status?jobId=${JOB_ID}`);
    assert.equal(r.status, 200);
    assert.equal(r.body.status, 'completed');
    assert.equal(r.body.turns[1].text, 'नमस्ते');
    assert.equal('originalTurns' in r.body, false);
    assert.deepEqual(state.calls.jobPatches[0].body.result_turns, turns);
    assert.equal(state.calls.storageDelete.length, 1);
    assert.equal(state.calls.deleteTranscript.length, 1);
  });
});
