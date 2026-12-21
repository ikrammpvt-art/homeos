// Live check of speech-to-text with the real OpenAI key, through the same server code the
// /api/ai-voice/chunk route uses. Run it in YOUR OWN Cloud Shell (the key stays there), from the project folder:
//
//   export OPENAI_API_KEY="$(gcloud secrets versions access latest --secret=OPENAI_API_KEY)"
//   node scripts/voice-openai-check.mjs test.wav                  # Mixed (Hindi + English) default
//   node scripts/voice-openai-check.mjs test.mp3 mr-IN            # tell it the spoken language
//   node scripts/voice-openai-check.mjs test.wav auto             # no language hint
//
// Keep test files under about 28 s and under 6 MB; the app sends pieces of 18-28 s, cut at a pause.
// Nothing is saved anywhere and no key is printed. Use a test recording, not a real patient.
import fs from 'node:fs';
import path from 'node:path';
import { transcribeChunk } from '../server/voiceChunkApi.js';
import { speechServicesSet } from '../server/openaiSpeech.js';

const args = process.argv.slice(2);
const file = args.find(a => !a.startsWith('-') && !/^(auto|[a-z]{2}(-[A-Z]{2})?)$/i.test(a));
const language = args.find(a => /^auto$|^[a-z]{2}(-[A-Z]{2})?$/i.test(a)) || 'en-IN';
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

console.log(`OpenAI key: ${speechServicesSet().openai ? 'set' : 'NOT set'} (yes/no only)`);
const started = Date.now();
const r = await transcribeChunk({ audioBase64: audio.toString('base64'), mimeType, index: 0, language });
const ms = Date.now() - started;
if (r.status !== 200) {
  fail(`writing out failed: HTTP ${r.status} ${r.payload.error}${r.payload.notSetUp ? ' (set OPENAI_API_KEY on the server)' : ''}`);
} else {
  const text = r.payload.lines.map(l => l.text).join('\n');
  console.log(`${(audio.length / 1048576).toFixed(2)} MB written out in ${seconds(ms)} by ${r.payload.engine} (language ${r.payload.language}):\n${text || '(no speech)'}`);
  if (!text.trim()) fail('no words came back; check the recording and the language');
}
console.log(process.exitCode ? '\nThe check FAILED (see above).' : '\nAll checks passed.');
