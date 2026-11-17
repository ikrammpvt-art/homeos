// The real /api/ai-voice-analyze and /api/ai-voice/status routes, with fake Supabase, Lemonfox and Gemini answers.
// Nothing leaves this machine. Run from the project root (it reads data/homeopathy_master.db):
//   npx -p node@22.23.4 node --test scripts/voice-route.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

process.env.SUPABASE_A_URL = 'https://fake-project.supabase.test';
process.env.SUPABASE_A_SECRET_KEY = 'fake-secret';
process.env.SUPABASE_A_PUBLISHABLE_KEY = 'fake-publishable';
process.env.LEMONFOX_API_KEY = 'fake-lemonfox';
delete process.env.GROQ_API_KEY;
delete process.env.GEMINI_API_KEY;
delete process.env.VOICE_LABEL_MODE;

const { handleRepertoryApi } = await import('../server/repertoryApi.js');
const { resetGeminiModelCache } = await import('../server/geminiModels.js');
const { resetRateLimits } = await import('../server/authGate.js').catch(() => ({}));

const realFetch = globalThis.fetch;
const realLog = console.log;
const realWarn = console.warn;
console.log = () => {};
console.warn = () => {};
test.after(() => { globalThis.fetch = realFetch; console.log = realLog; console.warn = realWarn; });

const json = (body, ok = true, status = 200) => ({ ok, status, json: async () => body, text: async () => JSON.stringify(body) });

// Role of the fake signed-in user, per token.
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

// Lemonfox (Whisper) answers in order; Gemini answers by what the prompt asks.
function installFakes({ whisper, gemini = 'ok' }) {
  const calls = { lemonfox: [], gemini: 0 };
  globalThis.fetch = async (url, opts = {}) => {
    url = String(url);
    const sb = supabaseAnswer(url, opts);
    if (sb) return sb;
    if (url.includes('api.lemonfox.ai')) {
      calls.lemonfox.push({ url, translate: opts.body.get('translate'), language: opts.body.get('language'), prompt: opts.body.get('prompt') });
      const next = whisper[Math.min(calls.lemonfox.length - 1, whisper.length - 1)];
      return json(next);
    }
    if (url.includes('generativelanguage.googleapis.com')) {
      if (url.includes('/models?')) return json({ models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 }] });
      calls.gemini++;
      if (gemini === 'down') return json({ error: 'busy' }, false, 503);
      const prompt = JSON.parse(opts.body).contents[0].parts[0].text;
      let text;
      if (/English letters \(Roman script\), word for word/.test(prompt)) text = '{}';
      else if (/correcting a clinic consultation transcript/.test(prompt)) text = JSON.stringify({ lines: [{ n: 1, text: 'Mere sir mein tenderness ke patches aa rahe hain.' }, { n: 2, text: 'Neend nahi aati.' }] });
      else if (/who is speaking: D = Doctor/.test(prompt)) text = '1:P';
      else text = JSON.stringify({ caseSynthesis: 'Presenting complaints\n- Headache', physicalGenerals: {}, caseHistory: {} });
      return json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }] });
    }
    throw new Error(`unexpected fetch in test: ${url}`);
  };
  return calls;
}

function fakeReq(method, url, body, token = 'doctor') {
  const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
  req.method = method;
  req.url = url;
  req.headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  req.socket = { remoteAddress: '127.0.0.1' };
  return req;
}
function call(method, url, body, token) {
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200, headers: {}, headersSent: false, writableEnded: false,
      setHeader(k, v) { this.headers[k] = v; },
      writeHead(s, h) { this.statusCode = s; Object.assign(this.headers, h || {}); this.headersSent = true; },
      end(b) { this.writableEnded = true; let parsed = null; try { parsed = JSON.parse(b || 'null'); } catch { /* not json */ } resolve({ status: this.statusCode, body: parsed, raw: b }); },
    };
    handleRepertoryApi(fakeReq(method, url, body, token), res, () => reject(new Error('route not handled'))).catch(reject);
  });
}

const audio = { audioBase64: `data:audio/webm;base64,${Buffer.from('fake-audio').toString('base64')}`, mimeType: 'audio/webm', language: 'en-IN' };
const segs = texts => texts.map(text => ({ text, no_speech_prob: 0.01, avg_logprob: -0.2 }));
const ROMAN = 'bhai mera sar zid de raha hai meri tabiyat achhi nahi hai';

test.beforeEach(() => { resetGeminiModelCache(); resetRateLimits?.(); delete process.env.GEMINI_API_KEY; delete process.env.VOICE_LABEL_MODE; delete process.env.VOICE_TRANSCRIBER; });

test('one-file recording (VOICE_TRANSCRIBER=english): Lemonfox translates it into English, told Hindi for Mixed; no Gemini in the transcript', async () => {
  process.env.VOICE_TRANSCRIBER = 'english';
  process.env.GEMINI_API_KEY = 'fake-gemini';
  const calls = installFakes({ whisper: [{ language: 'english', text: 'My head is hurting.', segments: segs(['My head is hurting.']) }] });
  const { status, body } = await call('POST', '/api/ai-voice-analyze', audio);
  assert.equal(status, 200);
  assert.equal(calls.lemonfox.length, 1);
  assert.equal(calls.lemonfox[0].translate, 'true');
  assert.equal(calls.lemonfox[0].language, 'hi');
  assert.equal(body.transcript, 'My head is hurting.');
  assert.equal(body.result.speakerLabels, 'off');
  assert.equal(calls.gemini, 1, 'Gemini only for the case analysis, not for the words');
  assert.equal(body.result.whisperLanguage, 'english (lemonfox)');
});

test('one-file recording (default): Lemonfox writes it word for word, told Hindi for Mixed; no Gemini in the transcript', async () => {
  process.env.GEMINI_API_KEY = 'fake-gemini';
  const calls = installFakes({ whisper: [{ language: 'hindi', text: 'मेरा सिर दर्द है', segments: segs(['मेरा सिर दर्द है']) }] });
  const { status, body } = await call('POST', '/api/ai-voice-analyze', audio);
  assert.equal(status, 200);
  assert.equal(calls.lemonfox.length, 1);
  assert.equal(calls.lemonfox[0].translate, null);
  assert.equal(calls.lemonfox[0].language, 'hi');
  assert.equal(body.transcript, 'मेरा सिर दर्द है', 'the browser puts it into English letters');
  assert.equal(body.result.speakerLabels, 'off');
  assert.equal(calls.gemini, 1, 'Gemini only for the case analysis, not for the words');
  assert.equal(body.result.whisperLanguage, 'hi (lemonfox)');
});

test('one-file recording, Gemini way without a Gemini key: Lemonfox translates it into English', async () => {
  process.env.VOICE_TRANSCRIBER = 'gemini';
  const calls = installFakes({ whisper: [{ language: 'english', text: 'My head is hurting.', segments: segs(['My head is hurting.']) }] });
  const { status, body } = await call('POST', '/api/ai-voice-analyze', audio);
  assert.equal(status, 200);
  assert.equal(calls.lemonfox[0].translate, 'true');
  assert.equal(body.transcript, 'My head is hurting.');
  assert.equal(body.result.whisperLanguage, 'english (lemonfox)');
});

test('no AI key on the server: the real reason is reported, words kept as heard', async () => {
  installFakes({ whisper: [{ language: 'hindi', text: ROMAN, segments: segs([ROMAN]) }] });
  const { status, body } = await call('POST', '/api/ai-voice-analyze', audio);
  assert.equal(status, 200);
  assert.equal(body.aiStatus, 'no-key');
  assert.equal(body.result.aiStatus, 'no-key');
  assert.equal(body.result.speakerLabels, 'off');
  assert.equal(body.transcript, ROMAN);
  assert.equal(body.result.hindiSecondPass, false);
});

test('AI key set but Gemini down: reported as failed, words still kept', async () => {
  process.env.GEMINI_API_KEY = 'fake-gemini';
  const calls = installFakes({ whisper: [{ language: 'hindi', text: ROMAN, segments: segs([ROMAN]) }], gemini: 'down' });
  const { status, body } = await call('POST', '/api/ai-voice-analyze', audio);
  assert.equal(status, 200);
  assert.ok(calls.gemini > 0);
  assert.equal(body.aiStatus, 'failed');
  assert.equal(body.transcript, ROMAN);
});

test('labels switched on (VOICE_LABEL_MODE=numbered) and Gemini working: labelled, status ok', async () => {
  process.env.VOICE_LABEL_MODE = 'numbered';
  process.env.GEMINI_API_KEY = 'fake-gemini';
  installFakes({ whisper: [{ language: 'hindi', text: ROMAN, segments: segs([ROMAN]) }] });
  const { status, body } = await call('POST', '/api/ai-voice-analyze', audio);
  assert.equal(status, 200);
  assert.equal(body.aiStatus, 'ok');
  assert.equal(body.result.speakerLabels, 'all');
  assert.equal(body.transcript, `Patient: ${ROMAN}`);
});

test('silence is refused as no speech, nothing is invented', async () => {
  installFakes({ whisper: [{ language: 'english', text: 'Thank you.', segments: [
    { text: ' Thank you.', no_speech_prob: 0.8, avg_logprob: -0.7 },
    { text: ' you', no_speech_prob: 0.9, avg_logprob: -0.4, compression_ratio: 0.5 },
  ] }] });
  const { status, body } = await call('POST', '/api/ai-voice-analyze', audio);
  assert.equal(status, 200);
  assert.equal(body.noSpeech, true);
});

test('the speech service keeps failing: a plain error, no provider text sent to the browser', async () => {
  globalThis.fetch = async (url, opts = {}) => {
    url = String(url);
    const sb = supabaseAnswer(url, opts);
    if (sb) return sb;
    return { ok: false, status: 400, text: async () => 'secret provider detail', json: async () => ({}) };
  };
  const { status, body, raw } = await call('POST', '/api/ai-voice-analyze', audio);
  assert.equal(status, 500);
  assert.equal(body.success, false);
  assert.ok(!/secret provider detail/.test(raw));
});

test('correction route: raw words back corrected line by line, doctors only, plain errors', async () => {
  process.env.GEMINI_API_KEY = 'fake-gemini';
  const calls = installFakes({ whisper: [] });
  const r = await call('POST', '/api/ai-voice/correct', { transcript: 'mere sir mein tendars ke paiches aa rahe\nneend nahi aati', language: 'en-IN' });
  assert.equal(r.status, 200);
  assert.equal(r.body.success, true);
  assert.equal(r.body.raw, 'mere sir mein tendars ke paiches aa rahe\nneend nahi aati', 'the raw words are returned unchanged');
  assert.equal(r.body.corrected, 'Mere sir mein tenderness ke patches aa rahe hain.\nNeend nahi aati.');
  assert.equal(r.body.changedLines, 2);
  assert.equal(r.body.unsureLines, 0);
  assert.equal(r.body.aiStatus, 'ok');
  assert.deepEqual(r.body.lines.map(l => l.changed), [true, true]);
  assert.equal(calls.gemini, 1);
  assert.equal(calls.lemonfox.length, 0, 'no audio involved');

  delete process.env.GEMINI_API_KEY;
  const noKey = await call('POST', '/api/ai-voice/correct', { transcript: 'sir dard hai' });
  assert.equal(noKey.status, 200);
  assert.equal(noKey.body.aiStatus, 'no-key');
  assert.equal(noKey.body.corrected, 'sir dard hai', 'without the AI the raw words are kept');

  const empty = await call('POST', '/api/ai-voice/correct', { transcript: '.' });
  assert.equal(empty.status, 400);
  const reception = await call('POST', '/api/ai-voice/correct', { transcript: 'sir dard hai' }, 'reception');
  assert.equal(reception.status, 403);
  const noLogin = await call('POST', '/api/ai-voice/correct', { transcript: 'sir dard hai' }, '');
  assert.equal(noLogin.status, 401);
});

test('one-file recording with transcribeOnly: the words come back for review, no analysis yet', async () => {
  process.env.GEMINI_API_KEY = 'fake-gemini';
  const calls = installFakes({ whisper: [{ language: 'hindi', text: 'मेरा सिर दर्द है', segments: segs(['मेरा सिर दर्द है']) }] });
  const { status, body } = await call('POST', '/api/ai-voice-analyze', { ...audio, transcribeOnly: true });
  assert.equal(status, 200);
  assert.deepEqual(Object.keys(body).sort(), ['success', 'transcript', 'whisperLanguage']);
  assert.equal(body.transcript, 'मेरा सिर दर्द है');
  assert.equal(calls.gemini, 0, 'the analysis waits for the doctor\'s approval');
  const silent = await call('POST', '/api/ai-voice-analyze', { ...audio, transcribeOnly: true });
  assert.equal(silent.status, 200);
});

test('voice status route: yes/no only, never a key, doctors only', async () => {
  installFakes({ whisper: [] });
  let r = await call('GET', '/api/ai-voice/status');
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.body).sort(), ['geminiKeySet', 'labelMode', 'lemonfoxKeySet', 'success', 'transcriber']);
  assert.equal(r.body.transcriber, 'lemonfox');
  assert.equal(r.body.labelMode, 'off');
  assert.equal(r.body.lemonfoxKeySet, true);
  assert.equal(r.body.geminiKeySet, false);
  process.env.GEMINI_API_KEY = 'super-secret-gemini-value';
  const savedLemonfox = process.env.LEMONFOX_API_KEY;
  process.env.LEMONFOX_API_KEY = 'super-secret-lemonfox-value';
  r = await call('GET', '/api/ai-voice/status');
  if (savedLemonfox === undefined) delete process.env.LEMONFOX_API_KEY; else process.env.LEMONFOX_API_KEY = savedLemonfox;
  assert.equal(r.body.geminiKeySet, true);
  assert.equal(r.body.lemonfoxKeySet, true);
  assert.ok(!/super-secret/.test(r.raw) && !/fake-lemonfox/.test(r.raw));
  const blocked = await call('GET', '/api/ai-voice/status', null, 'reception');
  assert.equal(blocked.status, 403, 'front desk accounts cannot use the voice routes');
});
