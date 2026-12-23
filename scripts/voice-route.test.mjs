// The real /api/ai-voice-analyze and /api/ai-voice/status routes, with fake Supabase, OpenAI and Gemini answers.
// Nothing leaves this machine. Run from the project root (it reads data/homeopathy_master.db):
//   npx -p node@22.23.4 node --test scripts/voice-route.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

process.env.SUPABASE_A_URL = 'https://fake-project.supabase.test';
process.env.SUPABASE_A_SECRET_KEY = 'fake-secret';
process.env.SUPABASE_A_PUBLISHABLE_KEY = 'fake-publishable';
process.env.OPENAI_API_KEY = 'fake-openai';
delete process.env.GROQ_API_KEY;
delete process.env.GEMINI_API_KEY;
delete process.env.ASSEMBLYAI_API_KEY;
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

// OpenAI answers in order; Gemini answers by what the prompt asks.
function installFakes({ speech, gemini = 'ok' }) {
  const calls = { openai: [], gemini: 0 };
  globalThis.fetch = async (url, opts = {}) => {
    url = String(url);
    const sb = supabaseAnswer(url, opts);
    if (sb) return sb;
    if (url === 'https://api.openai.com/v1/audio/transcriptions') {
      calls.openai.push({
        url, model: opts.body.get('model'), languages: opts.body.getAll('languages[]'),
        prompt: opts.body.get('prompt'), file: opts.body.get('file'),
      });
      const next = speech[Math.min(calls.openai.length - 1, speech.length - 1)];
      return json(next);
    }
    if (url.includes('generativelanguage.googleapis.com')) {
      if (url.includes('/models?')) return json({ models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 }] });
      calls.gemini++;
      if (gemini === 'down') return json({ error: 'busy' }, false, 503);
      const prompt = JSON.parse(opts.body).contents[0].parts[0].text;
      let text;
      if (/clinician-reviewed draft/.test(prompt)) text = 'The patient reports a headache and disturbed sleep.';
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

test.beforeEach(() => {
  resetGeminiModelCache(); resetRateLimits?.();
  process.env.OPENAI_API_KEY = 'fake-openai';
  delete process.env.GEMINI_API_KEY; delete process.env.VOICE_LABEL_MODE;
  delete process.env.ASSEMBLYAI_API_KEY;
  delete process.env.VOICE_TRANSCRIBER; delete process.env.LEMONFOX_API_KEY;
});

test('case analysis is disabled before audio is sent to any provider', async () => {
  process.env.GEMINI_API_KEY = 'fake-gemini';
  const calls = installFakes({ speech: [] });
  const { status, body } = await call('POST', '/api/ai-voice-analyze', audio);
  assert.equal(status, 410);
  assert.equal(body.disabled, true);
  assert.equal(calls.openai.length, 0);
  assert.equal(calls.gemini, 0);
});

test('an empty transcript is refused as no speech, nothing is invented', async () => {
  installFakes({ speech: [{ text: '   ', languages: [] }] });
  const { status, body } = await call('POST', '/api/ai-voice-analyze', { ...audio, transcribeOnly: true });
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
  const { status, body, raw } = await call('POST', '/api/ai-voice-analyze', { ...audio, transcribeOnly: true });
  assert.equal(status, 500);
  assert.equal(body.success, false);
  assert.ok(!/secret provider detail/.test(raw));
});

test('correction route is disabled before it can contact Gemini', async () => {
  process.env.GEMINI_API_KEY = 'fake-gemini';
  const calls = installFakes({ speech: [] });
  const r = await call('POST', '/api/ai-voice/correct', { transcript: 'mere sir mein tendars ke paiches aa rahe\nneend nahi aati', language: 'en-IN' });
  assert.equal(r.status, 410);
  assert.equal(r.body.disabled, true);
  assert.equal(calls.gemini, 0);
  assert.equal(calls.openai.length, 0);
});

test('a doctor can explicitly request a text-only refined draft after reviewing the transcript', async () => {
  process.env.GEMINI_API_KEY = 'fake-gemini';
  const calls = installFakes({ speech: [] });
  const r = await call('POST', '/api/ai-voice/refine', {
    transcript: 'mere sar mein dard hai aur neend nahi aati', language: 'en-IN',
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.success, true);
  assert.equal(r.body.draft, 'The patient reports a headache and disturbed sleep.');
  assert.equal(calls.openai.length, 0, 'refinement never sends audio to a provider');
  assert.equal(calls.gemini, 1, 'one text-only generation request (the model-list lookup is tracked separately)');
});

test('the refined draft prompt asks only for the problem and current experience', async () => {
  const { voiceDraftPrompt } = await import('../server/voiceDraftRefiner.js');
  const prompt = voiceDraftPrompt('mere sar mein dard hai', 'en-IN');
  assert.match(prompt, /The patient's main problem/);
  assert.match(prompt, /What the patient is experiencing now/);
  assert.match(prompt, /one short paragraph/i);
  assert.match(prompt, /Do not add a title/i);
  assert.match(prompt, /Do not quote the transcript/i);
  assert.match(prompt, /Do NOT add a symptom/);
});

test('front desk cannot request a refined draft', async () => {
  process.env.GEMINI_API_KEY = 'fake-gemini';
  const calls = installFakes({ speech: [] });
  const r = await call('POST', '/api/ai-voice/refine', { transcript: 'words', language: 'en-IN' }, 'reception');
  assert.equal(r.status, 403);
  assert.equal(calls.gemini, 0);
});

test('one-file recording with transcribeOnly: the words come back for review, no analysis yet', async () => {
  process.env.GEMINI_API_KEY = 'fake-gemini';
  const calls = installFakes({ speech: [{ text: 'मेरा सिर दर्द है', languages: [{ code: 'hi' }] }] });
  const { status, body } = await call('POST', '/api/ai-voice-analyze', { ...audio, transcribeOnly: true });
  assert.equal(status, 200);
  assert.deepEqual(Object.keys(body).sort(), ['language', 'success', 'transcript']);
  assert.equal(body.transcript, 'मेरा सिर दर्द है');
  assert.equal(body.language, 'hi');
  assert.equal(calls.openai.length, 1);
  assert.equal(calls.openai[0].model, 'gpt-transcribe');
  assert.deepEqual(calls.openai[0].languages, ['hi', 'en']);
  assert.equal(calls.gemini, 0, 'the analysis waits for the doctor\'s approval');
});

test('voice status route: yes/no only, never a key, doctors only', async () => {
  installFakes({ speech: [] });
  let r = await call('GET', '/api/ai-voice/status');
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.body).sort(), ['assemblyKeySet', 'geminiKeySet', 'labelMode', 'openaiKeySet', 'success', 'transcriber']);
  assert.equal(r.body.transcriber, 'openai');
  assert.equal(r.body.labelMode, 'off');
  assert.equal(r.body.openaiKeySet, true);
  assert.equal(r.body.geminiKeySet, false);
  assert.equal(r.body.assemblyKeySet, false);
  process.env.GEMINI_API_KEY = 'super-secret-gemini-value';
  process.env.OPENAI_API_KEY = 'super-secret-openai-value';
  process.env.ASSEMBLYAI_API_KEY = 'super-secret-assembly-value';
  r = await call('GET', '/api/ai-voice/status');
  assert.equal(r.body.geminiKeySet, true);
  assert.equal(r.body.openaiKeySet, true);
  assert.equal(r.body.assemblyKeySet, true);
  assert.ok(!/super-secret/.test(r.raw) && !/fake-openai/.test(r.raw));
  delete process.env.OPENAI_API_KEY;
  delete process.env.ASSEMBLYAI_API_KEY;
  r = await call('GET', '/api/ai-voice/status');
  assert.equal(r.body.openaiKeySet, false);
  assert.equal(r.body.assemblyKeySet, false);
  const blocked = await call('GET', '/api/ai-voice/status', null, 'reception');
  assert.equal(blocked.status, 403, 'front desk accounts cannot use the voice routes');
});
