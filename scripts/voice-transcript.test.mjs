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
import { translateAudioToEnglish, transcribeWithLemonfox, clearForeignScript, lemonfoxLanguageFor, joinSentences, mayBeEnglishInDevanagari, sliceWav, lemonfoxAddress, MAX_AUDIO_BYTES } from '../server/lemonfoxSpeech.js';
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
    () => translateAudioToEnglish(Buffer.alloc(MAX_AUDIO_BYTES + 1), 'audio/webm'),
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

test('whole chain with fake Lemonfox + Gemini: English lines, labels, synthesis, no invented fields', async () => {
  const { analyzeVoiceWithGemini } = await import('../server/aiVoiceSynthesizer.js');
  resetGeminiModelCache();
  const realFetch = globalThis.fetch;
  const saved = process.env.LEMONFOX_API_KEY;
  process.env.LEMONFOX_API_KEY = 'test-lemonfox';
  let form = null;
  globalThis.fetch = async (url, opts = {}) => {
    url = String(url);
    if (url.includes('api.lemonfox.ai')) {
      form = opts.body;
      return { ok: true, json: async () => ({ text: 'x', segments: [
        { text: ' Hello, tell me what is the problem? ', no_speech_prob: 0.01, avg_logprob: 0 },
        { text: ' I have had a headache for two weeks. ', no_speech_prob: 0.02, avg_logprob: 0 },
      ] }) };
    }
    if (url.endsWith('/models?pageSize=1000')) {
      return { ok: true, json: async () => ({ models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 }] }) };
    }
    const prompt = JSON.parse(opts.body).contents[0].parts[0].text;
    const text = prompt.includes('Rewrite it as a dialogue')
      ? 'Doctor: Hello, tell me what is the problem?\nPatient: I have had a headache for two weeks.'
      : JSON.stringify({ highlightedProblem: 'Headache for two weeks, worse in the evening.', caseSynthesis: 'Presenting complaints\n- Headache for two weeks', physicalGenerals: { thirst: '' }, caseHistory: {} });
    return { ok: true, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }] }) };
  };
  try {
    const raw = (await translateAudioToEnglish(Buffer.from('fake-audio'), 'audio/webm')).text;
    assert.equal(raw.split('\n').length, 2);
    assert.equal(form.get('translate'), 'true', 'Lemonfox is asked for English');
    assert.equal(form.get('language'), null);
    assert.equal(form.get('prompt'), null, 'Lemonfox drops the end of a piece when given a prompt');
    assert.equal(form.get('response_format'), 'verbose_json');
    const [full, result] = await Promise.all([
      buildFullTranscript(raw, { apiKey: 'g' }),
      analyzeVoiceWithGemini(null, raw, 'g'),
    ]);
    assert.equal(full.speakerLabels, 'all');
    assert.equal(hasNonLatinLetters(full.text), false);
    assert.equal(result.caseSynthesis, 'Presenting complaints\n- Headache for two weeks');
    assert.equal(result.highlightedProblem, 'Headache for two weeks, worse in the evening.');
    assert.match(result.aiModelUsed, /gemini-2\.5-flash/);
    assert.equal(result.physicalGenerals.urine, '', 'nothing said about urine, so nothing is filled in');
    assert.equal(result.caseHistory.feesSpecialInstructionSos, '');
  } finally {
    globalThis.fetch = realFetch;
    if (saved === undefined) delete process.env.LEMONFOX_API_KEY; else process.env.LEMONFOX_API_KEY = saved;
  }
});

// ---- "numbered" speaker labels: Whisper's own words, Gemini only says who spoke ----
import {
  voiceLabelMode, lineWordsMatch, parseSpeakerLabels, applySpeakerLabels,
  buildNumberedTranscript, buildNumberedSpeakerPrompt, buildTranscript,
} from '../server/voiceTranscript.js';

const oneModel = [{ name: 'm', outputTokenLimit: 8192 }];
// Answers the romanise prompt with `roman`, the speaker prompt with `speakers`.
const fakeGemini = ({ speakers, roman = '{}' }) => async (url, opts) => {
  const prompt = JSON.parse(opts.body).contents[0].parts[0].text;
  return geminiReply(/English letters \(Roman script\), word for word/.test(prompt) ? roman : speakers);
};

test('label mode is off unless set to numbered or rewrite; stale transcriber settings cannot enable Gemini', async () => {
  const { voiceTranscriber } = await import('../server/voiceTranscript.js');
  assert.equal(voiceLabelMode({}), 'off');
  assert.equal(voiceLabelMode({ VOICE_LABEL_MODE: 'Rewrite' }), 'rewrite');
  assert.equal(voiceLabelMode({ VOICE_LABEL_MODE: 'numbered' }), 'numbered');
  assert.equal(voiceLabelMode({ VOICE_LABEL_MODE: 'other' }), 'off');
  assert.equal(voiceTranscriber({}), 'lemonfox', 'the words as spoken, never translated');
  assert.equal(voiceTranscriber({ VOICE_TRANSCRIBER: 'Gemini' }), 'lemonfox');
  assert.equal(voiceTranscriber({ VOICE_TRANSCRIBER: 'Lemonfox' }), 'lemonfox');
  assert.equal(voiceTranscriber({ VOICE_TRANSCRIBER: 'English' }), 'lemonfox');
  assert.equal(voiceTranscriber({ VOICE_TRANSCRIBER: 'groq' }), 'lemonfox');
});

test('speaker answer: plain, split, word labels and junk lines', () => {
  const labels = parseSpeakerLabels('```\n1:D\n2: P\n3:D>P:do hafte se\n[4] Patient\nnonsense\n9:D\n2:D\n```', 4);
  assert.deepEqual(labels.get(1), { first: 'D', switches: [] });
  assert.deepEqual(labels.get(2), { first: 'P', switches: [] });
  assert.deepEqual(labels.get(3), { first: 'D', switches: [{ speaker: 'P', phrase: 'do hafte se' }] });
  assert.deepEqual(labels.get(4), { first: 'P', switches: [] });
  assert.equal(labels.size, 4);
});

test('numbered prompt asks for labels only and shows every line', () => {
  const p = buildNumberedSpeakerPrompt(['kya hua?', 'sar dard']);
  assert.match(p, /Do not rewrite, translate or repeat/);
  assert.match(p, /1: kya hua\?\n2: sar dard/);
});

test('every word stays exactly as Whisper wrote it, with labels and a split inside a line', async () => {
  const raw = 'Batayiye, kya takleef hai?\nDo hafte se sar mein dard hai.\nNeend kaisi hai? Raat ko neend nahi aati.\nTheek hai.';
  const out = await buildNumberedTranscript(raw, {
    apiKey: 'test', models: oneModel,
    fetchImpl: fakeGemini({ speakers: '1:D\n2:P\n3:D>P:Raat ko\n4:D' }),
  });
  assert.equal(out.speakerLabels, 'all');
  assert.equal(out.text, 'Doctor: Batayiye, kya takleef hai?\nPatient: Do hafte se sar mein dard hai.\nDoctor: Neend kaisi hai?\nPatient: Raat ko neend nahi aati.\nDoctor: Theek hai.');
  const words = t => t.replace(/^(Doctor|Patient|Attendant): /gm, '').split(/\s+/).filter(Boolean);
  assert.deepEqual(words(out.text), words(raw));
});

test('a split phrase that is not in the line is ignored, not guessed', () => {
  const text = applySpeakerLabels(['kya hua dard hai'], new Map([[1, { first: 'D', switches: [{ speaker: 'P', phrase: 'bukhar' }] }]]));
  assert.equal(text, 'Doctor: kya hua dard hai');
});

test('a line Gemini did not label stays unlabelled', async () => {
  const raw = 'kya hua?\nsar dard hai\nkab se?';
  const out = await buildNumberedTranscript(raw, { apiKey: 'test', models: oneModel, fetchImpl: fakeGemini({ speakers: '1:D\n3:D' }) });
  assert.equal(out.speakerLabels, 'some');
  assert.equal(out.unlabelledLines, 1);
  assert.equal(out.text, 'Doctor: kya hua?\nsar dard hai\nDoctor: kab se?');
});

test('an answer labelling under half the lines, or AI down, keeps the plain words', async () => {
  const raw = 'kya hua?\nsar dard hai\nkab se?\ndo din se';
  const few = await buildNumberedTranscript(raw, { apiKey: 'test', models: oneModel, fetchImpl: fakeGemini({ speakers: '1:D' }) });
  assert.equal(few.speakerLabels, 'none');
  assert.equal(few.text, raw);
  const down = await buildNumberedTranscript(raw, { apiKey: 'test', models: oneModel, fetchImpl: async () => { throw new Error('offline'); } });
  assert.equal(down.speakerLabels, 'none');
  assert.equal(down.text, raw);
  const noKey = await buildNumberedTranscript(raw, { apiKey: '', fetchImpl: async () => assert.fail('must not call out') });
  assert.equal(noKey.text, raw);
});

test('romanised line must keep its word count and lose its script', () => {
  assert.equal(lineWordsMatch('सर में दर्द है', 'sar mein dard hai'), true);
  assert.equal(lineWordsMatch('सर में दर्द है', 'headache'), false);
  assert.equal(lineWordsMatch('सर में दर्द है', 'sar में dard hai'), false);
});

test('Devanagari and Urdu lines are put in English letters; a bad one stays as it was', async () => {
  const raw = 'Batayiye kya hua?\nसर में दर्द है\nسر میں درد ہے';
  const out = await buildNumberedTranscript(raw, {
    apiKey: 'test', models: oneModel,
    fetchImpl: fakeGemini({ roman: '{"2": "sar mein dard hai", "3": "pain"}', speakers: '1:D\n2:P\n3:P' }),
  });
  assert.equal(out.romanised, 1);
  assert.equal(out.text, 'Doctor: Batayiye kya hua?\nPatient: sar mein dard hai سر میں درد ہے');
});

test('buildTranscript uses the old rewrite way only when asked', async () => {
  const raw = 'kya hua?\nsar dard hai';
  const rewrite = await buildTranscript(raw, {
    env: { VOICE_LABEL_MODE: 'rewrite' }, apiKey: 'test', models: oneModel,
    fetchImpl: async () => geminiReply('Doctor: kya hua?\nPatient: sar dard hai'),
  });
  assert.equal(rewrite.text, 'Doctor: kya hua?\nPatient: sar dard hai');
  const numbered = await buildTranscript(raw, { env: { VOICE_LABEL_MODE: 'numbered' }, apiKey: 'test', models: oneModel, fetchImpl: fakeGemini({ speakers: '1:D\n2:P' }) });
  assert.equal(numbered.text, 'Doctor: kya hua?\nPatient: sar dard hai');
  const off = await buildTranscript(` ${raw} `, { env: {}, apiKey: 'test', fetchImpl: async () => assert.fail('no Gemini when labels are off') });
  assert.deepEqual(off, { text: raw, speakerLabels: 'off' });
});

test('thinking limit is sent, and dropped once if the model refuses it', async () => {
  const bodies = [];
  const fetchImpl = async (url, opts) => {
    const body = JSON.parse(opts.body);
    bodies.push(body);
    if (body.generationConfig.thinkingConfig) return { ok: false, status: 400 };
    return { ok: true, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'ok' }] } }] }) };
  };
  const out = await generateWithGemini({ apiKey: 'k', prompt: 'p', fetchImpl, thinkingBudget: 512, models: oneModel });
  assert.equal(out.text, 'ok');
  assert.equal(bodies.length, 2);
  assert.deepEqual(bodies[0].generationConfig.thinkingConfig, { thinkingBudget: 512 });
  assert.equal(bodies[1].generationConfig.thinkingConfig, undefined);
});

// ---- Lemonfox (the speech backup), Urdu script share, invented-segment filters ----
import { arabicScriptShare, collapseRepeats, isInventedSegment } from '../server/voiceTranscript.js';

const seg = (text, extra = {}) => ({ text, no_speech_prob: 0.01, avg_logprob: -0.2, ...extra });
const answer = (language, texts) => ({ ok: true, status: 200, json: async () => ({ language, text: texts.join(' '), segments: texts.map(t => seg(t)) }) });
const failure = status => ({ ok: false, status, text: async () => 'provider detail', json: async () => ({}) });
const URDU_LINE = 'بھائی میرا سر ضد دے رہا ہے';
const ROMAN_LINE = 'bhai mera sar zid de raha hai';

// Sets the speech keys for one test (undefined = not set) and puts the real ones back afterwards.
async function withSpeechKeys(keys, fn) {
  const saved = { GROQ_API_KEY: process.env.GROQ_API_KEY, LEMONFOX_API_KEY: process.env.LEMONFOX_API_KEY };
  const put = values => {
    for (const [name, value] of Object.entries(values)) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  };
  put({ GROQ_API_KEY: undefined, LEMONFOX_API_KEY: undefined, ...keys });
  try { return await fn(); } finally { put(saved); }
}
const withLemonfoxKey = fn => withSpeechKeys({ LEMONFOX_API_KEY: 'test-lemonfox' }, fn);
const noWait = { waits: [0, 0], sleepImpl: async () => {} };
// Plays the given answers in order and remembers what was asked.
const scripted = answers => {
  const asked = [];
  const fetchImpl = async (url, opts) => {
    asked.push({ url, auth: opts.headers.Authorization, translate: opts.body.get('translate'), model: opts.body.get('model'), prompt: opts.body.get('prompt'), language: opts.body.get('language'), speakers: opts.body.get('speaker_labels') });
    return answers[Math.min(asked.length - 1, answers.length - 1)];
  };
  return { asked, fetchImpl };
};

test('Arabic-script share', () => {
  assert.equal(arabicScriptShare(ROMAN_LINE), 0);
  assert.ok(arabicScriptShare(URDU_LINE) > 0.9);
  assert.equal(arabicScriptShare('सर दर्द'), 0, 'Devanagari is not Arabic script');
});

test('Lemonfox busy (429) or broken (5xx, network) is tried again; a real error is not', async () => withLemonfoxKey(async () => {
  let r = scripted([failure(429), failure(503), answer('english', ['My head hurts.'])]);
  let out = await translateAudioToEnglish(Buffer.from('a'), 'audio/webm', { fetchImpl: r.fetchImpl, ...noWait });
  assert.equal(r.asked.length, 3);
  assert.equal(out.text, 'My head hurts.');
  assert.equal(out.service, 'lemonfox');

  let calls = 0;
  out = await translateAudioToEnglish(Buffer.from('a'), 'audio/webm', {
    fetchImpl: async () => { if (calls++ === 0) throw new Error('socket hang up'); return answer('english', ['My head hurts.']); }, ...noWait,
  });
  assert.equal(calls, 2);
  assert.equal(out.text, 'My head hurts.');

  r = scripted([failure(429)]);
  await assert.rejects(() => translateAudioToEnglish(Buffer.from('a'), 'audio/webm', { fetchImpl: r.fetchImpl, ...noWait }), /HTTP 429/);
  assert.equal(r.asked.length, 3, 'one try plus two retries, then it gives up');

  r = scripted([failure(429)]);
  await assert.rejects(
    () => translateAudioToEnglish(Buffer.from('a'), 'audio/webm', { fetchImpl: r.fetchImpl, ...noWait, retryBusy: false }),
    err => err.status === 429,
  );
  assert.equal(r.asked.length, 1, 'with retryBusy off, busy goes straight back to the browser, which waits and resends');

  r = scripted([failure(400)]);
  await assert.rejects(() => translateAudioToEnglish(Buffer.from('a'), 'audio/webm', { fetchImpl: r.fetchImpl, ...noWait }), /HTTP 400/);
  assert.equal(r.asked.length, 1, 'a rejected request would fail the same way again');
}));

test('invented segments: loops, stock phrases over near-silence and long repeats are dropped; real speech stays', () => {
  assert.equal(isInventedSegment(seg('Sar mein dard hai', { compression_ratio: 1.4 })), false);
  assert.equal(isInventedSegment(seg('dard dard dard dard dard dard', { compression_ratio: 3.1 })), true);
  assert.equal(isInventedSegment(seg('Thank you.', { no_speech_prob: 0.7, avg_logprob: -0.5 })), true);
  assert.equal(isInventedSegment(seg('Thank you.', { no_speech_prob: 0.05 })), false, 'a clearly spoken "thank you" stays');
  assert.equal(isInventedSegment(seg('Dhanyavaad doctor sahab', { no_speech_prob: 0.7 })), false, 'only whole stock phrases');

  assert.deepEqual(collapseRepeats(['a', 'b', 'b', 'b', 'c']), ['a', 'b', 'b', 'b', 'c'], 'three in a row is real speech');
  assert.deepEqual(collapseRepeats(['a', 'Haan.', 'haan', 'HAAN', 'haan!', 'c']), ['a', 'Haan.', 'c'], 'four or more in a row is a loop');
  const text = segmentsToText([seg('Namaste'), ...Array.from({ length: 8 }, () => seg('Aap ka naam?', { compression_ratio: 1.2 })), seg('Ramesh')]);
  assert.equal(text, 'Namaste\nAap ka naam?\nRamesh');
});

test('Gemini failures are collected as short reasons for the screen, never with patient text', async () => {
  const problems = [];
  const replies = [
    { ok: false, status: 429, json: async () => ({}) },
    { ok: true, json: async () => ({ promptFeedback: { blockReason: 'SAFETY' } }) },
    { ok: true, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'not json' }] } }] }) },
  ];
  let i = 0;
  const out = await generateWithGemini({
    apiKey: 'k', prompt: 'mera sir dard', problems,
    models: [{ name: 'a' }, { name: 'b' }, { name: 'c' }],
    fetchImpl: async () => replies[i++],
    accept: text => { try { JSON.parse(text); return true; } catch { return false; } },
  });
  assert.equal(out, null);
  assert.deepEqual(problems, ['http-429', 'blocked-SAFETY', 'bad-answer']);
});

test('a refused Gemini key: Google\'s short reason is kept, the other models are not tried, the key test reports it', async () => {
  const { googleErrorReason, checkGeminiKey } = await import('../server/geminiModels.js');
  const refused = (status, error) => ({ ok: false, status, json: async () => ({ error }) });
  assert.equal(await googleErrorReason(refused(403, { status: 'PERMISSION_DENIED', message: 'x', details: [{ reason: 'SERVICE_DISABLED' }] })), 'SERVICE_DISABLED');
  assert.equal(await googleErrorReason(refused(403, { status: 'PERMISSION_DENIED', message: 'Your API key was reported as leaked.' })), 'KEY_LEAKED');
  assert.equal(await googleErrorReason(refused(400, { status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] })), 'API_KEY_INVALID');
  assert.equal(await googleErrorReason(refused(403, { status: 'PERMISSION_DENIED', details: [{ reason: 'patient said <b>x</b>' }] })), '', 'only plain codes leave');

  const problems = [];
  let calls = 0;
  const out = await generateWithGemini({
    apiKey: 'k', prompt: 'p', problems, models: [{ name: 'a' }, { name: 'b' }, { name: 'c' }],
    fetchImpl: async () => { calls++; return refused(403, { details: [{ reason: 'API_KEY_HTTP_REFERRER_BLOCKED' }] }); },
  });
  assert.equal(out, null);
  assert.equal(calls, 1, 'every model would refuse the same key');
  assert.deepEqual(problems, ['http-403:API_KEY_HTTP_REFERRER_BLOCKED']);

  assert.deepEqual(await checkGeminiKey({ apiKey: 'k', fetchImpl: async () => ({ ok: true, status: 200 }) }), { ok: true, status: 200, reason: '' });
  assert.deepEqual(await checkGeminiKey({ apiKey: 'k', fetchImpl: async () => refused(403, { details: [{ reason: 'SERVICE_DISABLED' }] }) }), { ok: false, status: 403, reason: 'SERVICE_DISABLED' });
  assert.deepEqual(await checkGeminiKey({ apiKey: '' }), { ok: false, status: 0, reason: 'NO_KEY' });
});

// ---- Gemini per-minute limit; Lemonfox is the only speech backup (Groq not used since Step 185) ----
test('Gemini over its per-minute limit: waits what Google asks (once, up to 20 s) and asks the same model again', async () => {
  const quota = delay => ({ ok: false, status: 429, json: async () => ({ error: { status: 'RESOURCE_EXHAUSTED', details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: delay }] } }) });
  const good = { ok: true, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'fine' }] } }] }) };
  const asked = [];
  const waits = [];
  let out = await generateWithGemini({
    apiKey: 'k', prompt: 'p', models: [{ name: 'fast' }, { name: 'slow' }], sleepImpl: async ms => { waits.push(ms); },
    fetchImpl: async url => { asked.push(url.match(/models\/(\w+):/)[1]); return asked.length === 1 ? quota('7s') : good; },
  });
  assert.equal(out.model, 'fast');
  assert.deepEqual(asked, ['fast', 'fast']);
  assert.deepEqual(waits, [7000]);

  // A long wait, or a second 429, moves on to the next model as before.
  asked.length = 0; waits.length = 0;
  out = await generateWithGemini({
    apiKey: 'k', prompt: 'p', models: [{ name: 'fast' }, { name: 'slow' }], sleepImpl: async ms => { waits.push(ms); },
    fetchImpl: async url => { asked.push(url.match(/models\/(\w+):/)[1]); return url.includes('/fast:') ? quota('45s') : good; },
  });
  assert.equal(out.model, 'slow');
  assert.deepEqual(waits, []);
});

test('Lemonfox is asked with its own key, translate on, no model and no prompt; a Groq key is ignored', async () => {
  await withSpeechKeys({ GROQ_API_KEY: 'test-groq', LEMONFOX_API_KEY: 'test-lemonfox' }, async () => {
    const r = scripted([answer('english', ['Since when?'])]);
    const out = await translateAudioToEnglish(Buffer.from('a'), 'audio/wav', { fetchImpl: r.fetchImpl, ...noWait });
    assert.equal(out.service, 'lemonfox');
    assert.deepEqual(r.asked, [{ url: 'https://api.lemonfox.ai/v1/audio/transcriptions', auth: 'Bearer test-lemonfox', translate: 'true', model: null, prompt: null, language: null, speakers: null }]);
  });
});

test('only a Groq key, or no key at all: "not set up", nothing is sent', async () => {
  for (const keys of [{ GROQ_API_KEY: 'test-groq' }, { LEMONFOX_API_KEY: '  ' }]) {
    await withSpeechKeys(keys, async () => {
      const r = scripted([answer('english', ['x'])]);
      await assert.rejects(() => translateAudioToEnglish(Buffer.from('a'), 'audio/wav', { fetchImpl: r.fetchImpl, ...noWait }), /Missing required environment variable: LEMONFOX_API_KEY/);
      assert.equal(r.asked.length, 0);
    });
  }
});

test('word for word: Lemonfox is told the spoken language (Mixed = Hindi), never asked to translate', async () => withLemonfoxKey(async () => {
  assert.equal(lemonfoxLanguageFor('en-IN'), 'hi', 'left to guess, Whisper hears Hindi as Urdu');
  assert.equal(lemonfoxLanguageFor(''), 'hi');
  assert.equal(lemonfoxLanguageFor('mr-IN'), 'mr');
  assert.equal(lemonfoxLanguageFor('ta-IN'), 'ta');
  const r = scripted([answer('hindi', ['मेरा सिर दर्द है।', 'और काफी 스트레스 भी रहता है।'])]);
  const out = await transcribeWithLemonfox(Buffer.from('a'), 'audio/wav', { language: 'en-IN', fetchImpl: r.fetchImpl, ...noWait });
  assert.deepEqual(r.asked.map(a => [a.translate, a.language, a.speakers]), [[null, 'hi', 'true']], 'told Hindi, speaker recognition on, never translated');
  assert.equal(out.language, 'hi');
  assert.equal(out.unclearWords, 1);
  assert.deepEqual(out.lines, [
    { text: 'मेरा सिर दर्द है।', unsure: false },
    { text: 'और काफी [unclear] भी रहता है।', unsure: true },
  ]);
}));

test('auto: no language is told, an Urdu guess is asked again as Hindi, and no script becomes [unclear]', async () => withLemonfoxKey(async () => {
  const r = scripted([answer('urdu', ['میرا سر درد ہے']), answer('hindi', ['मेरा सिर दर्द है'])]);
  const out = await transcribeWithLemonfox(Buffer.from('a'), 'audio/wav', { language: 'auto', fetchImpl: r.fetchImpl, ...noWait });
  assert.deepEqual(r.asked.map(a => [a.translate, a.language]), [[null, null], [null, 'hi']], 'guessed first, then asked as Hindi');
  assert.equal(out.text, 'मेरा सिर दर्द है', 'the Hindi answer replaces the Urdu one');
  assert.equal(out.language, 'hindi');
  assert.equal(out.unclearWords, 0, 'no word is [unclear] when no language was told');
}));

test('auto: a piece already heard as Hindi is used as it is, one call, never translated', async () => withLemonfoxKey(async () => {
  const r = scripted([answer('hindi', ['मेरा सिर दर्द है।'])]);
  const out = await transcribeWithLemonfox(Buffer.from('a'), 'audio/wav', { language: 'auto', fetchImpl: r.fetchImpl, ...noWait });
  assert.deepEqual(r.asked.map(a => [a.translate, a.language, a.speakers]), [[null, null, 'true']]);
  assert.equal(out.text, 'मेरा सिर दर्द है।');
}));

test('English translation: Lemonfox is asked to translate and told the spoken language (Mixed = Hindi)', async () => withLemonfoxKey(async () => {
  const { translateAudioToEnglish } = await import('../server/lemonfoxSpeech.js');
  const r = scripted([answer('english', ['My head has been hurting for two weeks.', 'It gets worse in the sun.'])]);
  const out = await translateAudioToEnglish(Buffer.from('a'), 'audio/wav', { language: 'en-IN', fetchImpl: r.fetchImpl, ...noWait });
  assert.deepEqual(r.asked.map(a => [a.translate, a.language, a.speakers]), [['true', 'hi', null]], 'translate on, told Hindi');
  assert.equal(out.language, 'english');
  assert.equal(out.service, 'lemonfox');
  assert.deepEqual(out.lines.map(l => l.text), ['My head has been hurting for two weeks.', 'It gets worse in the sun.']);
  const r2 = scripted([answer('english', ['Fine.'])]);
  await translateAudioToEnglish(Buffer.from('a'), 'audio/wav', { fetchImpl: r2.fetchImpl, ...noWait });
  assert.deepEqual(r2.asked.map(a => [a.translate, a.language]), [['true', null]], 'no language given: Whisper guesses');
}));

test('foreign script: Russian letters become English ones, other foreign words become [unclear]; the chosen language\'s script stays', () => {
  assert.deepEqual(clearForeignScript('मेरा नाम इकрам है', 'hi'), { text: 'मेरा नाम इकram है', replaced: 0 });
  assert.deepEqual(clearForeignScript('काफी 스트레스, बहुत', 'hi'), { text: 'काफी [unclear], बहुत', replaced: 1 });
  assert.deepEqual(clearForeignScript('میرا سر', 'ur'), { text: 'میرا سر', replaced: 0 });
  assert.deepEqual(clearForeignScript('میرا سر', 'hi'), { text: '[unclear] [unclear]', replaced: 2 });
  assert.deepEqual(clearForeignScript('I am not feeling well. 30 din se.', 'hi'), { text: 'I am not feeling well. 30 din se.', replaced: 0 });
});

test('Whisper lines cut mid-sentence are joined into whole sentences; a doubtful part marks its sentence', () => {
  assert.deepEqual(joinSentences([
    { text: 'Hello, mera naam Ikram hai. Doctor, but mere ko nahi', unsure: false },
    { text: ' samajh mein aa raha hai.', unsure: true },
    { text: 'Kab se?', unsure: false },
    { text: 'दो हफ्ते से।', unsure: false },
    { text: 'aur raat ko', unsure: false },
  ]), [
    { text: 'Hello, mera naam Ikram hai. Doctor, but mere ko nahi samajh mein aa raha hai.', unsure: true },
    { text: 'Kab se?', unsure: false },
    { text: 'दो हफ्ते से।', unsure: false },
    { text: 'aur raat ko', unsure: false },
  ]);
});

// A real 16-bit PCM WAV (silence) of the given length, like the pieces the browser sends.
const silentWav = seconds => {
  const rate = 16000;
  const data = Buffer.alloc(Math.round(seconds * rate) * 2);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii'); header.writeUInt32LE(36 + data.length, 4); header.write('WAVEfmt ', 8, 'ascii');
  header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22); header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34); header.write('data', 36, 'ascii');
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
};
const lemonfoxAnswer = body => ({ ok: true, status: 200, json: async () => body });
const DOCTOR_IN_DEVANAGARI = 'हेलो, प्लीज सेट. तल मैं, क्या है द प्रॉब्लम?';
const PATIENT = 'डॉक्टर साहब, दो हफ्ते से सिर में दर्द है।';
const firstAnswer = { language: 'hindi', text: '', segments: [
  { start: 0.2, end: 4.2, text: DOCTOR_IN_DEVANAGARI, speaker: 'SPEAKER_00', avg_logprob: 0 },
  { start: 5.5, end: 8.5, text: PATIENT, speaker: 'SPEAKER_01', avg_logprob: 0 },
] };

test('English small words in Devanagari make a suspect; Hinglish and Marathi do not', () => {
  assert.equal(mayBeEnglishInDevanagari(DOCTOR_IN_DEVANAGARI, 'hi'), true);
  assert.equal(mayBeEnglishInDevanagari('ओके, हाउ इस योर स्लीप एंड थर्स्ट?', 'hi'), true);
  assert.equal(mayBeEnglishInDevanagari('मेरा एक पर्सनल प्रॉब्लम है जो मैं किसी से शेयर नहीं कर सकता हूँ।', 'hi'), false);
  assert.equal(mayBeEnglishInDevanagari('राइट साइड में ज़्यादा होता है.', 'hi'), false);
  assert.equal(mayBeEnglishInDevanagari('Since when exactly?', 'hi'), false, 'already English letters');
  assert.equal(mayBeEnglishInDevanagari('मी पण आलो, तू कधी येणार?', 'mr'), false, 'मी is Marathi for I');
});

test('a WAV piece is cut by time into a valid WAV; other formats are not cut', () => {
  const cut = sliceWav(silentWav(5), 1, 3);
  assert.equal(cut.toString('ascii', 0, 4), 'RIFF');
  assert.equal(cut.readUInt32LE(40), 2 * 16000 * 2, 'two seconds of 16 kHz 16-bit audio');
  assert.equal(cut.length, 44 + 64000);
  assert.equal(sliceWav(silentWav(5), -1, 99).readUInt32LE(40), 5 * 16000 * 2, 'times outside the piece are clamped');
  assert.equal(sliceWav(Buffer.from('webm-bytes-not-a-wav-file-at-all-xxxxxxxxxxxxxxxxxxxxxx'), 0, 1), null);
  assert.equal(sliceWav(silentWav(5), 1, 1.1), null, 'too short to be worth asking again');
});

test('an English stretch written in Devanagari is asked again with no language; English is used only if heard as English', async () => withLemonfoxKey(async () => {
  for (const [heardAs, expectFirst, redone] of [
    ['en', 'Hello. Please sit. Tell me what is the problem.', 1],
    ['hi', DOCTOR_IN_DEVANAGARI, 0],
  ]) {
    const asked = [];
    const fetchImpl = async (_url, opts) => {
      asked.push({ language: opts.body.get('language'), speakers: opts.body.get('speaker_labels'), file: opts.body.get('file') });
      if (asked.length === 1) return lemonfoxAnswer(structuredClone(firstAnswer));
      return lemonfoxAnswer({ language: heardAs, text: 'x', segments: [{ text: heardAs === 'en' ? ' Hello. Please sit. Tell me what is the problem.' : ' हेलो, प्लीज़ सिट।', avg_logprob: 0 }] });
    };
    const out = await transcribeWithLemonfox(silentWav(9), 'audio/wav', { language: 'en-IN', fetchImpl, ...noWait });
    assert.equal(asked.length, 2, 'only the suspect stretch is sent again');
    assert.deepEqual([asked[1].language, asked[1].speakers], [null, null], 'second time: no language, so Whisper says what it hears');
    assert.ok(asked[1].file.size < silentWav(9).length, 'only the stretch, not the whole piece');
    assert.equal(out.englishRedone, redone);
    assert.deepEqual(out.lines, [{ text: expectFirst, unsure: false }, { text: PATIENT, unsure: false }], 'one line per speaker turn');
  }
}));

test('pieces that are not WAV, or English-only mode, are never sent a second time', async () => withLemonfoxKey(async () => {
  for (const [audio, mime, language] of [[Buffer.from('webm'), 'audio/webm', 'en-IN'], [silentWav(9), 'audio/wav', 'en']]) {
    const r = scripted([lemonfoxAnswer(structuredClone(firstAnswer))]);
    await transcribeWithLemonfox(audio, mime, { language, fetchImpl: r.fetchImpl, ...noWait });
    assert.equal(r.asked.length, 1);
  }
  assert.equal(lemonfoxLanguageFor('en'), 'en', 'English only');
}));

test('a new speaker starts a new line even mid-sentence; speaker names are not passed on', () => {
  assert.deepEqual(joinSentences([
    { text: 'Since when', unsure: false, speaker: 'SPEAKER_00' },
    { text: 'do hafte se', unsure: false, speaker: 'SPEAKER_01' },
    { text: 'raat ko zyada.', unsure: false, speaker: 'SPEAKER_01' },
  ]), [{ text: 'Since when', unsure: false }, { text: 'do hafte se raat ko zyada.', unsure: false }]);
});

test('LEMONFOX_REGION=eu uses Lemonfox\'s EU servers', () => {
  assert.equal(lemonfoxAddress({}), 'https://api.lemonfox.ai/v1/audio/transcriptions');
  assert.equal(lemonfoxAddress({ LEMONFOX_REGION: 'EU' }), 'https://eu-api.lemonfox.ai/v1/audio/transcriptions');
});
