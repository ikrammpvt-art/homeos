/**
 * Speech to text with Groq's Whisper large-v3, tuned for Indian consultations (Hindi, Marathi, English, mixed).
 */

import { requireEnv, optionalEnv } from './env.js';
import { segmentsToLines, arabicScriptShare } from './voiceTranscript.js';
import { whisperPrompt } from './voiceVocabulary.js';

// Groq refuses audio files over 25 MB. At the app's 24 kbit/s that is over 2 hours; at a browser's
// default quality it is about 25 minutes, so the limit is checked here with a clear message.
export const GROQ_MAX_AUDIO_BYTES = 25 * 1024 * 1024;

// One attempt may take this long; everything together (retries and the Hindi second pass) stops at the total.
const ATTEMPT_TIMEOUT_MS = 150000;
const TOTAL_BUDGET_MS = 200000;
// A temporary Groq problem (busy, 5xx, network blip) is tried again after these waits.
const RETRY_WAITS_MS = [1000, 3000];
// Whisper writes Hindi speech in Urdu (Arabic) script when it guesses the wrong language.
const ARABIC_SCRIPT_LANGUAGES = new Set(['urdu', 'persian', 'farsi', 'arabic', 'pashto', 'sindhi', 'ur', 'fa', 'ar', 'ps', 'sd']);
const ARABIC_SCRIPT_SHARE_LIMIT = 0.3;

// Languages the app can force, by the code Whisper takes and the name it reports back.
export const WHISPER_LANGUAGES = {
  hi: 'hindi', mr: 'marathi', gu: 'gujarati', bn: 'bengali', pa: 'punjabi', ta: 'tamil',
  te: 'telugu', kn: 'kannada', ml: 'malayalam', ur: 'urdu', en: 'english',
};
// In mixed mode Whisper may guess these by itself; any other guess on a piece is treated as a mistake.
const MIXED_MODE_LANGUAGES = new Set(['english', 'hindi', 'marathi']);
// Whisper's own sign that it is unsure about a stretch of speech (its fallback threshold).
const LOW_CONFIDENCE_LOGPROB = -1;
// A piece Whisper calls English but is this unsure about is usually Hindi or Marathi heard as English
// (Indian accent, English words mixed in); it is written out again in the main Indian language.
const ENGLISH_UNSURE_SHARE = 0.25;
const ENGLISH_LOW_CONFIDENCE = -0.7;
// Languages written in Devanagari get the Devanagari-with-English-words style hint.
const DEVANAGARI_LANGUAGES = new Set(['hi', 'mr']);

/** "hi-IN" -> "hi". Mixed mode ("en-IN", empty) returns null: Whisper detects the language itself. */
export function whisperLanguageFor(language) {
  const code = String(language || '').trim().toLowerCase().split(/[-_]/)[0];
  if (!code || code === 'en') return null;
  return Object.prototype.hasOwnProperty.call(WHISPER_LANGUAGES, code) ? code : null;
}

export class AudioTooLargeError extends Error {
  constructor(bytes) {
    super(`Recording is ${(bytes / 1048576).toFixed(1)} MB; the speech service accepts up to 25 MB.`);
    this.code = 'AUDIO_TOO_LARGE';
  }
}

/** True when Whisper reported an Arabic-script language, or most letters came back in Arabic script. */
export function looksLikeUrdu(reportedLanguage, text) {
  const lang = String(reportedLanguage || '').trim().toLowerCase();
  return ARABIC_SCRIPT_LANGUAGES.has(lang) || arabicScriptShare(text) >= ARABIC_SCRIPT_SHARE_LIMIT;
}

const isTransient = status => status === 429 || status >= 500;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/** One Whisper call, tried again on a busy / 5xx / network failure. Returns the parsed JSON answer. */
async function callWhisper({ audioBlob, ext, apiKey, language, prompt, temperature = 0, fetchImpl, waits, sleepImpl, deadlineAt, retryBusy = true }) {
  let lastError = null;
  for (let attempt = 0; attempt <= waits.length; attempt++) {
    const remaining = deadlineAt - Date.now();
    if (remaining <= 1000) throw lastError || new Error('Groq Whisper did not answer in time');

    const formData = new FormData();
    formData.append('file', audioBlob, `consultation.${ext}`);
    formData.append('model', optionalEnv('GROQ_WHISPER_MODEL') || 'whisper-large-v3');
    formData.append('temperature', String(temperature));
    formData.append('response_format', 'verbose_json');
    if (language) formData.append('language', language);
    if (prompt) formData.append('prompt', prompt);

    // An hour of audio is written out in well under a minute; a hung request must not hold the server.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(ATTEMPT_TIMEOUT_MS, remaining));
    let retry = false;
    try {
      const response = await fetchImpl('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${apiKey}` },
        body: formData,
        signal: controller.signal,
      });
      if (response.ok) return await response.json();
      const errText = (await response.text()).slice(0, 300);
      lastError = new Error(`Groq Whisper API failed (HTTP ${response.status}): ${errText}`);
      lastError.status = response.status;
      const retryAfter = Number(response.headers?.get?.('retry-after'));
      if (Number.isFinite(retryAfter) && retryAfter > 0) lastError.retryAfter = retryAfter;
      retry = isTransient(response.status) && (retryBusy || response.status !== 429);
    } catch (err) {
      // A timeout is not tried again: it would use up the time the AI steps need.
      if (controller.signal.aborted) throw Object.assign(new Error('Groq Whisper did not answer in time'), { status: 504 });
      lastError = new Error(`Groq Whisper request failed: ${err.message}`);
      retry = true;
    } finally {
      clearTimeout(timer);
    }
    if (!retry || attempt >= waits.length) throw lastError;
    console.warn(`[AI Voice Groq] ${lastError.message.slice(0, 120)}; trying again in ${waits[attempt]} ms`);
    await sleepImpl(waits[attempt]);
  }
  throw lastError;
}

/** Average Whisper confidence over the kept speech, weighted by length; -Infinity when nothing was heard. */
function confidence(segments) {
  let sum = 0;
  let weight = 0;
  for (const s of Array.isArray(segments) ? segments : []) {
    const len = String(s?.text || '').trim().length;
    const lp = Number(s?.avg_logprob);
    if (!len || !Number.isFinite(lp)) continue;
    sum += lp * len;
    weight += len;
  }
  return weight ? sum / weight : -Infinity;
}

/** Share (0 to 1) of the written letters that are in lines Whisper was unsure about. */
function unsureShare(lines) {
  let all = 0;
  let unsure = 0;
  for (const l of lines) {
    all += l.text.length;
    if (l.unsure) unsure += l.text.length;
  }
  return all ? unsure / all : 0;
}

function readAnswer(answer, minLogprob) {
  const { lines, dropped, loops } = segmentsToLines(answer.segments, answer.text, { lowConfidence: minLogprob });
  return {
    text: lines.map(l => l.text).join('\n'),
    lines,
    dropped,
    loops,
    confidence: confidence(answer.segments),
    unsureShare: unsureShare(lines),
    language: String(answer.language || ''),
  };
}

/**
 * Speech to text. Returns { text, lines, dropped, detectedLanguage, retriedAsHindi, redo }.
 * "Mixed" must not force 'en' (Whisper would translate Hindi into English), so Whisper first detects the
 * language itself. Hindi and Marathi come back in Devanagari with English words in English letters (see
 * CODE_MIXED_HINT); they are put into English letters later. One second try is allowed, for the first of
 * these that applies (`fallbackLanguage` is the main Indian language of the consultation, Hindi if unknown):
 * - the answer came back in Urdu script (Whisper mistakes Hindi for Urdu): sent again as Hindi;
 * - with `fallbackLanguage`, Whisper guessed a language outside Hindi/Marathi/English: sent again in that language;
 * - Whisper said English but was unsure about much of it: sent again in the Indian language, the surer answer kept;
 * - with `retryLoops`, Whisper looped on a stretch: sent again with a little randomness (its own fallback rule).
 * `remedies` and `context` go into Whisper's prompt (see voiceVocabulary.js). With `retryBusy: false` a 429
 * is passed straight back, for a caller that waits as long as Groq asks.
 */
export async function transcribeAudioDetailed(audioBuffer, mimeType = 'audio/webm', language = null, {
  fetchImpl = fetch,
  waits = RETRY_WAITS_MS,
  sleepImpl = sleep,
  budgetMs = TOTAL_BUDGET_MS,
  remedies = [],
  context = '',
  fallbackLanguage = null,
  retryLoops = false,
  retryBusy = true,
} = {}) {
  if (audioBuffer.length > GROQ_MAX_AUDIO_BYTES) throw new AudioTooLargeError(audioBuffer.length);
  const apiKey = requireEnv('GROQ_API_KEY');

  const cleanMime = (mimeType || 'audio/webm').split(';')[0];
  const ext = cleanMime.includes('wav') ? 'wav' : cleanMime.includes('mp4') ? 'mp4' : (cleanMime.includes('ogg') ? 'ogg' : 'webm');
  const audioBlob = new Blob([audioBuffer], { type: cleanMime });
  const deadlineAt = Date.now() + budgetMs;
  const common = { audioBlob, ext, apiKey, fetchImpl, waits, sleepImpl, deadlineAt, retryBusy };
  const promptFor = lang => whisperPrompt({ remedies, context, withStyleHint: !lang || DEVANAGARI_LANGUAGES.has(lang) }) || null;
  const mainIndian = whisperLanguageFor(fallbackLanguage) || 'hi';

  const forced = whisperLanguageFor(language);
  const first = readAnswer(await callWhisper({ ...common, language: forced, prompt: promptFor(forced) }), LOW_CONFIDENCE_LOGPROB);
  const detectedLanguage = first.language;
  const result = (answer, extra) => ({
    text: answer.text, lines: answer.lines, dropped: answer.dropped,
    detectedLanguage, retriedAsHindi: false, redo: null, ...extra,
  });

  let redo = null;
  if (!forced && looksLikeUrdu(detectedLanguage, first.text)) redo = { why: 'hindi', language: 'hi', prompt: promptFor('hi') };
  else if (!forced && fallbackLanguage && first.text && !MIXED_MODE_LANGUAGES.has(detectedLanguage.toLowerCase())) {
    redo = { why: 'language', language: mainIndian, prompt: promptFor(mainIndian) };
  } else if (!forced && first.text && detectedLanguage.toLowerCase() === 'english'
    && (first.unsureShare >= ENGLISH_UNSURE_SHARE || first.confidence < ENGLISH_LOW_CONFIDENCE)) {
    redo = { why: 'english-unsure', language: mainIndian, prompt: promptFor(mainIndian) };
  } else if (retryLoops && first.loops > 0) redo = { why: 'loops', language: forced, prompt: promptFor(forced), temperature: 0.2 };
  if (!redo) return result(first);

  try {
    const second = readAnswer(await callWhisper({ ...common, language: redo.language, prompt: redo.prompt, temperature: redo.temperature || 0 }), LOW_CONFIDENCE_LOGPROB);
    if (!second.text) return result(first);
    const better = redo.why === 'hindi'
      ? arabicScriptShare(second.text) < arabicScriptShare(first.text)
      : redo.why === 'loops'
        ? second.loops < first.loops || (second.loops === first.loops && second.confidence > first.confidence)
        : redo.why === 'english-unsure'
          ? second.confidence > first.confidence
          : second.confidence >= first.confidence || hasForeignScript(first.text);
    if (better) return result(second, { retriedAsHindi: redo.why === 'hindi', redo: redo.why });
  } catch (err) {
    if (err.status === 429) throw err;
    console.warn(`[AI Voice Groq] second try (${redo.why}) failed (${err.message.slice(0, 120)}); keeping the first answer`);
  }
  return result(first);
}

// Letters outside Latin, Devanagari and Arabic script: Whisper wrote a language nobody in the room speaks.
function hasForeignScript(text) {
  const letters = String(text || '').match(/\p{L}/gu) || [];
  if (!letters.length) return false;
  const odd = letters.filter(ch => !/[\p{Script=Latin}\p{Script=Devanagari}\p{Script=Arabic}]/u.test(ch)).length;
  return odd / letters.length > 0.3;
}

/** Same as transcribeAudioDetailed, text only. */
export async function transcribeAudioWithGroq(audioBuffer, mimeType = 'audio/webm', language = null, options = {}) {
  return (await transcribeAudioDetailed(audioBuffer, mimeType, language, options)).text;
}
