/**
 * Speech to text with OpenAI gpt-transcribe (the app's active transcriber).
 * - transcribeWithOpenAI: sends one audio piece and returns the words as spoken, in the language heard
 *   (Hindi/Marathi come back in Devanagari; the browser puts Devanagari into English letters). Nothing is translated.
 * - The model is told the expected languages (for example Hindi + English for Mixed) using `languages[]`;
 *   "auto" sends no language hint. A short clinic-context prompt is sent; no client-supplied prompt is accepted.
 * - Never logs or returns the provider's error text or the key. The route maps statuses to plain errors.
 * OpenAI's file transcription model `gpt-transcribe` accepts up to 25 MB per request and returns { text, languages }.
 */

import { requireEnv, optionalEnv } from './env.js';

export const OPENAI_TRANSCRIPTIONS_URL = 'https://api.openai.com/v1/audio/transcriptions';
export const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

const KEY_NAME = 'OPENAI_API_KEY';
const MODEL = 'gpt-transcribe';
// Static context only: never patient text or a prompt from the browser. Docs: prompt is for context, not instructions.
const CLINIC_CONTEXT_PROMPT = 'A homeopathy clinic consultation in India between a doctor and a patient discussing symptoms, daily habits, diet and medicines.';

// One attempt may take this long; everything together (retries included) stops at the total.
const ATTEMPT_TIMEOUT_MS = 150000;
const TOTAL_BUDGET_MS = 200000;
// A temporary problem (busy, 5xx, network blip) is tried again after these waits.
const RETRY_WAITS_MS = [1000, 3000];

// Matches the UI language list in src/utils/voiceLanguages.ts. `en-IN` is the mixed Hindi + English option.
const INDIAN_LANGUAGE_CODES = new Set(['hi', 'mr', 'gu', 'bn', 'pa', 'ur', 'ta', 'te', 'kn', 'ml']);

/**
 * The app's language choice -> gpt-transcribe `languages[]` hints.
 * "en-IN" is the UI's "Hindi + English mixed" (never English-only). "auto" (or empty) sends no hint.
 */
export function openaiLanguagesFor(language) {
  const raw = String(language || '').trim().toLowerCase();
  if (!raw || raw === 'auto') return [];
  if (raw === 'en-in') return ['hi', 'en'];
  if (raw === 'en' || raw.startsWith('en-')) return ['en'];
  const code = raw.split(/[-_]/)[0];
  if (INDIAN_LANGUAGE_CODES.has(code)) return [code, 'en'];
  return [];
}

const apiKey = () => optionalEnv(KEY_NAME).trim();
const isTransient = status => status === 429 || status >= 500;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Whether the speech service has a key: { openai } as yes/no, never the key. */
export function speechServicesSet() {
  return { openai: !!apiKey() };
}

export class AudioTooLargeError extends Error {
  constructor(bytes) {
    super(`Recording is ${(bytes / 1048576).toFixed(1)} MB; the speech service accepts up to 25 MB.`);
    this.code = 'AUDIO_TOO_LARGE';
  }
}

const ABBREVIATION_END = /\b(?:Dr|Mr|Mrs|Ms|Prof|Sr|Jr|St|No|vs|etc)\.$/i;

/**
 * gpt-transcribe returns plain text (no timed segments). Split it into readable lines at newlines and
 * sentence ends, keeping common abbreviations such as "Dr." inside their sentence. Each line has unsure:false
 * because the model gives no per-segment confidence.
 */
export function splitTranscriptLines(text) {
  const lines = [];
  for (const rawLine of String(text || '').replace(/\r\n?/g, '\n').split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const parts = line.split(/(?<=[.?!।॥])\s+/u);
    let current = '';
    for (const part of parts) {
      current = current ? `${current} ${part}` : part;
      const trimmed = current.trim();
      if (!/[.?!।॥]$/.test(trimmed) || ABBREVIATION_END.test(trimmed)) continue;
      lines.push({ text: trimmed, unsure: false });
      current = '';
    }
    const rest = current.trim();
    if (rest) lines.push({ text: rest, unsure: false });
  }
  return lines;
}

function extensionFor(mimeType) {
  if (mimeType.includes('wav')) return 'wav';
  if (mimeType.includes('mp4')) return 'mp4';
  if (mimeType.includes('ogg')) return 'ogg';
  if (mimeType.includes('mpeg')) return 'mp3';
  return 'webm';
}

/**
 * Write one audio piece with OpenAI gpt-transcribe.
 * Returns { text, lines, dropped, service: 'openai', language }.
 * `retryBusy: false` passes HTTP 429 straight back so the browser waits with the saved piece.
 * Errors carry `status` (and `retryAfter` for 429, `keyRefused` for 401/403) or `timedOut`; their text is fixed
 * and never contains the provider's reply or the key.
 */
export async function transcribeWithOpenAI(audioBuffer, mimeType = 'audio/webm', {
  language = '',
  fetchImpl = fetch,
  waits = RETRY_WAITS_MS,
  sleepImpl = sleep,
  budgetMs = TOTAL_BUDGET_MS,
  timeoutMs = ATTEMPT_TIMEOUT_MS,
  retryBusy = true,
} = {}) {
  if (audioBuffer.length > MAX_AUDIO_BYTES) throw new AudioTooLargeError(audioBuffer.length);
  // No key: fails with the usual "Missing required environment variable" (the route's "not set up").
  const key = apiKey() || requireEnv(KEY_NAME);

  const cleanMime = (String(mimeType || '').split(';')[0].trim().toLowerCase()) || 'audio/webm';
  const ext = extensionFor(cleanMime);
  const languages = openaiLanguagesFor(language);
  const audioBlob = new Blob([audioBuffer], { type: cleanMime });
  const deadlineAt = Date.now() + budgetMs;
  let lastError = null;

  for (let attempt = 0; attempt <= waits.length; attempt++) {
    const remaining = deadlineAt - Date.now();
    if (remaining <= 1000) throw lastError || Object.assign(new Error('OpenAI transcription did not answer in time'), { status: 504, timedOut: true });

    const formData = new FormData();
    formData.append('file', audioBlob, `consultation.${ext}`);
    formData.append('model', MODEL);
    for (const code of languages) formData.append('languages[]', code);
    formData.append('prompt', CLINIC_CONTEXT_PROMPT);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(timeoutMs, remaining));
    let retry = false;
    try {
      const response = await fetchImpl(OPENAI_TRANSCRIPTIONS_URL, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${key}` },
        body: formData,
        signal: controller.signal,
      });
      if (response.ok) {
        const answer = await response.json().catch(() => null);
        const text = typeof answer?.text === 'string' ? answer.text.trim() : '';
        const detected = Array.isArray(answer?.languages) ? String(answer.languages[0]?.code || '').trim() : '';
        const lines = splitTranscriptLines(text);
        return {
          text: lines.map(l => l.text).join('\n'),
          lines,
          dropped: 0,
          service: 'openai',
          language: detected || languages[0] || 'auto',
        };
      }
      lastError = Object.assign(new Error(`OpenAI transcription failed (HTTP ${response.status})`), { status: response.status });
      if (response.status === 401 || response.status === 403) lastError.keyRefused = true;
      const retryAfter = Number(response.headers?.get?.('retry-after'));
      if (Number.isFinite(retryAfter) && retryAfter > 0) lastError.retryAfter = retryAfter;
      retry = isTransient(response.status) && (retryBusy || response.status !== 429);
      // Drain/cancel the error body without using or logging it.
      try { await response.text?.(); } catch { /* ignore provider body */ }
    } catch (err) {
      // A timeout is not tried again: it would use up the time the rest of the screen needs.
      if (controller.signal.aborted) throw Object.assign(new Error('OpenAI transcription did not answer in time'), { status: 504, timedOut: true });
      lastError = new Error('OpenAI transcription request failed');
      retry = true;
    } finally {
      clearTimeout(timer);
    }
    if (!retry || attempt >= waits.length) throw lastError;
    // Log only a fixed reason, never provider text or patient data.
    console.warn(`[AI Voice OpenAI] ${lastError.status ? `HTTP ${lastError.status}` : 'request failed'}; trying again in ${waits[attempt]} ms`);
    await sleepImpl(waits[attempt]);
  }
  throw lastError;
}
