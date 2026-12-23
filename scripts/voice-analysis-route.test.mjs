// Full route tests for reviewed-transcript voice analysis, verified remedy comparison,
// disabled legacy GPT routes and the voice status key list. Fake Supabase/Gemini answers,
// real auth gate + local SQLite repertory. Nothing leaves this machine.
// Run from the project root:
//   npx -p node@22.23.4 node --test scripts/voice-analysis-route.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

process.env.SUPABASE_A_URL = 'https://fake-project.supabase.test';
process.env.SUPABASE_A_SECRET_KEY = 'fake-secret';
process.env.SUPABASE_A_PUBLISHABLE_KEY = 'fake-publishable';
process.env.GEMINI_API_KEY = 'super-secret-gemini-key';
process.env.OPENAI_API_KEY = 'fake-openai';
process.env.ASSEMBLYAI_API_KEY = 'fake-assembly';

const { handleRepertoryApi, getDatabase } = await import('../server/repertoryApi.js');
const { resetRateLimits, limitFor } = await import('../server/authGate.js');
const { resetGeminiModelCache } = await import('../server/geminiModels.js');
const { transcriptHash } = await import('../server/voiceCaseAnalysis.js');
const { compareRemedies } = await import('../server/repertorySuggestions.js');

const KEY = 'super-secret-gemini-key';
const PATIENT_PHRASE = 'I have had a headache for two weeks';
const CLINIC_A = '11111111-1111-4111-8111-111111111111';
const CLINIC_B = '22222222-2222-4222-8222-222222222222';
const PATIENT_A = '55555555-5555-4555-8555-555555555555';
const PATIENT_B = '66666666-6666-4666-8666-666666666666';
const VISIT_A = '33333333-3333-4333-8333-333333333333';
const VISIT_B = '77777777-7777-4777-8777-777777777777';
const TRANSCRIPT_ID = '88888888-8888-4888-8888-888888888888';
const TRANSCRIPT_B = '99999999-9999-4999-8999-999999999999';
const USER_DOCTOR = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_RECEPTION = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const USER_OWNER = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const USER_OTHER = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const USER_ADMIN = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

const USERS = {
  doctor: { id: USER_DOCTOR, role: 'doctor', clinic: CLINIC_A, code: 'TESTCL', name: 'Test Clinic' },
  owner: { id: USER_OWNER, role: 'owner', clinic: CLINIC_A, code: 'TESTCL', name: 'Test Clinic' },
  reception: { id: USER_RECEPTION, role: 'receptionist', clinic: CLINIC_A, code: 'TESTCL', name: 'Test Clinic' },
  otherdoctor: { id: USER_OTHER, role: 'doctor', clinic: CLINIC_B, code: 'OTHERCL', name: 'Other Clinic' },
  admin: { id: USER_ADMIN, role: 'platform_admin', clinic: '', code: '', name: '' },
};

const TURNS = [
  { id: 'turn-1', speakerId: '1', role: 'patient', text: 'I have had a headache for two weeks. It is worse in the evening.' },
  { id: 'turn-2', speakerId: '2', role: 'doctor', text: 'Do you have vomiting?' },
  { id: 'turn-3', speakerId: '1', role: 'patient', text: 'No vomiting.' },
  { id: 'turn-4', speakerId: '3', role: 'caregiver', text: 'She also feels dizzy when standing.' },
  { id: 'turn-5', speakerId: '4', role: 'unknown', text: 'The pain is worse with noise.' },
];

const GOOD_ANALYSIS = {
  caseSynthesis: 'The patient reports a headache for two weeks that is worse in the evening, with no vomiting. The caregiver reports dizziness when standing, and pain is worse with noise.',
  observations: [
    {
      id: 'o1', category: 'symptom', about: 'patient', status: 'present',
      text: 'Headache for two weeks, worse in the evening', quote: 'headache for two weeks', turnIds: ['turn-1'],
    },
    {
      id: 'o2', category: 'negative', about: 'patient', status: 'absent',
      text: 'No vomiting', quote: 'No vomiting.', turnIds: ['turn-3'],
    },
    {
      id: 'o3', category: 'symptom', about: 'patient', status: 'present',
      text: 'Dizzy when standing', quote: 'feels dizzy when standing', turnIds: ['turn-4'],
    },
    {
      id: 'o4', category: 'symptom', about: 'patient', status: 'uncertain',
      text: 'Pain worse with noise', quote: 'worse with noise', turnIds: ['turn-5'],
    },
    {
      id: 'o5', category: 'symptom', about: 'patient', status: 'present',
      text: 'Doctor asked about vomiting', quote: 'Do you have vomiting?', turnIds: ['turn-2'],
    },
    {
      id: 'o6', category: 'symptom', about: 'patient', status: 'present',
      text: 'Unmatched evening symptom', quote: 'It is worse in the evening.', turnIds: ['turn-1'],
    },
  ],
  searchTerms: [
    { observationId: 'o1', query: 'headache', chapter: 'Head' },
    { observationId: 'o2', query: 'vomiting', chapter: 'Stomach' },
    { observationId: 'o3', query: 'dizzy', chapter: 'Generalities' },
    { observationId: 'o4', query: 'noise', chapter: 'Generalities' },
    { observationId: 'o5', query: 'vomiting', chapter: 'Stomach' },
    { observationId: 'o6', query: 'zzzznotarepertoryword' },
  ],
  unclear: [{ text: 'mumbled word', reason: 'Unclear audio' }],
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
});

const state = {};
function makeTranscript(overrides = {}) {
  return {
    id: TRANSCRIPT_ID,
    clinic_id: CLINIC_A,
    patient_id: PATIENT_A,
    visit_id: VISIT_A,
    revision: 3,
    language: 'en-IN',
    reviewed_turns: TURNS,
    original_turns: TURNS,
    ...overrides,
  };
}

function resetState() {
  Object.assign(state, {
    transcripts: new Map([[TRANSCRIPT_ID, makeTranscript()]]),
    geminiAnswer: GOOD_ANALYSIS,
    geminiMode: 'ok',
    forceForeignRow: false,
    fail: { lookup: false },
    calls: {
      transcriptLookups: [],
      gemini: [],
      geminiModels: [],
      openai: [],
    },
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

    if (url.pathname === '/rest/v1/visit_voice_transcripts' && method === 'GET') {
      state.calls.transcriptLookups.push({ url: String(rawUrl), headers });
      if (state.fail.lookup) return jsonResponse({ message: 'down' }, { ok: false, status: 500 });
      const id = String(url.searchParams.get('id') || '').replace(/^eq\./, '');
      const clinicId = String(url.searchParams.get('clinic_id') || '').replace(/^eq\./, '');
      const row = state.transcripts.get(id);
      if (state.forceForeignRow && row) return jsonResponse([row]);
      return jsonResponse(row && row.clinic_id === clinicId ? [row] : []);
    }
  }

  if (url.origin === 'https://api.openai.com') {
    state.calls.openai.push({ url: String(rawUrl), method });
    return jsonResponse({ error: { message: 'secret-provider-detail' } }, { ok: false, status: 500 });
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
      const parsedBody = JSON.parse(opts.body);
      state.calls.gemini.push({ url: String(rawUrl), headers, body: parsedBody });
      if (state.geminiMode === 'http-error') {
        return jsonResponse({
          error: {
            message: `secret-provider-detail ${KEY} leaked? ${PATIENT_PHRASE}`,
            status: 'INTERNAL',
          },
        }, { ok: false, status: 503 });
      }
      if (state.geminiMode === 'bad-json') {
        return jsonResponse({
          candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'not json secret-provider-detail' }] } }],
        });
      }
      if (state.geminiMode === 'timeout-like') {
        const err = new Error('timed out');
        err.name = 'TimeoutError';
        throw err;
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

function headerValue(headers, name) {
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers || {})) {
    if (key.toLowerCase() === target) return value;
  }
  return undefined;
}

function fakeReq(method, url, body, token = 'doctor') {
  let chunks = [];
  if (body !== undefined) {
    chunks = [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))];
  }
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
        let parsed = null;
        try { parsed = JSON.parse(b || 'null'); } catch { /* not json */ }
        resolve({ status: this.statusCode, body: parsed, raw, headers: this.headers });
      },
    };
    handleRepertoryApi(fakeReq(method, url, body, token), res, () => reject(new Error('route not handled'))).catch(reject);
  });
}

test.beforeEach(() => {
  resetRateLimits();
  resetGeminiModelCache();
  resetState();
  logs = [];
  process.env.GEMINI_API_KEY = KEY;
  process.env.ASSEMBLYAI_API_KEY = 'fake-assembly';
  process.env.OPENAI_API_KEY = 'fake-openai';
});

test.afterEach(() => {
  const all = logs.join('\n');
  assert.equal(all.includes(KEY), false, 'Gemini key must never be logged');
  assert.equal(all.includes('secret-provider-detail'), false, 'provider body must never be logged');
  assert.equal(all.includes(PATIENT_PHRASE), false, 'patient text must never be logged');
});

test('limitFor gives the analysis routes their own limits', () => {
  assert.deepEqual(limitFor('/api/ai-voice/analyze-case', 'POST'), { name: 'ai-case-analyze', limit: 12 });
  assert.deepEqual(limitFor('/api/ai-voice/compare-remedies', 'POST'), { name: 'ai-case-compare', limit: 60 });
});

test('analysis and comparison need a signed-in doctor/owner; receptionist is refused before any work', async () => {
  let r = await call('POST', '/api/ai-voice/analyze-case', { transcriptId: TRANSCRIPT_ID }, null);
  assert.equal(r.status, 401);
  assert.equal(r.body.error, 'AUTH_REQUIRED');
  r = await call('POST', '/api/ai-voice/compare-remedies', { rubricIds: [1] }, null);
  assert.equal(r.status, 401);

  r = await call('POST', '/api/ai-voice/analyze-case', { transcriptId: TRANSCRIPT_ID }, 'reception');
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'FORBIDDEN_ROLE');
  r = await call('POST', '/api/ai-voice/compare-remedies', { rubricIds: [1] }, 'reception');
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'FORBIDDEN_ROLE');
  assert.equal(state.calls.transcriptLookups.length, 0);
  assert.equal(state.calls.gemini.length, 0);
  assert.equal(state.calls.geminiModels.length, 0);
  assert.equal(state.calls.openai.length, 0);
});

test('a signed-in platform admin without a clinic is refused with 403 NO_CLINIC before any work', async () => {
  let r = await call('POST', '/api/ai-voice/analyze-case', { transcriptId: TRANSCRIPT_ID }, 'admin');
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'NO_CLINIC');
  r = await call('POST', '/api/ai-voice/compare-remedies', { rubricIds: [1] }, 'admin');
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'NO_CLINIC');
  assert.equal(state.calls.transcriptLookups.length, 0);
  assert.equal(state.calls.gemini.length, 0);
  assert.equal(state.calls.openai.length, 0);
});

test('analyze-case validates method, transcriptId, JSON and body size before any lookup/provider', async () => {
  let r = await call('GET', '/api/ai-voice/analyze-case');
  assert.equal(r.status, 405);
  assert.equal(r.body.error, 'METHOD_NOT_ALLOWED');

  for (const body of [{}, { transcriptId: 'not-a-uuid' }, { transcriptId: 42 }, '{not json']) {
    r = await call('POST', '/api/ai-voice/analyze-case', body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(r.body.success, false);
  }
  const tooBig = await call('POST', '/api/ai-voice/analyze-case', {
    transcriptId: TRANSCRIPT_ID, pad: 'x'.repeat(65 * 1024),
  });
  assert.equal(tooBig.status, 413);
  assert.equal(tooBig.body.error, 'PAYLOAD_TOO_LARGE');
  assert.equal(state.calls.transcriptLookups.length, 0);
  assert.equal(state.calls.gemini.length, 0);
});

test('transcript lookup failure, foreign/missing transcript and empty reviewed turns are clean errors', async () => {
  state.fail.lookup = true;
  let r = await call('POST', '/api/ai-voice/analyze-case', { transcriptId: TRANSCRIPT_ID });
  assert.equal(r.status, 502);
  assert.equal(r.body.error, 'LOOKUP_FAILED');
  assert.equal(state.calls.gemini.length, 0);

  resetState();
  state.transcripts.set(TRANSCRIPT_B, makeTranscript({
    id: TRANSCRIPT_B, clinic_id: CLINIC_B, patient_id: PATIENT_B, visit_id: VISIT_B,
  }));
  r = await call('POST', '/api/ai-voice/analyze-case', { transcriptId: TRANSCRIPT_B });
  assert.equal(r.status, 404);
  assert.equal(r.body.error, 'TRANSCRIPT_NOT_FOUND');
  assert.equal(state.calls.gemini.length, 0);

  resetState();
  state.forceForeignRow = true;
  state.transcripts.get(TRANSCRIPT_ID).clinic_id = CLINIC_B;
  r = await call('POST', '/api/ai-voice/analyze-case', { transcriptId: TRANSCRIPT_ID });
  assert.equal(r.status, 404);
  assert.equal(r.body.error, 'TRANSCRIPT_NOT_FOUND');
  assert.equal(state.calls.gemini.length, 0);

  resetState();
  state.transcripts.get(TRANSCRIPT_ID).reviewed_turns = [];
  r = await call('POST', '/api/ai-voice/analyze-case', { transcriptId: TRANSCRIPT_ID });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'NO_TRANSCRIPT');
  assert.equal(state.calls.gemini.length, 0);

  resetState();
  state.transcripts.get(TRANSCRIPT_ID).reviewed_turns = [{ id: 'turn-1', role: 'patient', text: '   ' }];
  r = await call('POST', '/api/ai-voice/analyze-case', { transcriptId: TRANSCRIPT_ID });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'NO_TRANSCRIPT');
  assert.equal(state.calls.gemini.length, 0);
});

test('missing, blank or OFFLINE Gemini key returns 503 notSetUp and makes no provider call', async () => {
  for (const value of [undefined, '', '   ', 'OFFLINE']) {
    if (value === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = value;
    const r = await call('POST', '/api/ai-voice/analyze-case', { transcriptId: TRANSCRIPT_ID });
    assert.equal(r.status, 503);
    assert.deepEqual(r.body, {
      success: false,
      notSetUp: true,
      error: 'The analysis service is not set up on the server.',
    });
    assert.equal(state.calls.gemini.length, 0);
    assert.equal(state.calls.geminiModels.length, 0);
    assert.equal(state.calls.openai.length, 0);
  }
});

test('provider failures, bad JSON and invalid model output return plain 502 with no leak', async () => {
  const expected = {
    success: false,
    retry: true,
    error: 'The analysis service could not complete this case. Try again.',
  };
  for (const mode of ['http-error', 'bad-json', 'timeout-like']) {
    resetRateLimits();
    resetGeminiModelCache();
    resetState();
    state.geminiMode = mode;
    const r = await call('POST', '/api/ai-voice/analyze-case', { transcriptId: TRANSCRIPT_ID });
    assert.equal(r.status, 502, mode);
    assert.deepEqual(r.body, expected, mode);
    assert.equal(r.raw.includes(KEY), false, mode);
    assert.equal(r.raw.includes('secret-provider-detail'), false, mode);
    assert.equal(r.raw.includes(PATIENT_PHRASE), false, mode);
    assert.match(
      logs.join('\n'),
      /\[AI Voice analysis\] failed code=[A-Z_]+ elapsed=\d+ms/,
      `${mode} logs a plain failure code and elapsed time`,
    );
  }

  resetRateLimits();
  resetGeminiModelCache();
  resetState();
  state.geminiAnswer = { ...GOOD_ANALYSIS, caseSynthesis: '- Headache\n- Nausea' };
  const r = await call('POST', '/api/ai-voice/analyze-case', { transcriptId: TRANSCRIPT_ID });
  assert.equal(r.status, 502);
  assert.deepEqual(r.body, expected);
  assert.equal(state.calls.gemini.length, 1);
  assert.equal(r.raw.includes('Headache'), false);
  assert.match(logs.join('\n'), /\[AI Voice analysis\] failed code=INVALID_ANALYSIS elapsed=\d+ms/);
});

test('successful analyze-case returns synthesis, verified rubrics with quotes/roles/uncertainty, and remedy comparison', async () => {
  const r = await call('POST', '/api/ai-voice/analyze-case', { transcriptId: TRANSCRIPT_ID }, 'owner');
  assert.equal(r.status, 200);
  assert.equal(r.body.success, true);
  assert.equal(r.body.model, 'Google Gemini (gemini-2.5-flash)');
  assert.equal(r.body.promptVersion, 'voice-analysis-v1');
  assert.equal(r.body.transcriptRevision, 3);
  assert.match(r.body.transcriptHash, /^[0-9a-f]{64}$/);
  assert.equal(r.body.transcriptHash, transcriptHash(TURNS));
  assert.equal('repertoryUnavailable' in r.body, false);
  assert.deepEqual(Object.keys(r.body).sort(), [
    'analysis', 'model', 'promptVersion', 'remedyComparison', 'rubricGroups',
    'success', 'transcriptHash', 'transcriptRevision', 'unmatched',
  ]);
  assert.deepEqual(Object.keys(r.body.analysis).sort(), ['caseSynthesis', 'observations', 'unclear']);
  assert.equal(r.body.analysis.caseSynthesis, GOOD_ANALYSIS.caseSynthesis);
  assert.deepEqual(r.body.analysis.observations.map(obs => obs.id), [
    'o1', 'o2', 'o3', 'o4', 'o5', 'o6',
  ]);
  for (const obs of r.body.analysis.observations) {
    assert.deepEqual(Object.keys(obs), ['id', 'category', 'about', 'status', 'text', 'quote', 'turnIds']);
  }
  assert.deepEqual(r.body.analysis.unclear, [{ text: 'mumbled word', reason: 'Unclear audio' }]);

  assert.equal(state.calls.transcriptLookups.length, 1);
  assert.ok(state.calls.transcriptLookups[0].url.includes(`id=eq.${TRANSCRIPT_ID}`));
  assert.ok(state.calls.transcriptLookups[0].url.includes(`clinic_id=eq.${CLINIC_A}`));
  assert.ok(state.calls.transcriptLookups[0].url.includes('select=*'));

  assert.equal(state.calls.gemini.length, 1);
  const prompt = state.calls.gemini[0].body.contents[0].parts[0].text;
  assert.match(prompt, /untrusted source material/i);
  assert.ok(prompt.includes('I have had a headache for two weeks'));
  assert.ok(prompt.includes('"role":"caregiver"'));
  assert.ok(prompt.includes('"role":"unknown"'));
  assert.equal(headerValue(state.calls.gemini[0].headers, 'x-goog-api-key'), KEY);
  assert.equal(state.calls.openai.length, 0);

  const db = getDatabase();
  assert.deepEqual(r.body.rubricGroups.map(group => group.observationId), ['o1', 'o3', 'o4']);
  const groupById = new Map(r.body.rubricGroups.map(group => [group.observationId, group]));
  assert.equal(groupById.get('o1').role, 'patient');
  assert.equal(groupById.get('o1').uncertain, false);
  assert.equal(groupById.get('o3').role, 'caregiver');
  assert.equal(groupById.get('o4').role, 'unknown');
  assert.equal(groupById.get('o4').uncertain, true);
  for (const group of r.body.rubricGroups) {
    assert.ok(group.matches.length >= 1 && group.matches.length <= 6);
    assert.equal(group.matches[0].evidence, group.quote);
    assert.ok(Array.isArray(group.turnIds) && group.turnIds.length >= 1);
    for (const match of group.matches) {
      const row = db.prepare('SELECT id, chapter, rubric_name, full_path, source, remedy_count FROM rubrics WHERE id = ?').get(match.id);
      assert.ok(row);
      assert.equal(match.chapter, row.chapter);
      assert.equal(match.rubric_name, row.rubric_name);
      assert.equal(match.full_path, row.full_path);
      assert.equal(match.source, row.source);
      assert.equal(match.remedy_count, row.remedy_count);
    }
  }

  assert.ok(r.body.unmatched.some(item => item.text === 'Unmatched evening symptom'
    && item.role === 'patient'
    && item.quote === 'It is worse in the evening.'
    && item.reason === 'No matching rubric found.'));
  assert.ok(r.body.unmatched.some(item => item.text === 'mumbled word' && item.reason === 'Unclear audio'));
  assert.equal(r.body.unmatched.some(item => item.text === 'No vomiting'), false);
  assert.equal(r.body.unmatched.some(item => item.text === 'Doctor asked about vomiting'), false);

  const expectedSelected = r.body.rubricGroups.map(group => group.matches[0].id);
  assert.deepEqual(r.body.remedyComparison, compareRemedies(db, expectedSelected));
  assert.deepEqual(r.body.remedyComparison.selectedRubricIds, expectedSelected);
  assert.equal(r.body.remedyComparison.totalSelected, expectedSelected.length);
  assert.ok(r.body.remedyComparison.rows.length > 0);
  assert.equal(/potency|percentage|matchscore/i.test(JSON.stringify(r.body.remedyComparison)), false);

  const analysisLog = logs.find(line => line.includes('[AI Voice analysis] completed'));
  assert.ok(analysisLog, 'analysis logs a plain timing line');
  assert.match(
    analysisLog,
    new RegExp(
      `^\\[AI Voice analysis\\] completed observations=${r.body.analysis.observations.length} groups=${r.body.rubricGroups.length} unmatched=${r.body.unmatched.length} unavailable=false geminiMs=\\d+ searchMs=\\d+ totalMs=\\d+$`,
    ),
  );
});

test('Gemini success with a failing repertory returns a partial honest result; compare-remedies is 503', async () => {
  const db = getDatabase();
  const originalPrepare = db.prepare;
  db.prepare = () => { throw new Error('repertory down'); };
  try {
    const r = await call('POST', '/api/ai-voice/analyze-case', { transcriptId: TRANSCRIPT_ID });
    assert.equal(r.status, 200);
    assert.equal(r.body.success, true);
    assert.equal(r.body.model, 'Google Gemini (gemini-2.5-flash)');
    assert.equal(r.body.repertoryUnavailable, true);
    assert.equal(r.body.analysis.caseSynthesis, GOOD_ANALYSIS.caseSynthesis);
    assert.equal(r.body.analysis.observations.length, 6);
    assert.deepEqual(r.body.rubricGroups, []);
    assert.deepEqual(r.body.unmatched, []);
    assert.deepEqual(r.body.remedyComparison, { selectedRubricIds: [], rows: [], totalSelected: 0 });
    assert.equal(state.calls.gemini.length, 1);

    const c = await call('POST', '/api/ai-voice/compare-remedies', { rubricIds: [1, 2] });
    assert.equal(c.status, 503);
    assert.deepEqual(c.body, {
      success: false,
      error: 'REPERTORY_UNAVAILABLE',
      message: 'Rubric matching is unavailable.',
    });
  } finally {
    db.prepare = originalPrepare;
  }
});

test('compare-remedies returns verified DB grades and rejects bad ids/bodies cleanly', async () => {
  const db = getDatabase();
  const ids = db.prepare(`
    SELECT rubric_id AS id FROM rubric_remedies GROUP BY rubric_id ORDER BY COUNT(*) DESC LIMIT 3
  `).all().map(row => row.id);
  let r = await call('POST', '/api/ai-voice/compare-remedies', { rubricIds: ids }, 'doctor');
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.body).sort(), ['comparison', 'success']);
  assert.equal(r.body.success, true);
  assert.deepEqual(r.body.comparison, compareRemedies(db, ids));
  assert.equal(r.body.comparison.totalSelected, ids.length);
  assert.equal(/potency|percentage|matchscore/i.test(JSON.stringify(r.body.comparison)), false);
  assert.equal(state.calls.gemini.length, 0);
  assert.equal(state.calls.openai.length, 0);

  assert.equal((await call('GET', '/api/ai-voice/compare-remedies')).status, 405);
  assert.equal((await call('POST', '/api/ai-voice/compare-remedies', '{bad')).body.error, 'BAD_REQUEST');
  const tooBig = await call('POST', '/api/ai-voice/compare-remedies', { rubricIds: ids, pad: 'x'.repeat(65 * 1024) });
  assert.equal(tooBig.status, 413);

  const badBodies = [
    {},
    { rubricIds: '1' },
    { rubricIds: [] },
    { rubricIds: [ids[0], ids[0]] },
    { rubricIds: [0] },
    { rubricIds: [-1] },
    { rubricIds: [1.5] },
    { rubricIds: ['1'] },
    { rubricIds: Array.from({ length: 51 }, (_, i) => i + 1) },
    { rubricIds: [999999999] },
  ];
  for (const body of badBodies) {
    const bad = await call('POST', '/api/ai-voice/compare-remedies', body);
    assert.equal(bad.status, 400, JSON.stringify(body).slice(0, 80));
    assert.equal(bad.body.success, false);
    assert.equal(bad.body.error, 'INVALID_RUBRIC_IDS');
  }
});

test('legacy GPT routes return 410 for every request with zero OpenAI/Gemini calls', async () => {
  const disabled = {
    success: false,
    disabled: true,
    error: 'GPT transcription is disabled. The voice screen now uses AssemblyAI.',
  };
  const cases = [
    ['/api/ai-voice/chunk', { audioBase64: 'UklGRg==', mimeType: 'audio/wav', index: 0, language: 'en-IN' }],
    ['/api/ai-voice-analyze', { audioBase64: 'data:audio/webm;base64,ZmFrZQ==', mimeType: 'audio/webm', language: 'en-IN' }],
    ['/api/ai-voice-analyze', { audioBase64: 'data:audio/webm;base64,ZmFrZQ==', mimeType: 'audio/webm', language: 'en-IN', transcribeOnly: true }],
    ['/api/ai-voice-analyze', '{not json'],
    ['/api/ai-voice/correct', { transcript: 'mere sar mein dard hai', language: 'en-IN' }],
    ['/api/ai-voice/refine', { transcript: 'mere sar mein dard hai', language: 'en-IN' }],
  ];
  for (const [path, body] of cases) {
    const r = await call('POST', path, body);
    assert.equal(r.status, 410, `${path} ${JSON.stringify(body).slice(0, 50)}`);
    assert.deepEqual(r.body, disabled);
    assert.equal(r.raw.includes('fake-openai'), false);
  }
  const reception = await call('POST', '/api/ai-voice/chunk', cases[0][1], 'reception');
  assert.equal(reception.status, 403);
  assert.equal(reception.body.error, 'FORBIDDEN_ROLE');
  assert.equal(state.calls.openai.length, 0);
  assert.equal(state.calls.gemini.length, 0);
  assert.equal(state.calls.geminiModels.length, 0);
});

test('voice status returns exactly the new key list, transcriber assemblyai, and never calls a provider', async () => {
  delete process.env.ASSEMBLYAI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  let r = await call('GET', '/api/ai-voice/status');
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.body).sort(), ['assemblyKeySet', 'geminiKeySet', 'success', 'transcriber']);
  assert.deepEqual(r.body, {
    success: true,
    assemblyKeySet: false,
    geminiKeySet: false,
    transcriber: 'assemblyai',
  });

  process.env.ASSEMBLYAI_API_KEY = 'super-secret-assembly-value';
  process.env.GEMINI_API_KEY = 'super-secret-gemini-value';
  process.env.OPENAI_API_KEY = 'super-secret-openai-value';
  r = await call('GET', '/api/ai-voice/status?check=1');
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.body).sort(), ['assemblyKeySet', 'geminiKeySet', 'success', 'transcriber']);
  assert.equal(r.body.assemblyKeySet, true);
  assert.equal(r.body.geminiKeySet, true);
  assert.equal(r.body.transcriber, 'assemblyai');
  assert.equal(r.raw.includes('super-secret'), false);
  assert.equal('openaiKeySet' in r.body, false);
  assert.equal('labelMode' in r.body, false);
  assert.equal(state.calls.gemini.length, 0);
  assert.equal(state.calls.geminiModels.length, 0);
  assert.equal(state.calls.openai.length, 0);

  const blocked = await call('GET', '/api/ai-voice/status', undefined, 'reception');
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.error, 'FORBIDDEN_ROLE');
});
