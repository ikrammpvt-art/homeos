// The piece-by-piece voice route (/api/ai-voice/chunk), remedy vocabulary and fix-ups, with fake
// Supabase, OpenAI and Gemini answers. Run from the project root (it reads data/homeopathy_master.db):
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

// Plays OpenAI answers in order and records what each call asked for. `gemini` (optional) answers Gemini calls.
function installOpenAI(answers, gemini = null) {
  const asked = [];
  asked.gemini = [];
  globalThis.fetch = async (url, opts = {}) => {
    url = String(url);
    const sb = supabaseAnswer(url, opts);
    if (sb) return sb;
    if (url === 'https://api.openai.com/v1/audio/transcriptions') {
      asked.push({
        url, model: opts.body.get('model'), languages: opts.body.getAll('languages[]'),
        prompt: opts.body.get('prompt'), file: opts.body.get('file'), auth: opts.headers.Authorization,
      });
      return answers[Math.min(asked.length - 1, answers.length - 1)];
    }
    if (gemini && url.includes('generativelanguage.googleapis.com')) {
      if (url.includes('/models?')) return json({ models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 }] });
      asked.gemini.push(JSON.parse(opts.body));
      return gemini(asked.gemini.length);
    }
    throw new Error(`unexpected fetch in test: ${url}`);
  };
  return asked;
}

function call(body, token = 'doctor') {
  const req = Readable.from([Buffer.from(JSON.stringify(body))]);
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

test('chunk route: gpt-transcribe word for word, language hints, remedy names fixed', async () => {
  const asked = installOpenAI([json({ text: 'Palsatila 200 do baar लीजिए। दो हफ्ते से सिर में दर्द है।', languages: [{ code: 'hi' }] })],
    () => assert.fail('Gemini must not write out the piece'));
  const r = await call(wavPiece);
  assert.equal(r.status, 200);
  assert.equal(r.body.engine, 'openai');
  assert.equal(r.body.language, 'hi');
  assert.equal(r.body.dropped, 0);
  assert.deepEqual(r.body.lines, [
    { text: 'Pulsatilla 200 do baar लीजिए।', unsure: false },
    { text: 'दो हफ्ते से सिर में दर्द है।', unsure: false },
  ]);
  assert.equal(asked.length, 1);
  assert.equal(asked[0].model, 'gpt-transcribe');
  assert.deepEqual(asked[0].languages, ['hi', 'en'], 'Mixed is Hindi + English');
  assert.match(asked[0].prompt, /homeopathy clinic/i);
  assert.equal(asked[0].auth, 'Bearer fake-openai');
  assert.equal(asked[0].file.name, 'consultation.wav');

  await call({ ...wavPiece, language: 'mr-IN' });
  assert.deepEqual(asked[1].languages, ['mr', 'en']);
  await call({ ...wavPiece, language: 'auto' });
  assert.deepEqual(asked[2].languages, [], 'auto leaves language detection to the service');
  assert.equal(asked.gemini.length, 0);
});

test('chunk route ignores stale voice mode variables: every consultation stays word for word', async () => {
  process.env.VOICE_TRANSCRIBER = 'english';
  const asked = installOpenAI([json({ text: 'दो हफ्ते से सिर में दर्द है।', languages: [{ code: 'hi' }] })],
    () => assert.fail('Gemini must never be called'));
  let r = await call(wavPiece);
  assert.equal(r.status, 200);
  assert.equal(r.body.engine, 'openai');
  process.env.VOICE_TRANSCRIBER = 'gemini';
  r = await call(wavPiece);
  assert.equal(r.status, 200);
  assert.equal(r.body.engine, 'openai');
  assert.equal(asked.gemini.length, 0);
});

test('chunk route: busy is passed back at once with a wait time, so the browser keeps the piece', async () => {
  const asked = installOpenAI([json({ error: 'rate limit' }, false, 429, { 'retry-after': '37' })]);
  const r = await call(wavPiece);
  assert.equal(asked.length, 1, 'no waiting on the server');
  assert.equal(r.status, 429);
  assert.equal(r.body.busy, true);
  assert.equal(r.body.retryAfter, 37);
  assert.equal(r.headers['Retry-After'], '37');
});

test('chunk route: errors are plain, provider text never reaches the browser', async () => {
  installOpenAI([json({ error: 'secret provider detail' }, false, 400)]);
  let r = await call(wavPiece);
  assert.equal(r.status, 422);
  assert.ok(!/secret provider detail/.test(r.raw));

  installOpenAI([json({ error: 'secret provider detail' }, false, 503)]);
  r = await call(wavPiece);
  assert.equal(r.status, 502);
  assert.equal(r.body.retry, true);
  assert.ok(!/secret provider detail/.test(r.raw));

  installOpenAI([json({ error: 'bad key' }, false, 401)]);
  r = await call(wavPiece);
  assert.equal(r.status, 503);
  assert.equal(r.body.notSetUp, true);
  assert.ok(!/bad key/.test(r.raw));

  // Only an OpenAI key counts; an old key name does nothing.
  delete process.env.OPENAI_API_KEY;
  process.env.LEMONFOX_API_KEY = 'fake-lemonfox';
  process.env.GROQ_API_KEY = 'fake-groq';
  installOpenAI([]);
  r = await call(wavPiece);
  assert.equal(r.status, 503);
  assert.equal(r.body.notSetUp, true);
});

test('chunk route: bad requests are refused, front desk accounts are blocked', async () => {
  installOpenAI([json({ text: 'x', languages: [] })]);
  assert.equal((await call({ ...wavPiece, mimeType: 'text/html' })).status, 400);
  assert.equal((await call({ ...wavPiece, index: -1 })).status, 400);
  assert.equal((await call({ ...wavPiece, audioBase64: '' })).status, 400);
  assert.equal((await call({ ...wavPiece, audioBase64: Buffer.alloc(6 * 1024 * 1024 + 10).toString('base64') })).status, 413);
  assert.equal((await call(wavPiece, 'reception')).status, 403);
});
