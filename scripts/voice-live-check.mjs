// Live check of the AI voice chain with the real Groq and Gemini keys.
// Run it in YOUR OWN Cloud Shell (the keys stay there), from the project folder:
//
//   export GEMINI_API_KEY="$(gcloud secrets versions access latest --secret=GEMINI_API_KEY)"
//   export GROQ_API_KEY="$(gcloud secrets versions access latest --secret=GROQ_API_KEY)"
//   node scripts/voice-live-check.mjs                    # text only: Gemini steps on a sample consultation
//   node scripts/voice-live-check.mjs my-recording.webm  # also sends your own audio file through Groq
//
// Nothing is saved anywhere and no key is printed. Use a test recording, not a real patient.
import fs from 'node:fs';
import path from 'node:path';
import { geminiModels } from '../server/geminiModels.js';
import { buildFullTranscript, hasNonLatinLetters, isMeaningfulTranscript } from '../server/voiceTranscript.js';
import { analyzeVoiceWithGemini } from '../server/aiVoiceSynthesizer.js';
import { transcribeAudioWithGroq } from '../server/groqWhisperService.js';

// A made-up consultation as Whisper often returns it: mixed Devanagari and English, no speaker labels.
const SAMPLE = [
  'नमस्ते, बताइए क्या तकलीफ है?',
  'डॉक्टर साहब, दो हफ्ते से सर में दर्द है, धूप में ज्यादा होता है।',
  'दर्द कहाँ होता है, आगे या पीछे?',
  'माथे में, right side ज्यादा। ठंडा पानी डालने से थोड़ा आराम मिलता है।',
  'नींद कैसी है?',
  'रात को नींद नहीं आती, office का बहुत tension है।',
  'इनको गुस्सा भी जल्दी आता है, छोटी बात पर चिल्लाते हैं।',
  'प्यास कैसी है, पानी कितना पीते हो?',
  'बहुत प्यास लगती है, ठंडा पानी चाहिए। मीठा बहुत पसंद है।',
].join('\n');

const line = t => console.log(`\n=== ${t} ===`);
const fail = msg => { console.log(`\nFAIL: ${msg}`); process.exitCode = 1; };

if (!process.env.GEMINI_API_KEY) {
  console.log('GEMINI_API_KEY is not set. See the commands at the top of this file.');
  process.exit(1);
}

line('1. Gemini models this key can use (best first)');
const models = await geminiModels({ apiKey: process.env.GEMINI_API_KEY });
for (const m of models) console.log(`- ${m.name} (answers up to ${m.outputTokenLimit} tokens)`);

let transcript = SAMPLE;
const audioPath = process.argv[2];
if (audioPath) {
  line('2. Groq Whisper: speech to text');
  if (!process.env.GROQ_API_KEY) { fail('GROQ_API_KEY is not set'); process.exit(1); }
  const audio = fs.readFileSync(audioPath);
  const ext = path.extname(audioPath).toLowerCase();
  const mime = ext === '.mp4' || ext === '.m4a' ? 'audio/mp4' : ext === '.ogg' ? 'audio/ogg' : ext === '.wav' ? 'audio/wav' : 'audio/webm';
  const started = Date.now();
  transcript = await transcribeAudioWithGroq(audio, mime, 'en-IN');
  console.log(`${(audio.length / 1048576).toFixed(1)} MB written out in ${((Date.now() - started) / 1000).toFixed(1)} s, ${transcript.length} characters:`);
  console.log(transcript);
  if (!isMeaningfulTranscript(transcript)) fail('no speech found in the file');
} else {
  line('2. Groq skipped (no audio file given); using the built-in sample text');
  console.log(transcript);
}

line('3 + 4. Full Transcript and case analysis (run side by side, as in the app)');
const started = Date.now();
const [full, result] = await Promise.all([
  buildFullTranscript(transcript, { apiKey: process.env.GEMINI_API_KEY }),
  analyzeVoiceWithGemini(null, transcript, process.env.GEMINI_API_KEY),
]);
console.log(`Both finished in ${((Date.now() - started) / 1000).toFixed(1)} s`);

line('3. Full Transcript');
console.log(`Speaker labels: ${full.speakerLabels}`);
console.log(full.text);
if (full.speakerLabels !== 'all') fail(`speaker labels are "${full.speakerLabels}" (see the [Voice transcript] lines above for why)`);
if (hasNonLatinLetters(full.text)) fail('some text is still not in English letters');

line('4. Case Synthesis & Miasmatic Totality (what Apply Fill writes)');
console.log(`Answered by: ${result.aiModelUsed}`);
console.log(result.caseSynthesis || '(empty)');
if (!result.caseSynthesis) fail('no case synthesis: Gemini did not give a usable answer (see the [Voice analysis] lines above)');

line(process.exitCode ? 'Result: something failed, see FAIL lines' : 'Result: all steps worked');
