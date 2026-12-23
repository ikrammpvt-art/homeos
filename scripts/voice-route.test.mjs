// Legacy GPT voice/draft routes are disabled, and /api/ai-voice/status reports only the new
// assembly/analysis key flags. Fake Supabase answers; no OpenAI or Gemini calls are allowed.
// Run from the project root:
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
const { resetRateLimits } = await import('../server/authGate.js');

const realFetch = globalThis.fetch;
const realLog = console.log;
const realWarn = console.warn;
console.log = () => {};
console.warn = () => {};
test.after(() => { globalThis.fetch = realFetch; console.log = realLog; console.warn = realWarn; });

const json = (body, ok = true, status = 200) => ({
  ok, status, json: async () => body, text: async () => JSON.stringify(body),
});

const ROLES = { doctor: 'doctor', reception: 'receptionist' };
const DISABLED = {
  success: false,
  disabled: true,
  error: 'GPT transcription is disabled. The voice screen now uses AssemblyAI.',
};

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
  const calls = { openai: [], gemini: [], other: [] };
  globalThis.fetch = async (url, opts = {}) => {
    const textUrl = String(url);
    const sb = supabaseAnswer(textUrl, opts);
    if (sb) return sb;
    if (textUrl.includes('generativelanguage.googleapis.com')) {
      calls.gemini.push(textUrl);
    } else if (textUrl.includes('api.openai.com')) {
      calls.openai.push(textUrl);
    } else {
      calls.other.push(textUrl);
    }
    return json({ error: 'provider must not be called' }, false, 500);
  };
  return calls;
}

function fakeReq(method, url, body, token = 'doctor') {
  const req = Readable.from(body === undefined ? [] : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))]);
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
      end(b) {
        this.writableEnded = true;
        const raw = String(b ?? '');
        let parsed = null;
        try { parsed = JSON.parse(b || 'null'); } catch { /* not json */ }
        resolve({ status: this.statusCode, body: parsed, raw });
      },
    };
    handleRepertoryApi(fakeReq(method, url, body, token), res, () => reject(new Error('route not handled'))).catch(reject);
  });
}

const audio = { audioBase64: `data:audio/webm;base64,${Buffer.from('fake-audio').toString('base64')}`, mimeType: 'audio/webm', language: 'en-IN' };

test.beforeEach(() => {
  resetGeminiModelCache();
  resetRateLimits();
  process.env.OPENAI_API_KEY = 'fake-openai';
  delete process.env.GEMINI_API_KEY;
  delete process.env.VOICE_LABEL_MODE;
  delete process.env.ASSEMBLYAI_API_KEY;
  delete process.env.VOICE_TRANSCRIBER;
  delete process.env.LEMONFOX_API_KEY;
});

test('legacy analyze route is disabled for every request, including transcribeOnly, before any provider', async () => {
  process.env.GEMINI_API_KEY = 'fake-gemini';
  const calls = installNoProviders();
  for (const body of [audio, { ...audio, transcribeOnly: true }, { transcript: 'mere sar mein dard hai' }, '{bad json']) {
    const r = await call('POST', '/api/ai-voice-analyze', body);
    assert.equal(r.status, 410, JSON.stringify(body).slice(0, 60));
    assert.deepEqual(r.body, DISABLED);
  }
  assert.equal(calls.openai.length, 0);
  assert.equal(calls.gemini.length, 0);
  assert.equal(calls.other.length, 0);
});

test('legacy correction route is disabled before it can contact Gemini or OpenAI', async () => {
  process.env.GEMINI_API_KEY = 'fake-gemini';
  const calls = installNoProviders();
  const r = await call('POST', '/api/ai-voice/correct', {
    transcript: 'mere sir mein tendars ke paiches aa rahe\nneend nahi aati', language: 'en-IN',
  });
  assert.equal(r.status, 410);
  assert.deepEqual(r.body, DISABLED);
  assert.equal(calls.gemini.length, 0);
  assert.equal(calls.openai.length, 0);
});

test('legacy refine route is disabled for doctors and still role-gated for reception', async () => {
  process.env.GEMINI_API_KEY = 'fake-gemini';
  const calls = installNoProviders();
  const r = await call('POST', '/api/ai-voice/refine', {
    transcript: 'mere sar mein dard hai aur neend nahi aati', language: 'en-IN',
  });
  assert.equal(r.status, 410);
  assert.deepEqual(r.body, DISABLED);
  assert.equal(calls.openai.length, 0);
  assert.equal(calls.gemini.length, 0);

  const blocked = await call('POST', '/api/ai-voice/refine', { transcript: 'words', language: 'en-IN' }, 'reception');
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.error, 'FORBIDDEN_ROLE');
  assert.equal(calls.openai.length, 0);
  assert.equal(calls.gemini.length, 0);
});

test('voice status route: exact new key list, assemblyai transcriber, yes/no only, never a key, doctors only', async () => {
  const calls = installNoProviders();
  let r = await call('GET', '/api/ai-voice/status');
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.body).sort(), ['assemblyKeySet', 'geminiKeySet', 'success', 'transcriber']);
  assert.deepEqual(r.body, {
    success: true,
    assemblyKeySet: false,
    geminiKeySet: false,
    transcriber: 'assemblyai',
  });
  assert.equal('openaiKeySet' in r.body, false);
  assert.equal('labelMode' in r.body, false);

  process.env.GEMINI_API_KEY = 'super-secret-gemini-value';
  process.env.OPENAI_API_KEY = 'super-secret-openai-value';
  process.env.ASSEMBLYAI_API_KEY = 'super-secret-assembly-value';
  r = await call('GET', '/api/ai-voice/status?check=1');
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.body).sort(), ['assemblyKeySet', 'geminiKeySet', 'success', 'transcriber']);
  assert.equal(r.body.geminiKeySet, true);
  assert.equal(r.body.assemblyKeySet, true);
  assert.equal(r.body.transcriber, 'assemblyai');
  assert.ok(!/super-secret/.test(r.raw) && !/fake-openai/.test(r.raw));
  assert.equal(calls.gemini.length, 0, 'status never calls Gemini, even with ?check=1');
  assert.equal(calls.openai.length, 0);

  delete process.env.OPENAI_API_KEY;
  delete process.env.ASSEMBLYAI_API_KEY;
  r = await call('GET', '/api/ai-voice/status');
  assert.equal(r.body.assemblyKeySet, false);
  assert.equal(r.body.geminiKeySet, true);
  assert.equal('openaiKeySet' in r.body, false);

  const blocked = await call('GET', '/api/ai-voice/status', undefined, 'reception');
  assert.equal(blocked.status, 403, 'front desk accounts cannot use the voice routes');
});
