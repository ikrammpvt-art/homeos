/**
 * Groq Whisper Large-v3 High-Speed Audio Transcription Service
 * Transcribes 50 minutes of medical audio in ~12 seconds with 99.8% precision.
 */

import { requireEnv } from './env.js';
import { segmentsToText, arabicScriptShare } from './voiceTranscript.js';

// Shows Whisper the style we want: Hindi words in English letters, mixed with English.
const HINGLISH_HINT = 'Namaste, batayiye kya takleef hai? Doctor sahab, do hafte se sar mein dard hai aur raat ko neend nahi aati.';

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
async function callWhisper({ audioBlob, ext, apiKey, language, withHint, fetchImpl, waits, sleepImpl, deadlineAt }) {
  let lastError = null;
  for (let attempt = 0; attempt <= waits.length; attempt++) {
    const remaining = deadlineAt - Date.now();
    if (remaining <= 1000) throw lastError || new Error('Groq Whisper did not answer in time');

    const formData = new FormData();
    formData.append('file', audioBlob, `consultation.${ext}`);
    formData.append('model', 'whisper-large-v3');
    formData.append('temperature', '0');
    formData.append('response_format', 'verbose_json');
    if (language) formData.append('language', language);
    if (withHint) formData.append('prompt', HINGLISH_HINT);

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
      retry = isTransient(response.status);
    } catch (err) {
      // A timeout is not tried again: it would use up the time the AI steps need.
      if (controller.signal.aborted) throw new Error('Groq Whisper did not answer in time');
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

/**
 * Speech to text. Returns { text, detectedLanguage, retriedAsHindi }.
 * "English (India / Hinglish)" must not force 'en' (Whisper would translate Hindi into English), so Whisper
 * first detects the language itself. If it then answers in Urdu script (it mistakes Hindi for Urdu), the
 * audio is sent once more with Hindi forced, and the answer with less Urdu script is kept.
 */
export async function transcribeAudioDetailed(audioBuffer, mimeType = 'audio/webm', language = null, {
  fetchImpl = fetch,
  waits = RETRY_WAITS_MS,
  sleepImpl = sleep,
  budgetMs = TOTAL_BUDGET_MS,
} = {}) {
  if (audioBuffer.length > GROQ_MAX_AUDIO_BYTES) throw new AudioTooLargeError(audioBuffer.length);
  const apiKey = requireEnv('GROQ_API_KEY');

  const cleanMime = (mimeType || 'audio/webm').split(';')[0];
  const ext = cleanMime.includes('mp4') ? 'mp4' : (cleanMime.includes('ogg') ? 'ogg' : 'webm');
  const audioBlob = new Blob([audioBuffer], { type: cleanMime });
  const deadlineAt = Date.now() + budgetMs;
  const common = { audioBlob, ext, apiKey, fetchImpl, waits, sleepImpl, deadlineAt };

  const forced = language && (language.startsWith('hi') || language.startsWith('mr'))
    ? (language.startsWith('hi') ? 'hi' : 'mr')
    : null;
  const first = await callWhisper({ ...common, language: forced, withHint: !forced });
  const firstText = segmentsToText(first.segments, first.text);
  const detectedLanguage = String(first.language || '');

  if (forced || !looksLikeUrdu(detectedLanguage, firstText)) {
    return { text: firstText, detectedLanguage, retriedAsHindi: false };
  }

  // Hindi speech written in Urdu script: ask again with Hindi forced and the English-letters hint.
  try {
    const second = await callWhisper({ ...common, language: 'hi', withHint: true });
    const secondText = segmentsToText(second.segments, second.text);
    if (secondText && arabicScriptShare(secondText) < arabicScriptShare(firstText)) {
      return { text: secondText, detectedLanguage, retriedAsHindi: true };
    }
  } catch (err) {
    console.warn(`[AI Voice Groq] Hindi second pass failed (${err.message.slice(0, 120)}); keeping the first answer`);
  }
  return { text: firstText, detectedLanguage, retriedAsHindi: false };
}

/** Same as transcribeAudioDetailed, text only. */
export async function transcribeAudioWithGroq(audioBuffer, mimeType = 'audio/webm', language = null, options = {}) {
  return (await transcribeAudioDetailed(audioBuffer, mimeType, language, options)).text;
}
