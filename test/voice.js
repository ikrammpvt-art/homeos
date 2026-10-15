import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { transcribeVoiceAudio, retainedVoiceTranscript, romanizeVoiceTranscript } from '../server/voiceIntakeService.js';
import { analyzeVoiceWithGemini } from '../server/aiVoiceSynthesizer.js';

const originalFetch = globalThis.fetch;
const originalGemini = process.env.GEMINI_API_KEY;
const originalGroq = process.env.GROQ_API_KEY;
let passed = 0;
const check = async (name, test) => { await test(); passed++; console.log(`  PASS: ${name}`); };
const response = data => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
const audioResponse = (segments, finishReason = 'STOP') => response({ candidates: [{ finishReason, content: { parts: [{ text: JSON.stringify({ segments }) }] } }] });
const audio = Buffer.from('synthetic-audio-fixture');
try {
  process.env.GEMINI_API_KEY = 'synthetic-key';
  process.env.GROQ_API_KEY = 'synthetic-groq-key';
  await check('Voice speaker turns preserve order, spoken language and patient negation', async () => {
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      assert.ok(body.contents[0].parts[1].inlineData.data);
      assert.ok(body.contents[0].parts[0].text.includes('Do not assume the first speaker'));
      assert.ok(body.contents[0].parts[0].text.includes('using Latin/Roman letters only'));
      assert.ok(body.contents[0].parts[0].text.includes('Recognize English words directly from the AUDIO'));
      return audioResponse([{ speaker: 'A', role: 'Patient', text: 'मुझे बुखार नहीं है।' }, { speaker: 'B', role: 'Doctor', text: 'Where is the pain?' }, { speaker: 'C', role: 'Unclear', text: 'Someone else speaking.' }]);
    };
    const result = await transcribeVoiceAudio(audio, 'audio/webm;codecs=opus', 'hi-IN');
    assert.equal(result.transcript, 'Patient A: मुझे बुखार नहीं है।\n\nDoctor B: Where is the pain?\n\nUnknown C: Someone else speaking.');
    assert.equal(result.speakerSegments.length, 3);
  });
  await check('Roman script conversion preserves labels and rejects failed or incomplete replacements', async () => {
    const original = 'Patient A: मुझे फीवर नहीं है।';
    const converted = 'Patient A: Mujhe fever nahi hai.';
    const conversionResponse = (text, finishReason = 'STOP') => response({ candidates: [{ finishReason, content: { parts: [{ text: JSON.stringify({ transcript: text }) }] } }] });
    globalThis.fetch = async (url, init) => {
      const prompt = JSON.parse(init.body).contents[0].parts[0].text;
      assert.match(prompt, /standard English spelling/);
      assert.match(prompt, /negation/);
      return conversionResponse(converted);
    };
    assert.equal(await romanizeVoiceTranscript(original), converted);
    globalThis.fetch = async () => { throw new Error('Already Roman text must not call a provider'); };
    assert.equal(await romanizeVoiceTranscript(converted), converted);
    globalThis.fetch = async () => conversionResponse('Doctor B: Fever.');
    await assert.rejects(romanizeVoiceTranscript(original), /changed speaker labels/);
    globalThis.fetch = async () => conversionResponse('Patient A: Partial', 'MAX_TOKENS');
    await assert.rejects(romanizeVoiceTranscript(original), /incomplete/);
    globalThis.fetch = async () => conversionResponse(original);
    await assert.rejects(romanizeVoiceTranscript(original), /invalid text/);
    globalThis.fetch = async () => new Response('', { status: 503 });
    await assert.rejects(romanizeVoiceTranscript(original), /original transcript is unchanged/);
  });
  await check('Silent and truncated speaker responses never become successful empty results', async () => {
    globalThis.fetch = async () => audioResponse([]);
    await assert.rejects(transcribeVoiceAudio(audio, 'audio/webm', 'en-IN'), /No intelligible speech/);
    globalThis.fetch = async () => audioResponse([{ speaker: 'A', role: 'Patient', text: 'Partial' }], 'MAX_TOKENS');
    await assert.rejects(transcribeVoiceAudio(audio, 'audio/webm', 'en-IN'), /incomplete/);
  });
  await check('Groq fallback requires vendor permission and reports missing speaker labels', async () => {
    let calls = 0;
    globalThis.fetch = async url => {
      calls++;
      return String(url).includes('groq.com') ? response({ text: 'No fever.' }) : new Response('', { status: 503 });
    };
    await assert.rejects(transcribeVoiceAudio(audio, 'audio/webm', 'en-IN', false), /HTTP 503/);
    assert.equal(calls, 1);
    const result = await transcribeVoiceAudio(audio, 'audio/webm', 'en-IN', true);
    assert.equal(result.transcript, 'No fever.');
    assert.deepEqual(result.speakerSegments, []);
    assert.match(result.warning, /Speaker labels are unavailable/);
  });
  await check('Invalid audio is rejected before any provider request', async () => {
    globalThis.fetch = async () => { throw new Error('Provider must not be called'); };
    await assert.rejects(transcribeVoiceAudio(Buffer.alloc(0), 'audio/webm'), /empty/);
    await assert.rejects(transcribeVoiceAudio(Buffer.alloc(14 * 1024 * 1024 + 1), 'audio/webm'), /upload limit/);
    await assert.rejects(transcribeVoiceAudio(audio, 'text/plain'), /unsupported/);
  });
  await check('Analysis failure retains the entire transcript with no invented clinical fields', async () => {
    const text = 'Patient B: No fever.\n'.repeat(2000);
    globalThis.fetch = async () => new Response('', { status: 503 });
    const result = await analyzeVoiceWithGemini(null, text, 'synthetic-key');
    assert.equal(result.rawTranscript, text);
    assert.deepEqual(result.topRemedies, []);
    assert.ok(Object.values(result.caseHistory).every(value => value === ''));
    assert.equal(retainedVoiceTranscript(text).rawTranscript.length, text.length);
  });
  await check('Successful analysis leaves unmentioned findings empty and creates no fake rubrics', async () => {
    globalThis.fetch = async () => response({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ chiefComplaints: { sensation: 'Headache' }, rubricQueries: [{ q: 'pain*', chapter: 'Head' }] }) }] } }] });
    const result = await analyzeVoiceWithGemini(null, 'Patient B: Headache.', 'synthetic-key');
    assert.equal(result.chiefComplaints.sensation, 'Headache');
    assert.ok(Object.values(result.physicalGenerals).every(value => value === ''));
    assert.ok(Object.values(result.caseHistory).every(value => value === ''));
    assert.deepEqual(result.extractedRubrics, []);
  });
  await check('Voice client surfaces permission errors and rejects an empty successful response', async () => {
    const source = readFileSync(new URL('../src/services/hindiCaseSynthesizer.ts', import.meta.url), 'utf8')
      .replace("import { apiFetch } from './apiClient';", 'const apiFetch = (...args) => globalThis.fetch(...args);');
    const code = stripTypeScriptTypes(source);
    const client = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
    globalThis.fetch = async () => new Response(JSON.stringify({ error: 'Record patient AI permission.' }), { status: 403 });
    await assert.rejects(client.checkVoiceReadiness('synthetic-patient'), /Record patient AI permission/);
    globalThis.fetch = async () => response({ success: true, result: retainedVoiceTranscript('') });
    await assert.rejects(client.analyzeVoiceRecording({}, 'synthetic-patient', new AbortController().signal), /No speech/);
  });
  console.log(`Voice intake regressions: ${passed} passed.`);
} finally {
  globalThis.fetch = originalFetch;
  if (originalGemini === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = originalGemini;
  if (originalGroq === undefined) delete process.env.GROQ_API_KEY; else process.env.GROQ_API_KEY = originalGroq;
}
