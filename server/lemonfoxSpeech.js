/**
 * Speech to text with Lemonfox (Whisper large-v3, paid per minute).
 * - transcribeWithLemonfox: writes down what was said, word for word, in the language spoken (the app's
 *   transcriber since Step 195, VOICE_TRANSCRIBER default). Hindi and Marathi come back in Devanagari with
 *   English words mostly in English letters; the browser then puts the Devanagari into English letters
 *   (transliteration.ts). Nothing is translated.
 * - translateAudioToEnglish: Whisper's own English translation of the speech (VOICE_TRANSCRIBER=english, and
 *   the backup of the Gemini English way). It is told the spoken language, so Hindi is never taken for Urdu.
 * - "auto" (the voice window's last choice) tells Whisper no language at all: it guesses each piece itself.
 *   Urdu script from a wrong guess is asked again as Hindi, and no word is marked [unclear] for its script.
 * Groq is not used (owner, Step 185: its free limit kept running out); a GROQ_API_KEY is ignored.
 * LEMONFOX_REGION=eu sends the audio to Lemonfox's EU servers instead (same key, about the same speed).
 */

import { requireEnv, optionalEnv } from './env.js';
import { segmentsToLines } from './voiceTranscript.js';

// What the app's language list sends -> the language Whisper is told. Mixed ("en-IN" or empty) is told Hindi:
// left to guess, Whisper often hears Hindi as Urdu and writes Urdu script; told Hindi, it writes Devanagari
// and still writes English words it hears in English letters (tested on Lemonfox, Step 186).
const WHISPER_LANGUAGES = new Set(['hi', 'mr', 'gu', 'bn', 'pa', 'ur', 'ta', 'te', 'kn', 'ml']);

/** "mr-IN" -> "mr"; "en" (English only) -> "en"; mixed ("en-IN") or unknown -> "hi". */
export function lemonfoxLanguageFor(language) {
  const value = String(language || '').trim().toLowerCase();
  if (value === 'en') return 'en';
  const code = value.split(/[-_]/)[0];
  return WHISPER_LANGUAGES.has(code) ? code : 'hi';
}

/** "auto": tell Whisper no language and let it guess each piece (the voice window's last choice). */
export function isAutoLanguage(language) {
  return String(language || '').trim().toLowerCase() === 'auto';
}

// Told "Hindi", Whisper sometimes writes an English sentence in Devanagari ("हेलो, प्लीज सेट. तल मैं, क्या है द
// प्रॉब्लम?" for "Hello, please sit. Tell me, what is the problem?"). A stretch with English small words written
// in Devanagari is a suspect; loanwords Hindi speakers use (problem, pain, time) are not counted. A suspect is
// sent again with no language, and only if Whisper then hears English is its English text used, so a Hinglish
// sentence is never changed.
const ENGLISH_SMALL_WORDS = new Set([
  'द', 'दि', 'व्हाट', 'व्हॉट', 'हाउ', 'व्हेन', 'व्हेयर', 'व्हाई', 'व्हिच', 'योर', 'यू', 'एंड', 'प्लीज', 'टेल', 'ओके', 'विद',
  'डू', 'डिड', 'डोंट', 'हैव', 'हैज', 'दैट', 'दिस', 'दीज', 'दोज', 'देयर', 'नॉट', 'कैन', 'विल', 'शुड', 'कुड', 'वुड',
  'फ्रॉम', 'फॉर', 'एनी', 'इज', 'वाज', 'वॉज', 'आर', 'वी', 'इट', 'इफ', 'टू', 'ऑफ', 'ऑन', 'एट', 'सिंस', 'हेलो', 'हैलो',
  'थैंक', 'थैंक्यू', 'गुड', 'मॉर्निंग', 'ईवनिंग', 'सिट', 'टेक', 'गिव', 'लेट', 'आई\'म', 'यस', 'प्लीज़',
]);
// "मी" is English "me" in Hindi speech but Marathi for "I", so it counts only when the language is Hindi.
const HINDI_ONLY_SMALL_WORDS = new Set(['मी']);
const MAX_ENGLISH_REDO = 4;

/** True when a Devanagari stretch has at least 2 English small words, a fifth of its words or more. */
export function mayBeEnglishInDevanagari(text, language = 'hi') {
  const words = String(text || '').replace(/\u093C/g, '').split(/\s+/).map(w => w.replace(/[^\p{L}\p{M}']/gu, '')).filter(Boolean);
  if (!words.length || !words.some(w => /\p{Script=Devanagari}/u.test(w))) return false;
  const hits = words.filter(w => ENGLISH_SMALL_WORDS.has(w) || (language === 'hi' && HINDI_ONLY_SMALL_WORDS.has(w))).length;
  return hits >= 2 && hits / words.length >= 0.2;
}

/**
 * The part of a 16-bit PCM WAV between two times, as a new WAV (the browser sends its pieces this way).
 * Returns null for any other format.
 */
export function sliceWav(buffer, startSec, endSec) {
  if (buffer.length < 44 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') return null;
  let fmt = null;
  let data = null;
  for (let at = 12; at + 8 <= buffer.length;) {
    const id = buffer.toString('ascii', at, at + 4);
    const size = buffer.readUInt32LE(at + 4);
    if (id === 'fmt ') fmt = { format: buffer.readUInt16LE(at + 8), channels: buffer.readUInt16LE(at + 10), rate: buffer.readUInt32LE(at + 12), bits: buffer.readUInt16LE(at + 22) };
    if (id === 'data') { data = { start: at + 8, size: Math.min(size, buffer.length - at - 8) }; break; }
    at += 8 + size + (size % 2);
  }
  if (!fmt || !data || fmt.format !== 1 || fmt.bits !== 16) return null;
  const frame = fmt.channels * 2;
  const from = Math.max(0, Math.floor(startSec * fmt.rate)) * frame;
  const to = Math.min(data.size - (data.size % frame), Math.ceil(endSec * fmt.rate) * frame);
  if (to - from < fmt.rate * frame * 0.3) return null;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + (to - from), 4);
  header.write('WAVEfmt ', 8, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(fmt.channels, 22);
  header.writeUInt32LE(fmt.rate, 24);
  header.writeUInt32LE(fmt.rate * frame, 28);
  header.writeUInt16LE(frame, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(to - from, 40);
  return Buffer.concat([header, buffer.subarray(data.start + from, data.start + to)]);
}

// Scripts each language may be written in (besides English letters). Whisper sometimes writes a word in a
// script nobody in the room uses (Korean for "stress" was seen in a test); such a word becomes [unclear].
const LANGUAGE_SCRIPTS = {
  hi: ['Devanagari'], mr: ['Devanagari'], gu: ['Gujarati', 'Devanagari'], bn: ['Bengali', 'Devanagari'],
  pa: ['Gurmukhi', 'Devanagari'], ur: ['Arabic', 'Devanagari'], ta: ['Tamil', 'Devanagari'], te: ['Telugu', 'Devanagari'],
  kn: ['Kannada', 'Devanagari'], ml: ['Malayalam', 'Devanagari'],
};

// Whisper sometimes slips into Russian letters halfway through a word ("इकрам" for Ikram); they are swapped
// for the English letters of the same sound, so the word survives.
const CYRILLIC = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm',
  н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

/**
 * Replaces words written in a script that does not belong to `language` with "[unclear]" (Russian letters are
 * first swapped for English ones). Returns { text, replaced } (replaced = number of words made "[unclear]").
 * With no language (auto-detect), no script is foreign: only the Russian-letter slip is repaired.
 */
export function clearForeignScript(text, language = 'hi') {
  let replaced = 0;
  const latinised = String(text || '').replace(/\p{Script=Cyrillic}/gu, ch => {
    const latin = CYRILLIC[ch.toLowerCase()] ?? '';
    return ch === ch.toLowerCase() ? latin : latin.charAt(0).toUpperCase() + latin.slice(1);
  });
  if (!language) return { text: latinised, replaced: 0 };
  const scripts = ['Latin', ...(LANGUAGE_SCRIPTS[language] || ['Devanagari'])];
  const allowed = new RegExp(`^[${scripts.map(s => `\\p{Script=${s}}`).join('')}\\p{M}]$`, 'u');
  const out = latinised.replace(/\S+/g, word => {
    const letters = word.match(/\p{L}/gu) || [];
    if (letters.every(ch => allowed.test(ch))) return word;
    replaced++;
    const trail = word.match(/[.,!?;:।]+$/)?.[0] || '';
    return `[unclear]${trail}`;
  });
  return { text: out, replaced };
}

// Checked before upload with a clear message. The app's pieces are at most 6 MB.
export const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

const KEY_NAME = 'LEMONFOX_API_KEY';
const ADDRESS = { default: 'https://api.lemonfox.ai/v1/audio/transcriptions', eu: 'https://eu-api.lemonfox.ai/v1/audio/transcriptions' };
/** Lemonfox's address: its EU servers when LEMONFOX_REGION=eu, otherwise the usual one. */
export function lemonfoxAddress(env = process.env) {
  return String(env.LEMONFOX_REGION || '').trim().toLowerCase() === 'eu' ? ADDRESS.eu : ADDRESS.default;
}
// One attempt may take this long; everything together (retries included) stops at the total.
const ATTEMPT_TIMEOUT_MS = 150000;
const TOTAL_BUDGET_MS = 200000;
// A temporary problem (busy, 5xx, network blip) is tried again after these waits.
const RETRY_WAITS_MS = [1000, 3000];
// Whisper's own sign that it is unsure about a stretch of speech. Lemonfox always reports 0, so in practice never.
const LOW_CONFIDENCE_LOGPROB = -1;

const apiKey = () => optionalEnv(KEY_NAME).trim();
const isTransient = status => status === 429 || status >= 500;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Whether the speech backup has a key: { lemonfox } as yes/no, never the key. */
export function speechServicesSet() {
  return { lemonfox: !!apiKey() };
}

export class AudioTooLargeError extends Error {
  constructor(bytes) {
    super(`Recording is ${(bytes / 1048576).toFixed(1)} MB; the speech service accepts up to 25 MB.`);
    this.code = 'AUDIO_TOO_LARGE';
  }
}

/**
 * Word for word in the spoken language. Returns { text, lines, dropped, service, language, unclearWords, englishRedone }.
 * Lines with a word in a foreign script are marked unsure (shown with "(?)"). An English sentence Whisper
 * wrote in Devanagari is asked again as English (at most MAX_ENGLISH_REDO per piece, WAV pieces only).
 * "auto" sends no language: Whisper guesses, an Urdu guess is asked again as Hindi, and nothing is marked
 * [unclear] for its script.
 * Pieces are cut at a pause between 18 and 28 s: Whisper writes at most 224 tokens per 30 s window, and a
 * piece longer than that loses its last words where the windows meet.
 */
export async function transcribeWithLemonfox(audioBuffer, mimeType = 'audio/webm', { language = '', ...options } = {}) {
  const auto = isAutoLanguage(language);
  const code = auto ? '' : lemonfoxLanguageFor(language);
  let answer = await callLemonfox(audioBuffer, mimeType, { ...options, language: code, speakers: true });
  if (auto) answer = await repairUrduGuess(answer, audioBuffer, mimeType, options);
  // The English redo exists for the "told Hindi, wrote English in Devanagari" slip; with no language told,
  // it would happily replace real Hindi with an English translation.
  const englishRedone = code === 'hi' ? await redoEnglishStretches(answer, audioBuffer, code, options) : 0;
  const heard = readLines(answer);
  let unclearWords = 0;
  const cleaned = heard.lines.map(line => {
    const { text, replaced } = clearForeignScript(line.text, code);
    unclearWords += replaced;
    return { text, unsure: line.unsure || replaced > 0 };
  });
  const lines = joinSentences(cleaned);
  return {
    ...heard, lines, text: lines.map(l => l.text).join('\n'),
    language: code || String(answer?.language || 'auto').toLowerCase(), unclearWords, englishRedone,
  };
}

/**
 * Auto-detect only: Whisper sometimes hears Hindi as Urdu and writes Urdu script. The piece is sent again told
 * Hindi; that answer is used when it has no Urdu script left. One extra call, only on those pieces.
 */
async function repairUrduGuess(answer, audioBuffer, mimeType, options) {
  const asText = a => (Array.isArray(a?.segments) ? a.segments.map(s => s?.text || '').join(' ') : String(a?.text || ''));
  if (!/\p{Script=Arabic}/u.test(asText(answer))) return answer;
  try {
    const hindi = await callLemonfox(audioBuffer, mimeType, {
      ...options, language: 'hi', waits: [], budgetMs: Math.min(options?.budgetMs ?? TOTAL_BUDGET_MS, 60000),
    });
    const hindiText = asText(hindi);
    if (hindiText.trim() && !/\p{Script=Arabic}/u.test(hindiText)) return hindi;
  } catch {
    // Keep the Urdu answer: the doctor can still read it, and nothing is invented.
  }
  return answer;
}

/**
 * Sends each suspect segment (see mayBeEnglishInDevanagari) again with no language. When Whisper then hears
 * English and the text looks right (English letters, a similar number of words), it replaces the Devanagari.
 * Any failure keeps the Devanagari, which the browser still puts into English letters. Returns how many changed.
 */
async function redoEnglishStretches(answer, audioBuffer, language, options) {
  const segments = Array.isArray(answer?.segments) ? answer.segments : [];
  const picked = segments
    .filter(s => Number.isFinite(s?.start) && Number.isFinite(s?.end) && mayBeEnglishInDevanagari(s.text, language))
    .slice(0, MAX_ENGLISH_REDO);
  const done = await Promise.all(picked.map(async seg => {
    const slice = sliceWav(audioBuffer, seg.start - 0.15, seg.end + 0.25);
    if (!slice) return false;
    try {
      const heard = await callLemonfox(slice, 'audio/wav', { ...options, language: '', budgetMs: 30000, waits: [] });
      if (!/^(en|english)$/i.test(String(heard?.language || ''))) return false;
      const english = readLines(heard).text.replace(/\n/g, ' ').trim();
      const letters = english.match(/\p{L}/gu) || [];
      const latin = letters.filter(ch => /\p{Script=Latin}/u.test(ch)).length;
      const ratio = english.split(/\s+/).length / String(seg.text).trim().split(/\s+/).length;
      if (!letters.length || latin / letters.length < 0.9 || ratio < 0.5 || ratio > 2) return false;
      seg.text = ` ${english}`;
      return true;
    } catch {
      return false;
    }
  }));
  return done.filter(Boolean).length;
}

function readLines(answer) {
  const { lines, dropped } = segmentsToLines(answer?.segments, answer?.text, { lowConfidence: LOW_CONFIDENCE_LOGPROB });
  return { text: lines.map(l => l.text).join('\n'), lines, dropped, service: 'lemonfox' };
}

/**
 * Whisper ends its segments wherever it likes, often mid-sentence ("mere ko nahi" / "samajh mein aa raha hai").
 * A line that does not end a sentence is joined with the next one, so each line is whole sentences; when the
 * speaker changes (speaker recognition), a new line starts anyway, so the transcript reads turn by turn.
 * The speaker names are not passed on: they are per piece, so SPEAKER_00 in one piece may be someone else in the next.
 */
export function joinSentences(lines) {
  const out = [];
  for (const line of lines) {
    const last = out[out.length - 1];
    const sameSpeaker = !last || !last.speaker || !line.speaker || last.speaker === line.speaker;
    if (last && sameSpeaker && !/[.?!।॥]["')\]]*$/.test(last.text.trim())) {
      last.text = `${last.text.trim()} ${line.text.trim()}`;
      last.unsure = last.unsure || line.unsure;
    } else {
      out.push({ text: line.text.trim(), unsure: line.unsure, speaker: line.speaker });
    }
  }
  return out.filter(l => l.text).map(({ text, unsure }) => ({ text, unsure }));
}

/**
 * Speech in any language -> English text (Whisper's own translation). `language` is the app's choice ("en-IN",
 * "mr-IN", ...; Mixed = Hindi, see lemonfoxLanguageFor); without one Whisper guesses the language itself.
 * Returns { text, lines, dropped, service, language: 'english' }.
 */
export async function translateAudioToEnglish(audioBuffer, mimeType = 'audio/webm', { language = '', ...options } = {}) {
  const code = language && !isAutoLanguage(language) ? lemonfoxLanguageFor(language) : '';
  const answer = await callLemonfox(audioBuffer, mimeType, { ...options, translate: true, language: code });
  return { ...readLines(answer), language: 'english' };
}

/**
 * One Lemonfox call, tried again on busy / 5xx / network; returns Lemonfox's answer (text and timed segments). No prompt: Whisper copies a prompt's language, and
 * Lemonfox dropped the last seconds of a piece with one.
 * With `retryBusy: false` a 429 is passed straight back, for a caller (the browser) that waits and sends again.
 * Errors carry `status` (and `retryAfter` for 429) or `timedOut`; their text may hold the provider's reply,
 * so callers log it and never send it to the browser.
 */
async function callLemonfox(audioBuffer, mimeType, {
  language = '',
  translate = false,
  speakers = false,
  fetchImpl = fetch,
  waits = RETRY_WAITS_MS,
  sleepImpl = sleep,
  budgetMs = TOTAL_BUDGET_MS,
  retryBusy = true,
} = {}) {
  if (audioBuffer.length > MAX_AUDIO_BYTES) throw new AudioTooLargeError(audioBuffer.length);
  // No key: fails with the usual "Missing required environment variable" (the route's "not set up").
  const key = apiKey() || requireEnv(KEY_NAME);

  const cleanMime = (mimeType || 'audio/webm').split(';')[0];
  const ext = cleanMime.includes('wav') ? 'wav' : cleanMime.includes('mp4') ? 'mp4' : cleanMime.includes('ogg') ? 'ogg' : cleanMime.includes('mpeg') ? 'mp3' : 'webm';
  const audioBlob = new Blob([audioBuffer], { type: cleanMime });
  const deadlineAt = Date.now() + budgetMs;
  let lastError = null;

  for (let attempt = 0; attempt <= waits.length; attempt++) {
    const remaining = deadlineAt - Date.now();
    if (remaining <= 1000) throw lastError || Object.assign(new Error('Lemonfox Whisper did not answer in time'), { timedOut: true });

    const formData = new FormData();
    formData.append('file', audioBlob, `consultation.${ext}`);
    // Translation: Whisper puts the speech into English; with the language set it knows what it is hearing.
    if (translate) formData.append('translate', 'true');
    if (language) formData.append('language', language);
    // Speaker recognition: segments end where the speaker changes and say who spoke (SPEAKER_00, ...).
    if (speakers) formData.append('speaker_labels', 'true');
    formData.append('temperature', '0');
    formData.append('response_format', 'verbose_json');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(ATTEMPT_TIMEOUT_MS, remaining));
    let retry = false;
    try {
      const response = await fetchImpl(lemonfoxAddress(), {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${key}` },
        body: formData,
        signal: controller.signal,
      });
      if (response.ok) return await response.json();
      const errText = (await response.text()).slice(0, 300);
      lastError = Object.assign(new Error(`Lemonfox Whisper API failed (HTTP ${response.status}): ${errText}`), { status: response.status });
      const retryAfter = Number(response.headers?.get?.('retry-after'));
      if (Number.isFinite(retryAfter) && retryAfter > 0) lastError.retryAfter = retryAfter;
      retry = isTransient(response.status) && (retryBusy || response.status !== 429);
    } catch (err) {
      // A timeout is not tried again: it would use up the time the AI steps need.
      if (controller.signal.aborted) throw Object.assign(new Error('Lemonfox Whisper did not answer in time'), { status: 504, timedOut: true });
      lastError = new Error(`Lemonfox Whisper request failed: ${err.message}`);
      retry = true;
    } finally {
      clearTimeout(timer);
    }
    if (!retry || attempt >= waits.length) throw lastError;
    console.warn(`[AI Voice Lemonfox] ${lastError.message.slice(0, 120)}; trying again in ${waits[attempt]} ms`);
    await sleepImpl(waits[attempt]);
  }
  throw lastError;
}
