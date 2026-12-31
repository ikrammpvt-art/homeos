// Unit checks for the post-AssemblyAI transcript romanization step (no network, fake Gemini only).
//   npx -p node@22.23.4 node --test scripts/transliterate-transcript.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_ROMANIZE_BATCH_CHARS,
  MAX_ROMANIZE_TOTAL_CHARS,
  ROMANIZE_RESPONSE_SCHEMA,
  hasNonLatinLetters,
  hasNonAsciiDigits,
  needsRomanization,
  wordTokens,
  latinWordTokens,
  numberTokens,
  buildRomanizePrompt,
  validateRomanizedAnswer,
  romanizeTurns,
} from '../server/transliterateTranscript.js';

const ENV_KEY = 'GEMINI_API_KEY';
const realKey = process.env[ENV_KEY];
test.after(() => {
  if (realKey === undefined) delete process.env[ENV_KEY];
  else process.env[ENV_KEY] = realKey;
});

function sampleTurns() {
  return [
    { id: 'turn-1', speakerId: '1', role: 'unknown', text: 'नमस्ते डॉक्टर साहेब', startMs: 0, endMs: 1200, speakerConfidence: 0.91 },
    { id: 'turn-2', speakerId: '2', role: 'unknown', text: 'मुझे fever भी है', startMs: 1300, endMs: 2400 },
    { id: 'turn-3', speakerId: '1', role: 'unknown', text: 'Take rest and come back', startMs: 2500, endMs: 3200 },
  ];
}

const OUTPUT = {
  'turn-1': 'Namaste doctor sahab',
  'turn-2': 'Mujhe fever bhi hai',
};

function inputTurnsFromPrompt(prompt) {
  const marker = 'Input (JSON data only):\n';
  const at = prompt.lastIndexOf(marker);
  return JSON.parse(prompt.slice(at + marker.length));
}

function fakeGenerate(calls, overrides = {}) {
  return async opts => {
    calls.push(opts);
    const turns = inputTurnsFromPrompt(opts.prompt).map(turn => ({
      id: turn.id,
      text: overrides[turn.id] ?? OUTPUT[turn.id] ?? turn.text,
    }));
    const text = JSON.stringify({ turns });
    return opts.accept(text) ? { text, model: 'fake-model' } : null;
  };
}

test('hasNonLatinLetters detects non-Latin letters and ignores English, digits and punctuation', () => {
  assert.equal(hasNonLatinLetters('नमस्ते'), true);
  assert.equal(hasNonLatinLetters('मला दोन आठवड्यांपासून डोकेदुखी आहे'), true);
  assert.equal(hasNonLatinLetters('مجھے بخار ہے'), true);
  assert.equal(hasNonLatinLetters('எனக்கு காய்ச்சல்'), true);
  assert.equal(hasNonLatinLetters('Hello doctor, BP 120/80?'), false);
  assert.equal(hasNonLatinLetters('₹250 (2.5 mg)'), false);
  assert.equal(hasNonLatinLetters(''), false);
  assert.equal(hasNonLatinLetters(null), false);

  assert.equal(hasNonAsciiDigits('१२०'), true);
  assert.equal(hasNonAsciiDigits('120'), false);
  assert.equal(needsRomanization('१२०/८०'), true);
  assert.equal(needsRomanization('नमस्ते'), true);
  assert.equal(needsRomanization('BP 120/80'), false);
});

test('wordTokens counts Devanagari matras with their word and numberTokens normalises Indic digits', () => {
  assert.equal(wordTokens('मेरा पेट दर्द हो रहा है').length, 6);
  assert.equal(wordTokens('Mera pet dard ho raha hai').length, 6);
  assert.deepEqual(numberTokens('BP 120/80, 2.5 mg'), ['120', '80', '2', '5']);
  assert.deepEqual(numberTokens('और २ बार'), ['2']);
  assert.deepEqual(numberTokens('مجھے ۲ بار'), ['2']);
  assert.deepEqual(numberTokens('no numbers'), []);
  assert.deepEqual(latinWordTokens('मुझे fever भी है'), ['fever']);
  assert.deepEqual(latinWordTokens('Mera BP normal hai'), ['Mera', 'BP', 'normal', 'hai']);
  assert.equal(wordTokens('می\u200cخواہم').length, 1);
  assert.equal(wordTokens("don't stop").length, 2);
});

test('buildRomanizePrompt states transliteration only, keeps IDs, warns about embedded instructions', () => {
  const prompt = buildRomanizePrompt([{ id: 'turn-1', text: 'मेरा पेट दर्द हो रहा है' }]);
  assert.match(prompt, /NOT translation/i);
  assert.match(prompt, /Never translate/i);
  assert.match(prompt, /ignore/i);
  assert.match(prompt, /"id":"turn-1"/);
  assert.match(prompt, /Mera pet dard ho raha hai/);
  assert.ok(prompt.trimEnd().endsWith('[{"id":"turn-1","text":"मेरा पेट दर्द हो रहा है"}]'));
});

test('validateRomanizedAnswer accepts a matching answer and rejects unsafe or incomplete ones', () => {
  const source = [
    { id: 'turn-1', text: 'मेरा BP 120/80 है' },
    { id: 'turn-2', text: 'मुझे fever भी है' },
  ];
  const good = JSON.stringify({
    turns: [
      { id: 'turn-1', text: 'Mera BP 120/80 hai' },
      { id: 'turn-2', text: 'Mujhe fever bhi hai' },
    ],
  });
  assert.deepEqual(validateRomanizedAnswer(good, source), ['Mera BP 120/80 hai', 'Mujhe fever bhi hai']);
  // Indic digits in source are equal to ASCII digits in the answer.
  assert.deepEqual(validateRomanizedAnswer(JSON.stringify({
    turns: [{ id: 'turn-1', text: 'Mera BP 120/80 hai' }],
  }), [{ id: 'turn-1', text: 'मेरा BP १२०/८० है' }]), ['Mera BP 120/80 hai']);
  // Indic digits returned by the model are normalised to ASCII.
  assert.deepEqual(validateRomanizedAnswer(JSON.stringify({
    turns: [{ id: 'turn-1', text: 'Mera BP १२०/८० hai' }],
  }), [{ id: 'turn-1', text: 'मेरा BP 120/80 hai' }]), ['Mera BP 120/80 hai']);
  // ZWNJ inside one source word matches one Latin word.
  assert.deepEqual(validateRomanizedAnswer(JSON.stringify({
    turns: [{ id: 'turn-1', text: 'Mikhwaham' }],
  }), [{ id: 'turn-1', text: 'می\u200cخواہم' }]), ['Mikhwaham']);

  const cases = [
    'not json',
    JSON.stringify({ turns: 'nope' }),
    JSON.stringify({ turns: [{ id: 'turn-1', text: 'Mera BP 120/80 hai' }] }),
    JSON.stringify({ turns: [
      { id: 'turn-1', text: 'Mera BP 120/80 hai' },
      { id: 'turn-2', text: 'Mujhe fever bhi hai' },
      { id: 'turn-3', text: 'extra' },
    ] }),
    JSON.stringify({ turns: [
      { id: 'turn-2', text: 'Mujhe fever bhi hai' },
      { id: 'turn-1', text: 'Mera BP 120/80 hai' },
    ] }),
    JSON.stringify({ turns: [
      { id: 'turn-1', text: 'Mera BP 120/80 hai' },
      { id: 'turn-2', text: 'मुझे fever भी है' },
    ] }),
    JSON.stringify({ turns: [
      { id: 'turn-1', text: 'Mera BP 130/80 hai' },
      { id: 'turn-2', text: 'Mujhe fever bhi hai' },
    ] }),
    JSON.stringify({ turns: [
      { id: 'turn-1', text: 'Mera BP hai' },
      { id: 'turn-2', text: 'Mujhe fever bhi hai' },
    ] }),
    JSON.stringify({ turns: [
      { id: 'turn-1', text: '' },
      { id: 'turn-2', text: 'Mujhe fever bhi hai' },
    ] }),
    JSON.stringify({ turns: [
      { id: 'turn-1', text: 'Mera BP 120/80 hai extra words here today' },
      { id: 'turn-2', text: 'Mujhe fever bhi hai' },
    ] }),
    JSON.stringify({ turns: [
      { id: 'turn-1', text: 'Mera\u0000 BP 120/80 hai' },
      { id: 'turn-2', text: 'Mujhe fever bhi hai' },
    ] }),
    JSON.stringify({ turns: [
      { id: 'turn-1', text: 'Mera BP 120/80 hai' },
      { id: 'turn-2', text: 'Mujhe temperature bhi hai' },
    ] }),
    JSON.stringify({ turns: [
      { id: 'turn-1', text: 'Mera BP 120/80 hai' },
      { id: 'turn-2', text: 'Mujhe Fever bhi hai' },
    ] }),
    JSON.stringify({ turns: [
      { id: 'turn-1', text: 'Mera\u202e BP 120/80 hai' },
      { id: 'turn-2', text: 'Mujhe fever bhi hai' },
    ] }),
  ];
  for (const raw of cases) {
    assert.equal(validateRomanizedAnswer(raw, source), null, raw);
  }
});

test('romanizeTurns leaves English-only transcripts untouched without calling Gemini', async () => {
  process.env[ENV_KEY] = 'fake-gemini-key';
  const turns = [{ id: 'turn-1', speakerId: '1', role: 'unknown', text: 'I have a headache for two weeks.' }];
  let calls = 0;
  const result = await romanizeTurns(turns, {
    generateImpl: async () => { calls += 1; return null; },
  });
  assert.equal(calls, 0);
  assert.equal(result.converted, 0);
  assert.deepEqual(result.turns, turns);
});

test('romanizeTurns converts only non-Latin turns, preserves metadata, and keeps English turns byte-identical', async () => {
  process.env[ENV_KEY] = 'fake-gemini-key';
  const turns = sampleTurns();
  const snapshot = JSON.parse(JSON.stringify(turns));
  const calls = [];
  const result = await romanizeTurns(turns, { generateImpl: fakeGenerate(calls) });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].apiKey, 'fake-gemini-key');
  assert.equal(calls[0].json, true);
  assert.equal(calls[0].temperature, 0);
  assert.equal(calls[0].thinkingBudget, 0);
  assert.equal(calls[0].responseSchema, ROMANIZE_RESPONSE_SCHEMA);
  assert.equal(calls[0].label, 'Voice romanize');
  assert.equal(calls[0].fetchImpl, fetch);
  assert.equal(calls[0].prompt.includes('Take rest and come back'), false, 'English turn is not sent');

  assert.equal(result.converted, 2);
  assert.deepEqual(result.turns, [
    { ...turns[0], text: 'Namaste doctor sahab' },
    { ...turns[1], text: 'Mujhe fever bhi hai' },
    turns[2],
  ]);
  assert.deepEqual(turns, snapshot, 'input turns are not mutated');
});

test('romanizeTurns handles missing key, provider failure, thrown errors and rejected answers by keeping originals', async () => {
  const turns = sampleTurns();
  delete process.env[ENV_KEY];
  let calls = 0;
  let result = await romanizeTurns(turns, { generateImpl: async () => { calls += 1; return null; } });
  assert.equal(calls, 0);
  assert.equal(result.converted, 0);
  assert.deepEqual(result.turns, turns);

  process.env[ENV_KEY] = 'fake-gemini-key';
  result = await romanizeTurns(turns, { generateImpl: async () => null });
  assert.equal(result.converted, 0);
  assert.deepEqual(result.turns, turns);

  result = await romanizeTurns(turns, { generateImpl: async () => { throw new Error('network down'); } });
  assert.equal(result.converted, 0);
  assert.deepEqual(result.turns, turns);

  // A model answer that changes a number fails validation inside `accept`, so the call returns null.
  const callsRejected = [];
  const rejecting = async opts => {
    callsRejected.push(opts);
    const text = JSON.stringify({ turns: [{ id: 'turn-1', text: 'Namaste doctor sahab' }] });
    return opts.accept(text) ? { text, model: 'fake' } : null;
  };
  result = await romanizeTurns(turns, { generateImpl: rejecting });
  assert.equal(callsRejected.length, 1);
  assert.equal(result.converted, 0);
  assert.deepEqual(result.turns, turns);
});

test('romanizeTurns batches long transcripts and falls back to all originals if any batch fails', async () => {
  process.env[ENV_KEY] = 'fake-gemini-key';
  const repeats = Math.ceil(MAX_ROMANIZE_BATCH_CHARS / 20) + 5;
  const longText = 'मेरा पेट दर्द हो रहा है '.repeat(repeats);
  const longOut = 'Mera pet dard ho raha hai '.repeat(repeats).trim();
  const turns = [
    { id: 'turn-1', speakerId: '1', role: 'unknown', text: longText },
    { id: 'turn-2', speakerId: '2', role: 'unknown', text: 'मुझे fever भी है' },
  ];
  const calls = [];
  const fake = async opts => {
    calls.push(opts.prompt);
    const requestTurns = inputTurnsFromPrompt(opts.prompt);
    const out = requestTurns.map(turn => ({
      id: turn.id,
      text: turn.id === 'turn-1' ? longOut : turn.id === 'turn-2' ? 'Mujhe fever bhi hai' : turn.text,
    }));
    const text = JSON.stringify({ turns: out });
    return opts.accept(text) ? { text, model: 'fake' } : null;
  };
  const result = await romanizeTurns(turns, { generateImpl: fake });
  assert.ok(calls.length >= 2, 'long transcript is split into batches');
  assert.equal(result.converted, 2);
  assert.equal(result.turns[0].text, longOut);
  assert.equal(result.turns[1].text, 'Mujhe fever bhi hai');

  let batch = 0;
  const failSecond = async opts => {
    batch += 1;
    if (batch > 1) return null;
    const requestTurns = inputTurnsFromPrompt(opts.prompt);
    const text = JSON.stringify({
      turns: requestTurns.map(turn => ({ id: turn.id, text: turn.id === 'turn-1' ? longOut : turn.text })),
    });
    return opts.accept(text) ? { text, model: 'fake' } : null;
  };
  const failed = await romanizeTurns(turns, { generateImpl: failSecond });
  assert.equal(failed.converted, 1, 'successful batches are kept');
  assert.equal(failed.reason, 'partial');
  assert.equal(failed.turns[0].text, longOut);
  assert.equal(failed.turns[1].text, 'मुझे fever भी है');
});

test('romanizeTurns converts digit-only turns and turns with non-ASCII digits', async () => {
  process.env[ENV_KEY] = 'fake-gemini-key';
  const turns = [
    { id: 'turn-1', speakerId: '1', role: 'unknown', text: '१२०/८०' },
    { id: 'turn-2', speakerId: '1', role: 'unknown', text: 'मेरा BP १२०/८० है' },
  ];
  const calls = [];
  const fake = async opts => {
    calls.push(inputTurnsFromPrompt(opts.prompt));
    const requestTurns = inputTurnsFromPrompt(opts.prompt);
    const text = JSON.stringify({
      turns: requestTurns.map(turn => ({
        id: turn.id,
        text: turn.id === 'turn-1' ? '120/80' : 'Mera BP 120/80 hai',
      })),
    });
    return opts.accept(text) ? { text, model: 'fake' } : null;
  };
  const result = await romanizeTurns(turns, { generateImpl: fake });
  assert.equal(calls.length, 1);
  assert.equal(result.converted, 2);
  assert.equal(result.turns[0].text, '120/80');
  assert.equal(result.turns[1].text, 'Mera BP 120/80 hai');
});

test('romanizeTurns leaves only a failed oversized turn in its original script', async () => {
  process.env[ENV_KEY] = 'fake-gemini-key';
  const big = 'मेरा पेट दर्द हो रहा है '.repeat(400);
  const turns = [
    { id: 'turn-1', speakerId: '1', role: 'unknown', text: big },
    { id: 'turn-2', speakerId: '2', role: 'unknown', text: 'मुझे fever भी है' },
  ];
  const fake = async opts => {
    const requestTurns = inputTurnsFromPrompt(opts.prompt);
    if (requestTurns.some(turn => turn.id === 'turn-1')) return null;
    const text = JSON.stringify({ turns: [{ id: 'turn-2', text: 'Mujhe fever bhi hai' }] });
    return opts.accept(text) ? { text, model: 'fake' } : null;
  };
  const result = await romanizeTurns(turns, { generateImpl: fake });
  assert.equal(result.converted, 1);
  assert.equal(result.reason, 'partial');
  assert.equal(result.turns[0].text, big);
  assert.equal(result.turns[1].text, 'Mujhe fever bhi hai');
});

test('romanizeTurns skips transcripts over the safety size cap', async () => {
  process.env[ENV_KEY] = 'fake-gemini-key';
  const turns = [{ id: 'turn-1', speakerId: '1', role: 'unknown', text: 'क'.repeat(MAX_ROMANIZE_TOTAL_CHARS + 1) }];
  let called = false;
  const result = await romanizeTurns(turns, { generateImpl: async () => { called = true; return null; } });
  assert.equal(called, false);
  assert.equal(result.converted, 0);
  assert.deepEqual(result.turns, turns);
});
