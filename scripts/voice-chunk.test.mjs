// The legacy piece-by-piece GPT voice route (/api/ai-voice/chunk) is now blocked, while the
// repertory vocabulary helpers stay tested. No OpenAI or Gemini call is allowed.
// Run from the project root (it reads data/homeopathy_master.db):
//   npx -p node@22.23.4 node --test scripts/voice-chunk.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

process.env.SUPABASE_A_URL = 'https://fake-project.supabase.test';
process.env.SUPABASE_A_SECRET_KEY = 'fake-secret';
process.env.SUPABASE_A_PUBLISHABLE_KEY = 'fake-publishable';
process.env.OPENAI_API_KEY = 'fake-openai';
delete process.env.GEMINI_API_KEY;

const { handleRepertoryApi, getDatabase } = await import('../server/repertoryApi.js');
const { resetRateLimits } = await import('../server/authGate.js');
const { spokenName, buildRemedyIndex, correctRemedyNames, loadRemedyVocabulary } = await import('../server/voiceVocabulary.js');
const { resetGeminiModelCache } = await import('../server/geminiModels.js');

const realFetch = globalThis.fetch;
const realLog = console.log;
const realWarn = console.warn;
const realError = console.error;
console.log = () => {};
console.warn = () => {};
console.error = () => {};
test.after(() => { globalThis.fetch = realFetch; console.log = realLog; console.warn = realWarn; console.error = realError; });

const json = (body, ok = true, status = 200, headers = {}) => ({
  ok, status, json: async () => body, text: async () => JSON.stringify(body),
  headers: { get: k => headers[k.toLowerCase()] ?? null },
});

const ROLES = { doctor: 'doctor', reception: 'receptionist' };
function supabaseAnswer(url, opts) {
  const token = String(opts?.headers?.Authorization || '').replace('Bearer ', '');
  if (url.includes('/auth/v1/user')) return json({ id: `user-${token}`, email: `${token}@example.test`, user_metadata: {} });
  if (url.includes('/rest/v1/clinic_members')) {
    const who = decodeURIComponent((url.match(/user_id=eq\.([^&]+)/) || [])[1] || '').replace('user-', '');
    return json([{ role: ROLES[who] || 'doctor', clinic_id: 'clinic-1', clinics: { code: 'TESTCL', name: 'Test' } }]);
  }
  if (url.includes('/rest/v1/platform_admins')) return json([]);
  if (url.includes('/rest/v1/access_pins')) return json([{ email: 'x' }]);
  if (url.includes('/rest/v1/suspended_users')) return json([]);
  return null;
}

function installNoProviders() {
  const calls = { openai: [], gemini: [] };
  globalThis.fetch = async (url, opts = {}) => {
    const textUrl = String(url);
    const sb = supabaseAnswer(textUrl, opts);
    if (sb) return sb;
    if (textUrl.includes('generativelanguage.googleapis.com')) {
      calls.gemini.push(textUrl);
      return json({ models: [] });
    }
    if (textUrl.includes('api.openai.com')) {
      calls.openai.push({ url: textUrl, auth: opts.headers?.Authorization });
      return json({ error: 'provider must not be called' }, false, 500);
    }
    throw new Error(`unexpected fetch in test: ${textUrl}`);
  };
  return calls;
}

function call(body, token = 'doctor') {
  const req = Readable.from(body === undefined ? [] : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))]);
  req.method = 'POST';
  req.url = '/api/ai-voice/chunk';
  req.headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  req.socket = { remoteAddress: '127.0.0.1' };
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200, headers: {}, headersSent: false, writableEnded: false,
      setHeader(k, v) { this.headers[k] = v; },
      writeHead(s, h) { this.statusCode = s; Object.assign(this.headers, h || {}); this.headersSent = true; },
      end(b) { this.writableEnded = true; let parsed = null; try { parsed = JSON.parse(b || 'null'); } catch { /* not json */ } resolve({ status: this.statusCode, body: parsed, raw: b, headers: this.headers }); },
    };
    handleRepertoryApi(req, res, () => reject(new Error('route not handled'))).catch(reject);
  });
}

const wavPiece = { audioBase64: Buffer.from('RIFF-fake-wav').toString('base64'), mimeType: 'audio/wav', index: 3, language: 'en-IN' };
const DISABLED = {
  success: false,
  disabled: true,
  error: 'GPT transcription is disabled. The voice screen now uses AssemblyAI.',
};

test.beforeEach(() => {
  resetRateLimits(); resetGeminiModelCache();
  process.env.OPENAI_API_KEY = 'fake-openai';
  delete process.env.GEMINI_API_KEY; delete process.env.GROQ_API_KEY;
  delete process.env.VOICE_TRANSCRIBER; delete process.env.LEMONFOX_API_KEY;
});

test('the repertory gives the vocabulary: most used remedies first, spoken short names', () => {
  const remedies = loadRemedyVocabulary(getDatabase(), 50);
  assert.ok(remedies.length >= 30);
  assert.ok(remedies.slice(0, 5).includes('Phosphorus'), 'Phosphorus has the most rubrics in this repertory');
  assert.equal(spokenName('Lycopodium Clavatum'), 'Lycopodium');
  assert.equal(spokenName('Nux Vomica'), 'Nux Vomica');
  assert.equal(spokenName('Natrium Muriaticum'), 'Natrium Muriaticum');
});

test('lay words in the transcript find repertory rubrics (synonyms)', async () => {
  const { expandQueryWithSynonyms, queryMatchingRubrics, synonymRubricQueries } = await import('../server/aiVoiceSynthesizer.js');
  const queries = synonymRubricQueries('I keep crying and I cannot sleep at night');
  assert.ok(queries.some(q => q.q === 'weeping*'), 'crying -> weeping');
  assert.ok(queries.some(q => q.q === 'sleeplessness*'), 'cannot sleep -> sleeplessness');
  const expanded = expandQueryWithSynonyms([{ q: 'crying*', chapter: 'Mind', evidence: 'crying at night' }]);
  assert.ok(expanded.some(q => q.q === 'weeping*' && q.evidence === 'crying at night'), 'the patient quote stays');
  const found = queryMatchingRubrics(getDatabase(), [{ q: 'weeping*', chapter: 'Mind' }], 5);
  assert.ok(found.length > 0, 'the 178k repertory answers the expanded word');
});

test('a misheard remedy name is fixed only right before a potency', () => {
  const index = buildRemedyIndex(loadRemedyVocabulary(getDatabase()));
  assert.equal(correctRemedyNames('Palsatila 200 do baar', index), 'Pulsatilla 200 do baar');
  assert.equal(correctRemedyNames('Lycopodum 1M ek dose', index), 'Lycopodium 1M ek dose');
  assert.equal(correctRemedyNames('palsatila lijiye', index), 'palsatila lijiye', 'no potency, no change');
  assert.equal(correctRemedyNames('dard 30 din se', index), 'dard 30 din se', 'short words are never changed');
  assert.equal(correctRemedyNames('Bryonia 30', index), 'Bryonia 30');
  assert.equal(correctRemedyNames('pichle mahine 30 tarikh', index), 'pichle mahine 30 tarikh', 'ordinary words far from any remedy stay');
});

test('chunk route is blocked with 410 and makes zero OpenAI/Gemini calls, even with stale env', async () => {
  const calls = installNoProviders();
  for (const body of [wavPiece, '{not json', { ...wavPiece, audioBase64: '', mimeType: 'text/html', index: -1 }]) {
    const r = await call(body);
    assert.equal(r.status, 410);
    assert.deepEqual(r.body, DISABLED);
  }
  process.env.VOICE_TRANSCRIBER = 'english';
  assert.deepEqual((await call(wavPiece)).body, DISABLED);
  process.env.VOICE_TRANSCRIBER = 'gemini';
  assert.equal((await call(wavPiece)).status, 410);
  process.env.LEMONFOX_API_KEY = 'fake-lemonfox';
  process.env.GROQ_API_KEY = 'fake-groq';
  assert.equal((await call(wavPiece)).status, 410);
  assert.equal(calls.openai.length, 0);
  assert.equal(calls.gemini.length, 0);
});

test('chunk route still blocks front desk accounts at the role gate', async () => {
  const calls = installNoProviders();
  const r = await call(wavPiece, 'reception');
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'FORBIDDEN_ROLE');
  assert.equal(calls.openai.length, 0);
  assert.equal(calls.gemini.length, 0);
});
