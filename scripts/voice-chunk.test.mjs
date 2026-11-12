// The piece-by-piece voice route (/api/ai-voice/chunk), its Whisper rules and the repertory vocabulary,
// with fake Supabase and Groq answers. Run from the project root (it reads data/homeopathy_master.db):
//   npx -p node@22.23.4 node --test scripts/voice-chunk.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

process.env.SUPABASE_A_URL = 'https://fake-project.supabase.test';
process.env.SUPABASE_A_SECRET_KEY = 'fake-secret';
process.env.SUPABASE_A_PUBLISHABLE_KEY = 'fake-publishable';
process.env.GROQ_API_KEY = 'fake-groq';
delete process.env.GEMINI_API_KEY;

const { handleRepertoryApi, getDatabase } = await import('../server/repertoryApi.js');
const { resetRateLimits } = await import('../server/authGate.js');
const { transcribeAudioDetailed, whisperLanguageFor } = await import('../server/groqWhisperService.js');
const { whisperPrompt, estimateWhisperTokens, CODE_MIXED_HINT, spokenName, buildRemedyIndex, correctRemedyNames, loadRemedyVocabulary } = await import('../server/voiceVocabulary.js');
const { segmentsToLines } = await import('../server/voiceTranscript.js');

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

// Plays Groq answers in order and records what each call asked for.
function installGroq(answers) {
  const asked = [];
  globalThis.fetch = async (url, opts = {}) => {
    url = String(url);
    const sb = supabaseAnswer(url, opts);
    if (sb) return sb;
    if (url.includes('api.groq.com')) {
      asked.push({ language: opts.body.get('language'), prompt: opts.body.get('prompt'), temperature: opts.body.get('temperature'), file: opts.body.get('file') });
      return answers[Math.min(asked.length - 1, answers.length - 1)];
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

test.beforeEach(() => { resetRateLimits(); process.env.GROQ_API_KEY = 'fake-groq'; });

test('the repertory gives the vocabulary: most used remedies first, spoken short names', () => {
  const remedies = loadRemedyVocabulary(getDatabase(), 50);
  assert.ok(remedies.length >= 30);
  assert.ok(remedies.slice(0, 5).includes('Phosphorus'), 'Phosphorus has the most rubrics in this repertory');
  assert.equal(spokenName('Lycopodium Clavatum'), 'Lycopodium');
  assert.equal(spokenName('Nux Vomica'), 'Nux Vomica');
  assert.equal(spokenName('Natrium Muriaticum'), 'Natrium Muriaticum');
});

test('the Whisper prompt holds the style hint, remedy names and the end of the last piece, and stays short', () => {
  const remedies = loadRemedyVocabulary(getDatabase());
  const prompt = whisperPrompt({ remedies, context: 'x'.repeat(50) + ' ' + Array.from({ length: 100 }, (_, i) => `w${i}`).join(' ') });
  assert.ok(prompt.startsWith(CODE_MIXED_HINT), 'Devanagari with English words, not Hindi in English letters');
  assert.match(prompt, /Pulsatilla/);
  assert.match(prompt, /w99$/);
  assert.ok(estimateWhisperTokens(prompt) <= 190, 'stays under Whisper\'s 224-token prompt limit');
  const hindiContext = 'मेरे सिर में बहुत दर्द हो रहा है और कमर में भी थोड़ा left side से दर्द है, समझ नहीं आ रहा मैं क्या करूँ';
  const withHindi = whisperPrompt({ remedies, context: hindiContext });
  assert.ok(estimateWhisperTokens(withHindi) <= 190);
  assert.match(withHindi, /क्या करूँ$/, 'the newest words are kept');
  assert.match(withHindi, /Phosphorus/, 'some remedies still fit');
  assert.doesNotMatch(whisperPrompt({ remedies, withStyleHint: false }), /दर्द/);
  assert.equal(whisperPrompt({ withStyleHint: false }), '');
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

test('language codes: mixed mode is auto, Indian languages are forced', () => {
  assert.equal(whisperLanguageFor('en-IN'), null);
  assert.equal(whisperLanguageFor(''), null);
  assert.equal(whisperLanguageFor('hi-IN'), 'hi');
  assert.equal(whisperLanguageFor('gu-IN'), 'gu');
  assert.equal(whisperLanguageFor('ta'), 'ta');
  assert.equal(whisperLanguageFor('xx-IN'), null);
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

test('a piece guessed as a language nobody speaks is written out again in the main language', async () => {
  const asked = installGroq([
    answer('malay', [seg('mala khup tap ahe', { avg_logprob: -0.9 })]),
    answer('marathi', [seg('मला खूप ताप आहे', { avg_logprob: -0.3 })]),
  ]);
  const out = await transcribeAudioDetailed(Buffer.from('a'), 'audio/wav', 'en-IN', { fallbackLanguage: 'mr', waits: [] });
  assert.equal(asked.length, 2);
  assert.equal(asked[0].language, null);
  assert.equal(asked[1].language, 'mr');
  assert.equal(out.text, 'मला खूप ताप आहे');
  assert.equal(out.redo, 'language');
});

test('a piece where Whisper looped is tried once more with a little randomness; the better answer is kept', async () => {
  const asked = installGroq([
    answer('hindi', [seg('sar mein dard'), seg('hai hai hai hai hai hai', { compression_ratio: 3.2 })]),
    answer('hindi', [seg('sar mein dard'), seg('subah se hai')]),
  ]);
  const out = await transcribeAudioDetailed(Buffer.from('a'), 'audio/wav', 'hi-IN', { retryLoops: true, waits: [] });
  assert.equal(asked.length, 2);
  assert.equal(asked[0].temperature, '0');
  assert.equal(asked[1].temperature, '0.2');
  assert.equal(asked[1].language, 'hi');
  assert.equal(out.text, 'sar mein dard\nsubah se hai');
  assert.equal(out.redo, 'loops');
});

test('chunk route: writes out one piece with the repertory vocabulary and the previous text', async () => {
  const asked = installGroq([answer('hindi', [seg('Palsatila 200 do baar'), seg('aur kuch?', { avg_logprob: -1.3 })])]);
  const r = await call(wavPiece);
  assert.equal(r.status, 200);
  assert.equal(r.body.success, true);
  assert.equal(r.body.index, 3);
  assert.deepEqual(r.body.lines, [{ text: 'Pulsatilla 200 do baar', unsure: false }, { text: 'aur kuch?', unsure: true }]);
  assert.equal(asked.length, 1);
  assert.equal(asked[0].language, null, 'mixed mode lets Whisper detect each piece');
  assert.match(asked[0].prompt, /Phosphorus/);
  assert.match(asked[0].prompt, /pehle ki baat$/);
  assert.equal(asked[0].file.name, 'consultation.wav');
});

test('chunk route: busy Groq is passed back at once with a wait time, so the browser keeps the piece', async () => {
  const asked = installGroq([json({ error: 'rate limit' }, false, 429, { 'retry-after': '37' })]);
  const r = await call(wavPiece);
  assert.equal(asked.length, 1, 'no waiting on the server');
  assert.equal(r.status, 429);
  assert.equal(r.body.busy, true);
  assert.equal(r.body.retryAfter, 37);
  assert.equal(r.headers['Retry-After'], '37');
});

test('chunk route: errors are plain, provider text never reaches the browser', async () => {
  installGroq([json({ error: 'secret provider detail' }, false, 400)]);
  let r = await call(wavPiece);
  assert.equal(r.status, 422);
  assert.ok(!/secret provider detail/.test(r.raw));

  installGroq([json({ error: 'secret provider detail' }, false, 503)]);
  r = await call(wavPiece);
  assert.equal(r.status, 502);
  assert.equal(r.body.retry, true);

  delete process.env.GROQ_API_KEY;
  installGroq([]);
  r = await call(wavPiece);
  assert.equal(r.status, 503);
  assert.equal(r.body.notSetUp, true);
});

test('chunk route: bad requests are refused, front desk accounts are blocked', async () => {
  installGroq([answer('hindi', [seg('x')])]);
  assert.equal((await call({ ...wavPiece, mimeType: 'text/html' })).status, 400);
  assert.equal((await call({ ...wavPiece, index: -1 })).status, 400);
  assert.equal((await call({ ...wavPiece, audioBase64: '' })).status, 400);
  assert.equal((await call({ ...wavPiece, audioBase64: Buffer.alloc(6 * 1024 * 1024 + 10).toString('base64') })).status, 413);
  assert.equal((await call(wavPiece, 'reception')).status, 403);
});
