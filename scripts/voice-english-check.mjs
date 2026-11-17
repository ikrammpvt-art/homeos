// Live check of the voice chain with the real keys, through the same server code the /api/ai-voice/chunk route
// runs. Default: Lemonfox word for word (Hindi comes back in Devanagari; the browser puts it into English letters,
// then the correction stage fixes spelling). With VOICE_TRANSCRIBER=english: Lemonfox's English translation, told
// the spoken language. With VOICE_TRANSCRIBER=gemini: the Step 180 English way. Run it in YOUR OWN Cloud Shell (the keys stay there), from the project folder:
//
//   export GEMINI_API_KEY="$(gcloud secrets versions access latest --secret=GEMINI_API_KEY)"
//   export LEMONFOX_API_KEY="$(gcloud secrets versions access latest --secret=LEMONFOX_API_KEY)"   # backup, optional
//   node scripts/voice-english-check.mjs test.mp3            # write it out, then the case analysis
//   node scripts/voice-english-check.mjs test.mp3 --backup   # Gemini way only: also the Lemonfox English backup
// Keep test files under about 16 s: the app sends pieces of 10-16 s (longer ones lose their last words).
//   node scripts/voice-english-check.mjs test.mp3 hi-IN      # tell it the main spoken language
//
// Nothing is saved anywhere and no key is printed. Use a test recording, not a real patient.
import fs from 'node:fs';
import path from 'node:path';
import { transcribeChunk } from '../server/voiceChunkApi.js';
import { buildTranscript } from '../server/voiceTranscript.js';
import { analyzeVoiceWithGemini } from '../server/aiVoiceSynthesizer.js';
import { checkGeminiKey, geminiApiKey } from '../server/geminiModels.js';

const args = process.argv.slice(2);
const file = args.find(a => !a.startsWith('-') && !/^[a-z]{2}-IN$/.test(a));
const language = args.find(a => /^[a-z]{2}-IN$/.test(a)) || 'en-IN';
const backup = args.includes('--backup');
const line = t => console.log(`\n=== ${t} ===`);
const seconds = ms => `${(ms / 1000).toFixed(1)} s`;
const fail = msg => { console.log(`\nFAIL: ${msg}`); process.exitCode = 1; };

if (!file || !fs.existsSync(file)) {
  console.log('Give a test audio file (mp3, wav, ogg, webm, m4a). See the commands at the top of this file.');
  process.exit(1);
}
const MIME = { '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.webm': 'audio/webm', '.m4a': 'audio/mp4', '.mp4': 'audio/mp4' };
const mimeType = MIME[path.extname(file).toLowerCase()] || 'audio/webm';
const audio = fs.readFileSync(file);
if (audio.length > 6 * 1024 * 1024) { console.log('The file is over 6 MB; the app sends pieces of about a minute. Use a shorter test file.'); process.exit(1); }

line('1. Keys (yes/no only)');
console.log(`Gemini: ${geminiApiKey() ? 'set' : 'NOT set'}, Lemonfox: ${process.env.LEMONFOX_API_KEY ? 'set' : 'not set'}`);
const keyCheck = await checkGeminiKey();
console.log(`Google says about the Gemini key: ${keyCheck.ok ? 'accepted' : `REFUSED (HTTP ${keyCheck.status} ${keyCheck.reason})`}`);
if (!keyCheck.ok) console.log('(The Gemini key is only needed for the case analysis and the Gemini way.)');

const writeOut = async () => {
  const started = Date.now();
  const r = await transcribeChunk({ audioBase64: audio.toString('base64'), mimeType, index: 0, language });
  const ms = Date.now() - started;
  if (r.status !== 200) { fail(`writing out failed: HTTP ${r.status} ${r.payload.error}`); return null; }
  const text = r.payload.lines.map(l => `${l.text}${l.unsure ? ' (?)' : ''}`).join('\n');
  console.log(`${(audio.length / 1048576).toFixed(2)} MB written out in ${seconds(ms)} by ${r.payload.engine}:\n${text || '(no speech)'}`);
  if (/\p{Script=Arabic}/u.test(text)) fail('the text has Urdu script');
  if (/\[unclear\]/.test(text)) console.log('Note: [unclear] marks a word Whisper wrote in a foreign script.');
  return text;
};

const ways = { gemini: 'Gemini (English)', english: 'Lemonfox (English translation)' };
line(`2. Writing out with ${ways[process.env.VOICE_TRANSCRIBER] || 'Lemonfox (word for word)'} (spoken language: ${language === 'en-IN' ? 'mixed' : language})`);
const text = await writeOut();

if (backup && process.env.VOICE_TRANSCRIBER === 'gemini') {
  line('3. Backup: Lemonfox English translation (Gemini switched off for this step)');
  const key = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  await writeOut();
  process.env.GEMINI_API_KEY = key;
}

if (text) {
  line('4. Case analysis (the step after "Reading the case")');
  let started = Date.now();
  const full = await buildTranscript(text, {});
  const labelMs = Date.now() - started;
  started = Date.now();
  const result = await analyzeVoiceWithGemini(null, full.text, geminiApiKey(), { budgetMs: 120000 });
  const analysisMs = Date.now() - started;
  console.log(`Speaker step: ${seconds(labelMs)} (labels: ${full.speakerLabels}). Analysis: ${seconds(analysisMs)} by ${result.aiModelUsed}.`);
  console.log(`Case synthesis starts: ${String(result.caseSynthesis || '(empty)').slice(0, 300)}`);
  if (/offline/i.test(String(result.aiModelUsed))) {
    if (geminiApiKey()) fail('the AI analysis did not run (Gemini key set but no answer; see the [Voice analysis] lines)');
    else console.log('No Gemini key: the case analysis used simple keyword matching. The transcript does not need Gemini.');
  }
}
console.log(process.exitCode ? '\nSome checks FAILED (see above).' : '\nAll checks passed.');
