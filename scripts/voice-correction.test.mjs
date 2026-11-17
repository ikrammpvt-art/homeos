// The correction stage (server/voiceCorrection.js): raw words -> spelling-corrected lines, with every answer
// line checked so nothing is dropped, invented or translated. Fake Gemini; nothing leaves this machine.
//   npx -p node@22.23.4 node --test scripts/voice-correction.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  checkCorrectedLine, applyCorrections, correctTranscript, buildCorrectionPrompt, splitLines, spokenLanguageName, UNSURE_MARK,
} = await import('../server/voiceCorrection.js');

const realLog = console.log;
const realWarn = console.warn;
console.log = () => {};
console.warn = () => {};
test.after(() => { console.log = realLog; console.warn = realWarn; });

const json = (body, ok = true, status = 200) => ({ ok, status, json: async () => body, text: async () => JSON.stringify(body), headers: { get: () => null } });
const MODELS = { models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 }] };

// Answers Gemini with `reply(lines)` for each correction call; records the prompts.
function fakeGemini(reply) {
  const prompts = [];
  const fetchImpl = async (url, opts = {}) => {
    url = String(url);
    if (url.includes('/models?')) return json(MODELS);
    const prompt = JSON.parse(opts.body).contents[0].parts[0].text;
    prompts.push(prompt);
    const numbered = prompt.split('\nLines:\n')[1].split('\n').map(l => l.replace(/^\d+: /, ''));
    const out = reply(numbered, prompts.length);
    if (out === 'down') return json({ error: { status: 'UNAVAILABLE' } }, false, 503);
    return json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ lines: out }) }] } }] });
  };
  return { fetchImpl, prompts };
}

test('a corrected line is accepted only when it keeps the words, numbers, negations and script', () => {
  assert.deepEqual(checkCorrectedLine('mere sir mein tendars ke paiches aa rahe', 'Mere sir mein tenderness ke patches aa rahe hain.'), { ok: true });
  assert.equal(checkCorrectedLine('mere sir mein tendars ke paiches aa rahe', 'Headache.').reason, 'length', 'too short: words were dropped');
  assert.equal(checkCorrectedLine('do hafte se dard hai', 'Do hafte se dard hai, aur bukhar bhi, aur ulti bhi, aur chakkar bhi aate hain.').reason, 'length', 'too long: words were added');
  assert.equal(checkCorrectedLine('3 din se bukhar hai', 'Teen din se bukhar hai.').reason, 'number', 'the number must stay as a number');
  assert.equal(checkCorrectedLine('neend nahi aati', 'Neend aati hai.').reason, 'negation');
  assert.equal(checkCorrectedLine('neend nahi aati', 'Neend nahin aati.').ok, true, 'another spelling of the negation is fine');
  assert.equal(checkCorrectedLine('sir dard hai', 'सिर दर्द है').reason, 'script', 'never into Devanagari');
  assert.equal(checkCorrectedLine('sir dard hai', '').reason, 'empty');
  assert.equal(checkCorrectedLine('ok', 'Okay, tell me more about it please.').ok, true, 'very short lines are not length-checked');
  assert.equal(checkCorrectedLine('BP 120/80 tha', 'BP 120/80 tha.').ok, true);
});

test('answer lines go onto the raw lines by number; missing or rejected lines keep the raw words', () => {
  const raw = ['mere sir mein tendars ke paiches aa rahe', 'neend nahi aati', 'bhookh theek hai', '3 din se bukhar'];
  const out = applyCorrections(raw, [
    { n: 1, text: 'Mere sir mein tenderness ke patches aa rahe hain.' },
    { n: 2, text: 'Neend aati hai.' },            // dropped the negation -> raw kept
    { n: 4, text: `Teen din se bukhar ${UNSURE_MARK}.` }, // number lost -> raw kept
    { n: 9, text: 'extra line' },                  // no such line -> ignored
  ]);
  assert.deepEqual(out.lines.map(l => l.text), [
    'Mere sir mein tenderness ke patches aa rahe hain.', 'neend nahi aati', 'bhookh theek hai', '3 din se bukhar',
  ]);
  assert.deepEqual(out.lines.map(l => l.changed), [true, false, false, false]);
  assert.equal(out.changedLines, 1);
  assert.equal(out.unsureLines, 0);
  assert.deepEqual(out.keptRaw, { negation: 1, missing: 1, number: 1 });
  const marked = applyCorrections(['pulsatila diya tha'], [{ n: 1, text: `Pulsatilla ${UNSURE_MARK} diya tha.` }]);
  assert.equal(marked.unsureLines, 1);
  assert.equal(marked.lines[0].unsure, true);
});

test('the prompt names the spoken language, numbers every line and forbids translation', () => {
  const prompt = buildCorrectionPrompt(['sir dard hai', 'Doctor: kab se?'], 'mr-IN');
  assert.match(prompt, /spoke Marathi\./);
  assert.match(prompt, /\n1: sir dard hai\n2: Doctor: kab se\?$/);
  assert.match(prompt, /NEVER translate/);
  assert.match(prompt, /\[\?\] right after that word/);
  assert.equal(spokenLanguageName('en-IN'), 'Hindi, Marathi and English, often mixed in one sentence');
  assert.equal(spokenLanguageName('en'), 'English');
  assert.equal(spokenLanguageName('hi-IN'), 'Hindi');
  assert.deepEqual(splitLines(' a \n\n b\n'), ['a', 'b']);
});

test('correctTranscript: corrected lines come back in order, the raw text is kept beside them', async () => {
  const { fetchImpl, prompts } = fakeGemini(lines => lines.map((l, i) => ({ n: i + 1, text: l.replace('tendars ke paiches', 'tenderness ke patches').replace(/^./, c => c.toUpperCase()) + '.' })));
  const out = await correctTranscript('mere sir mein tendars ke paiches aa rahe\nneend nahi aati', { apiKey: 'k', language: 'en-IN', fetchImpl });
  assert.equal(out.aiStatus, 'ok');
  assert.equal(out.raw, 'mere sir mein tendars ke paiches aa rahe\nneend nahi aati');
  assert.equal(out.text, 'Mere sir mein tenderness ke patches aa rahe.\nNeend nahi aati.');
  assert.equal(out.changedLines, 2);
  assert.equal(prompts.length, 1);
});

test('correctTranscript: no AI key or a failed AI keeps the raw words and says why', async () => {
  const none = await correctTranscript('sir dard hai', { apiKey: '', fetchImpl: async () => assert.fail('no call without a key') });
  assert.equal(none.aiStatus, 'no-key');
  assert.equal(none.text, 'sir dard hai');
  const { fetchImpl } = fakeGemini(() => 'down');
  const problems = [];
  const down = await correctTranscript('sir dard hai', { apiKey: 'k', fetchImpl, problems, budgetMs: 5000 });
  assert.equal(down.aiStatus, 'failed');
  assert.equal(down.text, 'sir dard hai');
  assert.ok(problems.some(p => /http-503/.test(p)));
  const empty = await correctTranscript('   ', { apiKey: 'k', fetchImpl });
  assert.equal(empty.aiStatus, 'failed');
  assert.equal(empty.text, '');
});

test('correctTranscript: a long talk goes in chunks of 60 lines, numbered from 1 in each; a failed chunk keeps its raw words (partial)', async () => {
  const raw = Array.from({ length: 130 }, (_, i) => `line ${i + 1} dard hai`).join('\n');
  const { fetchImpl, prompts } = fakeGemini((lines, call) => call === 2 ? 'down' : lines.map((l, i) => ({ n: i + 1, text: `${l}.` })));
  const out = await correctTranscript(raw, { apiKey: 'k', fetchImpl, budgetMs: 5000 });
  assert.equal(prompts.length, 3);
  assert.match(prompts[1], /\n1: line 61 dard hai\n/, 'each chunk is numbered from 1');
  assert.equal(out.aiStatus, 'partial');
  const lines = out.text.split('\n');
  assert.equal(lines.length, 130);
  assert.equal(lines[0], 'line 1 dard hai.');
  assert.equal(lines[60], 'line 61 dard hai', 'the failed chunk keeps its raw words');
  assert.equal(lines[129], 'line 130 dard hai.');
});
