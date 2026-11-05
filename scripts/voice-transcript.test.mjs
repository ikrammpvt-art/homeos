// Full Transcript building: no words lost, Hinglish kept, speaker labels, silence refused.
//   node --test scripts/voice-transcript.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isMeaningfulTranscript, segmentsToText, countWords, chunkTranscript,
  keptAllWords, cleanLabelledText, buildFullTranscript, buildSpeakerPrompt,
} from '../server/voiceTranscript.js';
import { capCell, SHEET_CELL_LIMIT } from '../server/sheetsMirror.js';

const geminiReply = text => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }) });

test('silence or a stray dot is not a transcript', () => {
  assert.equal(isMeaningfulTranscript('.'), false);
  assert.equal(isMeaningfulTranscript('  '), false);
  assert.equal(isMeaningfulTranscript('sar mein dard'), true);
  assert.equal(isMeaningfulTranscript('सर दर्द'), true);
});

test('whisper segments become lines and silent segments are dropped', () => {
  const text = segmentsToText([
    { text: ' Batayiye kya hua? ', no_speech_prob: 0.01, avg_logprob: -0.2 },
    { text: ' Thank you.', no_speech_prob: 0.9, avg_logprob: -1.5 },
    { text: 'Do din se bukhar hai.', no_speech_prob: 0.1, avg_logprob: -0.3 },
  ]);
  assert.equal(text, 'Batayiye kya hua?\nDo din se bukhar hai.');
  assert.equal(segmentsToText(undefined, ' plain '), 'plain');
});

test('word count ignores speaker labels', () => {
  assert.equal(countWords('Doctor: kya hua?\nPatient: sar dard hai'), 5);
});

test('long transcripts are split without losing any word', () => {
  const sentence = 'Mujhe raat ko neend nahi aati hai. ';
  const text = sentence.repeat(600);
  const chunks = chunkTranscript(text, 6000);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every(c => c.length <= 6000));
  assert.equal(countWords(chunks.join(' ')), countWords(text));
  const noStops = 'shabd '.repeat(3000);
  assert.equal(countWords(chunkTranscript(noStops, 6000).join(' ')), 3000);
});

test('an AI answer that drops words is refused', () => {
  const original = 'kya hua do din se sar mein dard hai aur bukhar bhi hai raat ko';
  assert.equal(keptAllWords(original, 'Doctor: kya hua?\nPatient: sar dard.'), false);
  assert.equal(keptAllWords(original, 'Doctor: kya hua?\nPatient: do din se sar mein dard hai aur bukhar bhi hai raat ko'), true);
});

test('labels run together on one line are split onto their own lines', () => {
  assert.equal(cleanLabelledText('```\nDoctor: kya hua? Patient: dard hai\n```'), 'Doctor: kya hua?\nPatient: dard hai');
});

test('prompt asks for every word, English letters and no translation', () => {
  const p = buildSpeakerPrompt('x', 1, 1);
  assert.match(p, /Keep EVERY word/);
  assert.match(p, /Do NOT translate/);
});

test('labelled transcript is returned when the AI keeps every word', async () => {
  const raw = 'Batayiye kya takleef hai? Do hafte se sar mein dard hai.';
  const out = await buildFullTranscript(raw, {
    apiKey: 'test', models: [{ name: 'm', outputTokenLimit: 8192 }],
    fetchImpl: async () => geminiReply('Doctor: Batayiye kya takleef hai?\nPatient: Do hafte se sar mein dard hai.'),
  });
  assert.equal(out.speakerLabels, 'all');
  assert.equal(out.text, 'Doctor: Batayiye kya takleef hai?\nPatient: Do hafte se sar mein dard hai.');
});

test('a shortened AI answer falls back to the exact words', async () => {
  const raw = 'Batayiye kya takleef hai? Do hafte se sar mein dard hai aur neend nahi aati.';
  const out = await buildFullTranscript(raw, {
    apiKey: 'test', models: [{ name: 'm', outputTokenLimit: 8192 }],
    fetchImpl: async () => geminiReply('Patient: headache.'),
  });
  assert.equal(out.speakerLabels, 'none');
  assert.equal(out.text, raw);
});

test('AI down or no key keeps the exact words', async () => {
  const raw = 'Do din se bukhar hai.';
  const down = await buildFullTranscript(raw, { apiKey: 'test', models: [{ name: 'm', outputTokenLimit: 8192 }], fetchImpl: async () => { throw new Error('offline'); } });
  assert.deepEqual(down, { text: raw, speakerLabels: 'none' });
  const noKey = await buildFullTranscript(raw, { apiKey: '', fetchImpl: async () => assert.fail('must not call out') });
  assert.deepEqual(noKey, { text: raw, speakerLabels: 'none' });
});

test('an already labelled transcript is not sent again', async () => {
  const raw = 'Doctor: kya hua?\nPatient: dard hai';
  const out = await buildFullTranscript(raw, { apiKey: 'test', fetchImpl: async () => assert.fail('must not call out') });
  assert.equal(out.speakerLabels, 'all');
});

test('sheet cells are capped at the Google limit with a note', () => {
  assert.equal(capCell('short'), 'short');
  const long = capCell('a'.repeat(SHEET_CELL_LIMIT + 10));
  assert.equal(long.length, SHEET_CELL_LIMIT);
  assert.match(long, /full text is in HomeoOS/);
});

// ---- Gemini model choice and calling (server/geminiModels.js) ----
import { pickFlashModels, geminiModels, generateWithGemini, resetGeminiModelCache } from '../server/geminiModels.js';
import { transcribeAudioWithGroq, GROQ_MAX_AUDIO_BYTES } from '../server/groqWhisperService.js';
import { hasNonLatinLetters } from '../server/voiceTranscript.js';

const gen = ['generateContent'];
const apiList = [
  { name: 'models/gemini-1.5-flash', supportedGenerationMethods: gen, outputTokenLimit: 8192 },
  { name: 'models/gemini-2.5-flash', supportedGenerationMethods: gen, outputTokenLimit: 65536 },
  { name: 'models/gemini-3.0-flash-preview', supportedGenerationMethods: gen, outputTokenLimit: 65536 },
  { name: 'models/gemini-3.0-flash', supportedGenerationMethods: gen, outputTokenLimit: 65536 },
  { name: 'models/gemini-2.5-flash-lite', supportedGenerationMethods: gen, outputTokenLimit: 65536 },
  { name: 'models/gemini-2.5-flash-image', supportedGenerationMethods: gen, outputTokenLimit: 8192 },
  { name: 'models/gemini-2.5-flash-preview-tts', supportedGenerationMethods: gen, outputTokenLimit: 8192 },
  { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
  { name: 'models/gemini-2.5-pro', supportedGenerationMethods: gen, outputTokenLimit: 65536 },
];

test('model choice: stable Flash newest first, preview only after stable, Lite last, no image/tts/pro', () => {
  const names = pickFlashModels(apiList).map(m => m.name);
  assert.deepEqual(names, ['gemini-3.0-flash', 'gemini-2.5-flash', 'gemini-1.5-flash', 'gemini-2.5-flash-lite']);
  const onlyPreview = pickFlashModels(apiList.filter(m => /preview|lite/.test(m.name))).map(m => m.name);
  assert.deepEqual(onlyPreview, ['gemini-3.0-flash-preview', 'gemini-2.5-flash-lite']);
});

test('model choice: a configured model that exists goes first', () => {
  assert.equal(pickFlashModels(apiList, 'gemini-2.5-flash')[0].name, 'gemini-2.5-flash');
});

test('model list is read with the key in a header, not the URL, and cached', async () => {
  resetGeminiModelCache();
  const seen = [];
  const fetchImpl = async (url, opts) => { seen.push({ url, opts }); return { ok: true, json: async () => ({ models: apiList }) }; };
  const first = await geminiModels({ apiKey: 'secret-key', fetchImpl, configured: '' });
  const second = await geminiModels({ apiKey: 'secret-key', fetchImpl, configured: '' });
  assert.equal(first, second);
  assert.equal(seen.length, 1);
  assert.ok(!seen[0].url.includes('secret-key'));
  assert.equal(seen[0].opts.headers['x-goog-api-key'], 'secret-key');
});

test('model list unreachable: built-in list is used', async () => {
  resetGeminiModelCache();
  const models = await geminiModels({ apiKey: 'k2', fetchImpl: async () => { throw new Error('offline'); }, configured: '' });
  assert.deepEqual(models.map(m => m.name), ['gemini-flash-latest', 'gemini-2.5-flash']);
});

test('a cut-off answer (MAX_TOKENS) moves on to the next model', async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url, body: JSON.parse(opts.body), key: opts.headers['x-goog-api-key'] });
    if (url.includes('/a:')) return { ok: true, json: async () => ({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{"half' }] } }] }) };
    return { ok: true, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"ok":true}' }] } }] }) };
  };
  const out = await generateWithGemini({
    apiKey: 'k', prompt: 'p', json: true, fetchImpl,
    models: [{ name: 'a', outputTokenLimit: 8192 }, { name: 'b', outputTokenLimit: 65536 }],
  });
  assert.equal(out.model, 'b');
  assert.equal(calls[0].body.generationConfig.maxOutputTokens, 8192);
  assert.equal(calls[1].body.generationConfig.maxOutputTokens, 32768);
  assert.equal(calls[1].body.generationConfig.responseMimeType, 'application/json');
  assert.ok(calls.every(c => !c.url.includes('key=') && c.key === 'k'));
});

test('an answer the check refuses, an HTTP error or a hang moves on; all failing gives null', async () => {
  const fetchImpl = async (url, opts) => {
    if (url.includes('/x:')) return { ok: false, status: 404 };
    if (url.includes('/y:')) return new Promise((_, reject) => opts.signal.addEventListener('abort', () => reject(new Error('aborted'))));
    return { ok: true, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'not json' }] } }] }) };
  };
  const out = await generateWithGemini({
    apiKey: 'k', prompt: 'p', fetchImpl, timeoutMs: 50,
    accept: t => { try { JSON.parse(t); return true; } catch { return false; } },
    models: [{ name: 'x' }, { name: 'y' }, { name: 'z' }],
  });
  assert.equal(out, null);
});

test('no model is tried once the time budget is used up', async () => {
  const out = await generateWithGemini({
    apiKey: 'k', prompt: 'p', deadlineAt: Date.now() - 1,
    fetchImpl: async () => assert.fail('must not call'), models: [{ name: 'a' }],
  });
  assert.equal(out, null);
});

test('audio over 25 MB is refused before anything is sent', async () => {
  await assert.rejects(
    () => transcribeAudioWithGroq(Buffer.alloc(GROQ_MAX_AUDIO_BYTES + 1), 'audio/webm', 'en-IN'),
    err => err.code === 'AUDIO_TOO_LARGE',
  );
});

test('non-Latin letters left in a transcript are noticed (Urdu, Devanagari)', () => {
  assert.equal(hasNonLatinLetters('Doctor: kya hua?'), false);
  assert.equal(hasNonLatinLetters('Patient: سر میں درد'), true);
  assert.equal(hasNonLatinLetters('Patient: सर दर्द'), true);
});

test('the speaker prompt asks for Urdu script to be written in English letters too', () => {
  assert.match(buildSpeakerPrompt('x', 1, 1), /Urdu/);
});

test('whole chain with fake Groq + Gemini: Hinglish lines, labels, synthesis, no invented fields', async () => {
  const { analyzeVoiceWithGemini } = await import('../server/aiVoiceSynthesizer.js');
  resetGeminiModelCache();
  const realFetch = globalThis.fetch;
  const savedGroq = process.env.GROQ_API_KEY;
  process.env.GROQ_API_KEY = 'test-groq';
  let groqForm = null;
  globalThis.fetch = async (url, opts = {}) => {
    url = String(url);
    if (url.includes('api.groq.com')) {
      groqForm = opts.body;
      return { ok: true, json: async () => ({ text: 'x', segments: [
        { text: ' नमस्ते, बताइए क्या तकलीफ है? ', no_speech_prob: 0.01, avg_logprob: -0.2 },
        { text: ' दो हफ्ते से सर में दर्द है। ', no_speech_prob: 0.02, avg_logprob: -0.3 },
      ] }) };
    }
    if (url.endsWith('/models?pageSize=1000')) {
      return { ok: true, json: async () => ({ models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 }] }) };
    }
    const prompt = JSON.parse(opts.body).contents[0].parts[0].text;
    const text = prompt.includes('Rewrite it as a dialogue')
      ? 'Doctor: Namaste, bataiye kya takleef hai?\nPatient: Do hafte se sar mein dard hai.'
      : JSON.stringify({ caseSynthesis: 'Presenting complaints\n- Headache for two weeks', physicalGenerals: { thirst: '' }, caseHistory: {} });
    return { ok: true, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }] }) };
  };
  try {
    const raw = await transcribeAudioWithGroq(Buffer.from('fake-audio'), 'audio/webm', 'en-IN');
    assert.equal(raw.split('\n').length, 2);
    assert.equal(groqForm.get('language'), null, 'Hinglish must not force English (that translates)');
    assert.match(groqForm.get('prompt'), /takleef/);
    assert.equal(groqForm.get('response_format'), 'verbose_json');
    const [full, result] = await Promise.all([
      buildFullTranscript(raw, { apiKey: 'g' }),
      analyzeVoiceWithGemini(null, raw, 'g'),
    ]);
    assert.equal(full.speakerLabels, 'all');
    assert.equal(hasNonLatinLetters(full.text), false);
    assert.equal(result.caseSynthesis, 'Presenting complaints\n- Headache for two weeks');
    assert.match(result.aiModelUsed, /gemini-2\.5-flash/);
    assert.equal(result.physicalGenerals.urine, '', 'nothing said about urine, so nothing is filled in');
    assert.equal(result.caseHistory.feesSpecialInstructionSos, '');
  } finally {
    globalThis.fetch = realFetch;
    if (savedGroq === undefined) delete process.env.GROQ_API_KEY; else process.env.GROQ_API_KEY = savedGroq;
  }
});
