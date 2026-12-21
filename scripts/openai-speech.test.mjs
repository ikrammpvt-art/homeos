// Unit checks for the OpenAI gpt-transcribe adapter (no network, fake fetch only).
//   npx -p node@22.23.4 node --test scripts/openai-speech.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  openaiLanguagesFor, speechServicesSet, transcribeWithOpenAI, splitTranscriptLines,
  MAX_AUDIO_BYTES, OPENAI_TRANSCRIPTIONS_URL,
} from '../server/openaiSpeech.js';

const realKey = process.env.OPENAI_API_KEY;
test.after(() => {
  if (realKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = realKey;
});
function withKey(value, fn) {
  if (value === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = value;
  return fn().finally(() => {
    if (realKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = realKey;
  });
}

const json = (body, { ok = true, status = 200, headers = {} } = {}) => ({
  ok, status, json: async () => body, text: async () => JSON.stringify(body),
  headers: { get: key => headers[String(key).toLowerCase()] ?? null },
});
const noWait = { waits: [0, 0], sleepImpl: async () => {} };

test('language mapping: en-IN is Hindi + English mixed, English-only is en, auto omits hints', () => {
  assert.deepEqual(openaiLanguagesFor('en-IN'), ['hi', 'en']);
  assert.deepEqual(openaiLanguagesFor('hi-IN'), ['hi', 'en']);
  assert.deepEqual(openaiLanguagesFor('mr-IN'), ['mr', 'en']);
  assert.deepEqual(openaiLanguagesFor('ta-IN'), ['ta', 'en']);
  assert.deepEqual(openaiLanguagesFor('ur-IN'), ['ur', 'en']);
  assert.deepEqual(openaiLanguagesFor('en'), ['en']);
  assert.deepEqual(openaiLanguagesFor('auto'), []);
  assert.deepEqual(openaiLanguagesFor(''), []);
  assert.deepEqual(openaiLanguagesFor('unknown'), []);
});

test('status helper reports only whether OPENAI_API_KEY is set, never its value', () => withKey('secret-value', async () => {
  assert.deepEqual(speechServicesSet(), { openai: true });
  await withKey(undefined, async () => assert.deepEqual(speechServicesSet(), { openai: false }));
  await withKey('   ', async () => assert.deepEqual(speechServicesSet(), { openai: false }));
}));

test('request is multipart gpt-transcribe with file, languages[] and clinic prompt', () => withKey('test-openai-key', async () => {
  const asked = [];
  const fetchImpl = async (url, opts) => {
    asked.push({ url, opts });
    return json({ text: 'मेरा सिर दर्द है। Pulsatilla 200 do baar.', languages: [{ code: 'hi' }] });
  };
  const out = await transcribeWithOpenAI(Buffer.from('fake-wav'), 'audio/wav', {
    language: 'en-IN', fetchImpl, ...noWait,
  });
  assert.equal(asked.length, 1);
  assert.equal(asked[0].url, OPENAI_TRANSCRIPTIONS_URL);
  assert.equal(asked[0].opts.method, 'POST');
  assert.equal(asked[0].opts.headers.Authorization, 'Bearer test-openai-key');
  assert.equal(asked[0].opts.body.get('model'), 'gpt-transcribe');
  assert.equal(asked[0].opts.body.get('language'), null, 'new model uses languages[], not language');
  assert.equal(asked[0].opts.body.get('translate'), null);
  assert.deepEqual(asked[0].opts.body.getAll('languages[]'), ['hi', 'en']);
  assert.match(asked[0].opts.body.get('prompt'), /homeopathy clinic/i);
  const file = asked[0].opts.body.get('file');
  assert.equal(file.type, 'audio/wav');
  assert.equal(file.name.endsWith('.wav'), true);
  assert.equal(file.size, 8);
  assert.equal(out.text, 'मेरा सिर दर्द है।\nPulsatilla 200 do baar.');
  assert.equal(out.language, 'hi');
  assert.equal(out.service, 'openai');
  assert.equal(out.dropped, 0);
  assert.deepEqual(out.lines, [
    { text: 'मेरा सिर दर्द है।', unsure: false },
    { text: 'Pulsatilla 200 do baar.', unsure: false },
  ]);
}));

test('auto omits languages; detected language falls back to the requested hint', async () => withKey('k', async () => {
  const asked = [];
  const fetchImpl = async (url, opts) => {
    asked.push(opts);
    return json({ text: 'Do din se bukhar hai.', languages: [] });
  };
  const out = await transcribeWithOpenAI(Buffer.from('a'), 'audio/webm', { language: 'auto', fetchImpl, ...noWait });
  assert.deepEqual(asked[0].body.getAll('languages[]'), []);
  assert.equal(asked[0].body.get('file').name, 'consultation.webm');
  assert.equal(out.language, 'auto');
  assert.equal(out.text, 'Do din se bukhar hai.');
  const m = await transcribeWithOpenAI(Buffer.from('a'), 'audio/wav', { language: 'mr-IN', fetchImpl, ...noWait });
  assert.equal(m.language, 'mr');
}));

test('empty or missing response text gives no lines', async () => withKey('k', async () => {
  const out = await transcribeWithOpenAI(Buffer.from('a'), 'audio/wav', {
    fetchImpl: async () => json({ text: '   ' }), ...noWait,
  });
  assert.deepEqual(out.lines, []);
  assert.equal(out.text, '');
}));

test('transient 429 / 503 / network errors retry; 400 is refused at once', async () => withKey('k', async () => {
  const statuses = [429, 503];
  let calls = 0;
  const fetchImpl = async (url, opts) => {
    calls++;
    if (calls <= statuses.length) return { ok: false, status: statuses[calls - 1], text: async () => 'provider secret', headers: { get: () => null } };
    return json({ text: 'ok', languages: [{ code: 'en' }] });
  };
  const out = await transcribeWithOpenAI(Buffer.from('a'), 'audio/wav', { fetchImpl, ...noWait });
  assert.equal(calls, 3);
  assert.equal(out.text, 'ok');

  let netCalls = 0;
  const net = await transcribeWithOpenAI(Buffer.from('a'), 'audio/wav', {
    fetchImpl: async () => { netCalls++; if (netCalls === 1) throw new Error('socket hang up'); return json({ text: 'ok' }); },
    ...noWait,
  });
  assert.equal(netCalls, 2);
  assert.equal(net.text, 'ok');

  let badCalls = 0;
  await assert.rejects(
    () => transcribeWithOpenAI(Buffer.from('a'), 'audio/wav', {
      fetchImpl: async () => { badCalls++; return { ok: false, status: 400, text: async () => 'secret provider detail' }; },
      ...noWait,
    }),
    err => err.status === 400 && !/secret provider detail/.test(err.message),
  );
  assert.equal(badCalls, 1);
}));

test('busy can go straight back to the browser and carries retry-after', async () => withKey('k', async () => {
  let calls = 0;
  await assert.rejects(
    () => transcribeWithOpenAI(Buffer.from('a'), 'audio/wav', {
      fetchImpl: async () => { calls++; return { ok: false, status: 429, headers: { get: name => name.toLowerCase() === 'retry-after' ? '17' : null }, text: async () => '' }; },
      retryBusy: false, ...noWait,
    }),
    err => err.status === 429 && err.retryAfter === 17,
  );
  assert.equal(calls, 1);
}));

test('401/403 are marked keyRefused so routes can report not set up', async () => withKey('k', async () => {
  await assert.rejects(
    () => transcribeWithOpenAI(Buffer.from('a'), 'audio/wav', {
      fetchImpl: async () => ({ ok: false, status: 401, text: async () => 'bad key' }), ...noWait,
    }),
    err => err.status === 401 && err.keyRefused === true,
  );
}));

test('missing key fails before any request; over 25 MB is refused before any request', async () => {
  await withKey(undefined, async () => {
    let calls = 0;
    await assert.rejects(
      () => transcribeWithOpenAI(Buffer.from('a'), 'audio/wav', { fetchImpl: async () => { calls++; return json({}); } }),
      /Missing required environment variable: OPENAI_API_KEY/,
    );
    assert.equal(calls, 0);
  });
  await withKey('k', async () => {
    let calls = 0;
    await assert.rejects(
      () => transcribeWithOpenAI(Buffer.alloc(MAX_AUDIO_BYTES + 1), 'audio/wav', { fetchImpl: async () => { calls++; return json({}); } }),
      err => err.code === 'AUDIO_TOO_LARGE',
    );
    assert.equal(calls, 0);
  });
});

test('text splitting keeps decimals together and splits sentences/lines', () => {
  assert.deepEqual(splitTranscriptLines('Dr. Sharma asked: 2.5 din se bukhar hai. Neend nahi aati!\nदूसरी बात।'), [
    { text: 'Dr. Sharma asked: 2.5 din se bukhar hai.', unsure: false },
    { text: 'Neend nahi aati!', unsure: false },
    { text: 'दूसरी बात।', unsure: false },
  ]);
});
