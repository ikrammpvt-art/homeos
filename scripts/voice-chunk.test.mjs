// The piece-by-piece voice route (/api/ai-voice/chunk), the English transcript and the repertory vocabulary,
// with fake Supabase, Gemini and Lemonfox answers. Run from the project root (it reads data/homeopathy_master.db):
//   npx -p node@22.23.4 node --test scripts/voice-chunk.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

process.env.SUPABASE_A_URL = 'https://fake-project.supabase.test';
process.env.SUPABASE_A_SECRET_KEY = 'fake-secret';
process.env.SUPABASE_A_PUBLISHABLE_KEY = 'fake-publishable';
process.env.LEMONFOX_API_KEY = 'fake-lemonfox';
delete process.env.GEMINI_API_KEY;

const { handleRepertoryApi, getDatabase } = await import('../server/repertoryApi.js');
const { resetRateLimits } = await import('../server/authGate.js');
const { spokenName, buildRemedyIndex, correctRemedyNames, loadRemedyVocabulary } = await import('../server/voiceVocabulary.js');
const { segmentsToLines } = await import('../server/voiceTranscript.js');
const { resetGeminiModelCache } = await import('../server/geminiModels.js');
const { parseTurns, turnsToLines, buildEnglishTranscriptPrompt, geminiCanListen } = await import('../server/geminiAudioTranscribe.js');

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
const seg = (text, extra = {}) => ({ text, no_speech_prob: 0.01, avg_logprob: -0.2, compression_ratio: 1.3, ...extra });
const answer = (language, segments) => json({ language, text: segments.map(s => s.text).join(' '), segments });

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

// Plays Lemonfox answers in order and records what each call asked for. `gemini` (optional) answers Gemini calls.
function installLemonfox(answers, gemini = null) {
  const asked = [];
  asked.gemini = [];
  globalThis.fetch = async (url, opts = {}) => {
    url = String(url);
    const sb = supabaseAnswer(url, opts);
    if (sb) return sb;
    if (url.includes('api.lemonfox.ai')) {
      asked.push({ url, translate: opts.body.get('translate'), model: opts.body.get('model'), language: opts.body.get('language'), prompt: opts.body.get('prompt'), file: opts.body.get('file') });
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

const wavPiece = { audioBase64: Buffer.from('RIFF-fake-wav').toString('base64'), mimeType: 'audio/wav', index: 3, language: 'en-IN', languageHint: 'mr', context: 'pehle ki baat' };

test.beforeEach(() => { resetRateLimits(); resetGeminiModelCache(); process.env.LEMONFOX_API_KEY = 'fake-lemonfox'; delete process.env.GROQ_API_KEY; delete process.env.GEMINI_API_KEY; delete process.env.VOICE_TRANSCRIBER; });
const geminiText = text => json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }] });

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

test('lines keep Whisper\'s doubt and count what was dropped', () => {
  const out = segmentsToLines([
    seg('Namaste'),
    seg('kuch bola', { avg_logprob: -1.4 }),
    seg('Thank you.', { no_speech_prob: 0.9, avg_logprob: -0.5 }),
    seg('dard dard dard dard', { compression_ratio: 3 }),
  ], '', { lowConfidence: -1 });
  assert.deepEqual(out.lines, [{ text: 'Namaste', unsure: false }, { text: 'kuch bola', unsure: true }]);
  assert.equal(out.dropped, 2);
  assert.equal(out.loops, 1);
});

test('chunk route (default): Lemonfox translates the piece into English, told the spoken language; Gemini not used for the words', async () => {
  process.env.GEMINI_API_KEY = 'fake-gemini';
  const asked = installLemonfox([answer('english', [seg('I have had a headache for two weeks.'), seg('Palsatila 200 twice a day.')])],
    () => assert.fail('Gemini must not write out the piece by default'));
  const r = await call(wavPiece);
  assert.equal(r.status, 200);
  assert.equal(r.body.engine, 'lemonfox');
  assert.equal(r.body.language, 'english');
  assert.deepEqual(r.body.lines, [{ text: 'I have had a headache for two weeks.', unsure: false }, { text: 'Pulsatilla 200 twice a day.', unsure: false }]);
  assert.equal(asked.length, 1);
  assert.equal(asked[0].translate, 'true', 'asked for English');
  assert.equal(asked[0].language, 'hi', 'Mixed is told Hindi so it is never taken for Urdu');
  assert.equal(asked[0].prompt, null);
  assert.equal(asked[0].file.name, 'consultation.wav');

  await call({ ...wavPiece, language: 'mr-IN' });
  assert.equal(asked[1].translate, 'true');
  assert.equal(asked[1].language, 'mr');
  await call({ ...wavPiece, language: 'en' });
  assert.equal(asked[2].language, 'en');
});

test('chunk route (VOICE_TRANSCRIBER=lemonfox): word for word in the spoken language, remedy names fixed, foreign script [unclear]', async () => {
  process.env.VOICE_TRANSCRIBER = 'lemonfox';
  process.env.GEMINI_API_KEY = 'fake-gemini';
  const asked = installLemonfox([answer('hindi', [seg('Palsatila 200 do baar लीजिए।'), seg('काफी 스트레스 है।', { avg_logprob: -0.2 })])],
    () => assert.fail('Gemini must not write out the piece by default'));
  const r = await call(wavPiece);
  assert.equal(r.status, 200);
  assert.equal(r.body.engine, 'lemonfox');
  assert.equal(r.body.language, 'hi');
  assert.deepEqual(r.body.lines, [{ text: 'Pulsatilla 200 do baar लीजिए।', unsure: false }, { text: 'काफी [unclear] है।', unsure: true }]);
  assert.equal(asked.length, 1);
  assert.equal(asked[0].translate, null, 'never translated');
  assert.equal(asked[0].language, 'hi', 'Mixed is told Hindi so it is not written in Urdu script');
  assert.equal(asked[0].prompt, null);
  assert.equal(asked[0].file.name, 'consultation.wav');

  await call({ ...wavPiece, language: 'mr-IN' });
  assert.equal(asked[1].language, 'mr');
});

// ---- The Gemini way (VOICE_TRANSCRIBER=gemini, Step 180), kept for later ----
test('Gemini way without a Gemini key: Lemonfox translates the piece into English, remedy names fixed', async () => {
  process.env.VOICE_TRANSCRIBER = 'gemini';
  const asked = installLemonfox([answer('english', [seg('Palsatila 200 twice a day'), seg('anything else?', { avg_logprob: -1.3 })])]);
  const r = await call(wavPiece);
  assert.equal(r.status, 200);
  assert.equal(r.body.success, true);
  assert.equal(r.body.index, 3);
  assert.equal(r.body.language, 'english');
  assert.equal(r.body.engine, 'lemonfox');
  assert.deepEqual(r.body.lines, [{ text: 'Pulsatilla 200 twice a day', unsure: false }, { text: 'anything else?', unsure: true }]);
  assert.equal(asked.length, 1);
  assert.equal(asked[0].translate, 'true', 'asked for English');
  assert.equal(asked[0].model, null);
  assert.equal(asked[0].language, 'hi', 'told the spoken language (Mixed = Hindi)');
  assert.equal(asked[0].prompt, null, 'Lemonfox drops the end of a piece when given a prompt');
  assert.equal(asked[0].file.name, 'consultation.wav');
});

test('Gemini way: it listens and answers in English with Doctor / Patient; Lemonfox is not used', async () => {
  process.env.VOICE_TRANSCRIBER = 'gemini';
  process.env.GEMINI_API_KEY = 'fake-gemini';
  const turns = { turns: [
    { speaker: 'Doctor', text: 'Since when do you have the headache?' },
    { speaker: 'Patient', text: 'For two weeks.' },
    { speaker: 'Patient', text: 'Worse at night, I took Palsatila 200.' },
    { speaker: 'Unknown', text: 'Some [unclear] words.' },
  ] };
  const asked = installLemonfox([], () => geminiText(JSON.stringify(turns)));
  const r = await call({ ...wavPiece, language: 'mr-IN' });
  assert.equal(r.status, 200);
  assert.equal(r.body.engine, 'gemini');
  assert.deepEqual(r.body.lines, [
    { text: 'Doctor: Since when do you have the headache?', unsure: false },
    { text: 'Patient: For two weeks. Worse at night, I took Pulsatilla 200.', unsure: false },
    { text: 'Some [unclear] words.', unsure: true },
  ]);
  assert.equal(asked.length, 0, 'Lemonfox not called');
  const sent = asked.gemini[0];
  const parts = sent.contents[0].parts;
  assert.match(parts[0].text, /mostly Marathi/);
  assert.equal(parts[1].inlineData.mimeType, 'audio/wav');
  assert.equal(Buffer.from(parts[1].inlineData.data, 'base64').toString(), 'RIFF-fake-wav');
  assert.equal(sent.generationConfig.thinkingConfig.thinkingBudget, 0);
  assert.equal(sent.generationConfig.responseSchema.properties.turns.type, 'ARRAY');
});

test('Gemini way: a Gemini answer in Urdu or Devanagari script is refused and Lemonfox translates instead', async () => {
  process.env.VOICE_TRANSCRIBER = 'gemini';
  process.env.GEMINI_API_KEY = 'fake-gemini';
  const asked = installLemonfox([answer('english', [seg('My head is hurting.')])],
    () => geminiText(JSON.stringify({ turns: [{ speaker: 'Patient', text: 'میرا سر درد دے رہا ہے' }] })));
  const r = await call(wavPiece);
  assert.equal(r.status, 200);
  assert.equal(r.body.engine, 'lemonfox');
  assert.deepEqual(r.body.lines, [{ text: 'My head is hurting.', unsure: false }]);
  assert.ok(asked.gemini.length >= 1);
});

test('Gemini way: Gemini down and no Lemonfox key is "try again", not "not set up"', async () => {
  process.env.VOICE_TRANSCRIBER = 'gemini';
  process.env.GEMINI_API_KEY = 'fake-gemini';
  delete process.env.LEMONFOX_API_KEY;
  installLemonfox([], () => json({ error: 'busy' }, false, 503));
  const r = await call(wavPiece);
  assert.equal(r.status, 502);
  assert.equal(r.body.retry, true);
});

test('English transcript helpers: shape, script and size checks', () => {
  assert.equal(parseTurns('not json'), null);
  assert.equal(parseTurns('{"x":1}'), null);
  assert.deepEqual(parseTurns('```json\n{"turns":[{"speaker":"Nurse","text":"  hi  there "}]}\n```'), [{ speaker: 'Unknown', text: 'hi there' }]);
  assert.equal(parseTurns(JSON.stringify({ turns: [{ speaker: 'Patient', text: 'मेरा सिर दर्द' }] })), null);
  assert.deepEqual(parseTurns('{"turns":[]}'), [], 'no speech is a valid answer');
  assert.deepEqual(turnsToLines([{ speaker: 'Unknown', text: 'a' }, { speaker: 'Unknown', text: 'b' }]), [{ text: 'a', unsure: false }, { text: 'b', unsure: false }]);
  assert.match(buildEnglishTranscriptPrompt('en-IN'), /Hindi, Marathi, English, or a mix/);
  assert.match(buildEnglishTranscriptPrompt('hi-IN'), /mostly Hindi/);
  assert.equal(geminiCanListen(1000, 'audio/wav', 'k'), true);
  assert.equal(geminiCanListen(1000, 'audio/wav', ''), false);
  assert.equal(geminiCanListen(1000, 'audio/wav', 'OFFLINE'), false);
  assert.equal(geminiCanListen(15 * 1024 * 1024, 'audio/wav', 'k'), false, 'too big to send inside one request');
  assert.equal(geminiCanListen(1000, 'text/html', 'k'), false);
});

test('chunk route: busy Lemonfox is passed back at once with a wait time, so the browser keeps the piece', async () => {
  const asked = installLemonfox([json({ error: 'rate limit' }, false, 429, { 'retry-after': '37' })]);
  const r = await call(wavPiece);
  assert.equal(asked.length, 1, 'no waiting on the server');
  assert.equal(r.status, 429);
  assert.equal(r.body.busy, true);
  assert.equal(r.body.retryAfter, 37);
  assert.equal(r.headers['Retry-After'], '37');
});

test('chunk route: errors are plain, provider text never reaches the browser', async () => {
  installLemonfox([json({ error: 'secret provider detail' }, false, 400)]);
  let r = await call(wavPiece);
  assert.equal(r.status, 422);
  assert.ok(!/secret provider detail/.test(r.raw));

  installLemonfox([json({ error: 'secret provider detail' }, false, 503)]);
  r = await call(wavPiece);
  assert.equal(r.status, 502);
  assert.equal(r.body.retry, true);

  // A Groq key alone does nothing any more: Groq is never asked (the fake would throw on its address).
  delete process.env.LEMONFOX_API_KEY;
  process.env.GROQ_API_KEY = 'fake-groq';
  installLemonfox([]);
  r = await call(wavPiece);
  assert.equal(r.status, 503);
  assert.equal(r.body.notSetUp, true);
});

test('chunk route: bad requests are refused, front desk accounts are blocked', async () => {
  installLemonfox([answer('hindi', [seg('x')])]);
  assert.equal((await call({ ...wavPiece, mimeType: 'text/html' })).status, 400);
  assert.equal((await call({ ...wavPiece, index: -1 })).status, 400);
  assert.equal((await call({ ...wavPiece, audioBase64: '' })).status, 400);
  assert.equal((await call({ ...wavPiece, audioBase64: Buffer.alloc(6 * 1024 * 1024 + 10).toString('base64') })).status, 413);
  assert.equal((await call(wavPiece, 'reception')).status, 403);
});
