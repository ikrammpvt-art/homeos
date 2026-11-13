// Live check of the AI voice chain with the real Groq and Gemini keys.
// Run it in YOUR OWN Cloud Shell (the keys stay there), from the project folder:
//
//   export GEMINI_API_KEY="$(gcloud secrets versions access latest --secret=GEMINI_API_KEY)"
//   export GROQ_API_KEY="$(gcloud secrets versions access latest --secret=GROQ_API_KEY)"
//   export LEMONFOX_API_KEY="$(gcloud secrets versions access latest --secret=LEMONFOX_API_KEY)"   # the backup, optional
//   node scripts/voice-live-check.mjs                    # text only: Gemini steps on a sample consultation
//   node scripts/voice-live-check.mjs my-recording.webm  # also sends your own audio file through Groq
//
// Nothing is saved anywhere and no key is printed. Use a test recording, not a real patient.
import fs from 'node:fs';
import path from 'node:path';
import { geminiModels } from '../server/geminiModels.js';
import { arabicScriptShare, buildFullTranscript, buildNumberedTranscript, countWords, hasNonLatinLetters, isMeaningfulTranscript } from '../server/voiceTranscript.js';
import { analyzeVoiceWithGemini } from '../server/aiVoiceSynthesizer.js';
import { transcribeAudioDetailed } from '../server/groqWhisperService.js';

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
  line('2. Whisper (Groq, Lemonfox as backup): speech to text');
  if (!process.env.GROQ_API_KEY && !process.env.LEMONFOX_API_KEY) { fail('neither GROQ_API_KEY nor LEMONFOX_API_KEY is set'); process.exit(1); }
  const audio = fs.readFileSync(audioPath);
  const ext = path.extname(audioPath).toLowerCase();
  const mime = ext === '.mp4' || ext === '.m4a' ? 'audio/mp4' : ext === '.ogg' ? 'audio/ogg' : ext === '.wav' ? 'audio/wav' : 'audio/webm';
  const started = Date.now();
  // Same call the app makes in "English (India / Hinglish)" mode. Use a short HINDI test recording to prove the Urdu fix.
  const heard = await transcribeAudioDetailed(audio, mime, 'en-IN');
  transcript = heard.text;
  console.log(`${(audio.length / 1048576).toFixed(1)} MB written out in ${((Date.now() - started) / 1000).toFixed(1)} s, ${transcript.length} characters:`);
  console.log(`Written out by: ${heard.service}; language Whisper reported: ${heard.detectedLanguage || '(none)'}; sent again as Hindi: ${heard.retriedAsHindi ? 'yes' : 'no'}`);
  console.log(transcript);
  if (!isMeaningfulTranscript(transcript)) fail('no speech found in the file');
  const urduShare = arabicScriptShare(transcript);
  console.log(`Urdu-script share of the letters: ${(urduShare * 100).toFixed(0)}%`);
  if (urduShare >= 0.3) fail('the speech still came back in Urdu script even after the Hindi second pass: send this output to the developer');
} else {
  line('2. Groq skipped (no audio file given); using the built-in sample text');
  console.log(transcript);
}

// Both ways of labelling the same text, so the doctor can compare them (VOICE_LABEL_MODE in the app).
const timed = async (label, fn) => {
  const t = Date.now();
  const out = await fn();
  console.log(`${label} finished in ${((Date.now() - t) / 1000).toFixed(1)} s`);
  return out;
};
const seconds = ms => `${(ms / 1000).toFixed(1)} s`;

line('3a. Full Transcript, "numbered" way (the app default: the words stay Whisper\'s own)');
const full = await timed('Numbered', () => buildNumberedTranscript(transcript, { apiKey: process.env.GEMINI_API_KEY }));
console.log(`Speaker labels: ${full.speakerLabels}; lines without a label: ${full.unlabelledLines ?? 0}; lines put into English letters: ${full.romanised ?? 0}`);
console.log(`Words: Whisper ${countWords(transcript)}, transcript ${countWords(full.text)}`);
console.log(full.text);
if (full.speakerLabels !== 'all') fail(`speaker labels are "${full.speakerLabels}" (see the [Voice speakers] lines above for why)`);
if (hasNonLatinLetters(full.text)) fail('some text is still not in English letters');

line('3b. Full Transcript, old "rewrite" way (for comparison only)');
const old = await timed('Rewrite', () => buildFullTranscript(transcript, { apiKey: process.env.GEMINI_API_KEY }));
console.log(`Speaker labels: ${old.speakerLabels}; words: ${countWords(old.text)}`);
console.log(old.text);

line('4. Case analysis on the numbered transcript (as in the app)');
const analysisStarted = Date.now();
const result = await analyzeVoiceWithGemini(null, full.text, process.env.GEMINI_API_KEY);
console.log(`Analysis finished in ${seconds(Date.now() - analysisStarted)}`);

line('4. Case Synthesis & Miasmatic Totality (what Apply Fill writes)');
console.log(`Answered by: ${result.aiModelUsed}`);
console.log(result.caseSynthesis || '(empty)');
if (!result.caseSynthesis) fail('no case synthesis: Gemini did not give a usable answer (see the [Voice analysis] lines above)');

line(process.exitCode ? 'Result: something failed, see FAIL lines' : 'Result: all steps worked');
