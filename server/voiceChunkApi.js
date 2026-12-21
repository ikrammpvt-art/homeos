/**
 * POST /api/ai-voice/chunk: turns one piece (about 18-28 s, cut at a pause) of a consultation into words
 * after the doctor presses Stop (several pieces at once), using OpenAI gpt-transcribe.
 * The words come back as spoken, in the language heard; the browser puts Devanagari into English letters.
 * The browser keeps every piece until it is written out, so a failed piece is sent again instead of losing
 * the consultation. Nothing is stored on the server.
 */

import { transcribeWithOpenAI } from './openaiSpeech.js';
import { loadRemedyVocabulary, buildRemedyIndex, correctRemedyNames } from './voiceVocabulary.js';

// A 30 s piece is about 1 MB as 16 kHz WAV; the cap leaves room for a slow phone that sends longer pieces.
export const MAX_CHUNK_AUDIO_BYTES = 6 * 1024 * 1024;
export const MAX_CHUNK_BODY_BYTES = 9 * 1024 * 1024;
const CHUNK_BUDGET_MS = 60000;
const ALLOWED_MIME = /^audio\/(wav|x-wav|wave|webm|ogg|mp4|mpeg)$/;

let remedyIndex = null;
function remedyHelpers(database) {
  const remedies = database ? loadRemedyVocabulary(database) : [];
  if (!remedyIndex && remedies.length) remedyIndex = buildRemedyIndex(remedies);
  return { remedies, index: remedyIndex };
}

const fail = (status, payload) => ({ status, payload: { success: false, ...payload } });

/** Checks the request, writes out the piece, and returns { status, payload } for the route to send. */
export async function transcribeChunk(body, { database = null, fetchImpl = fetch } = {}) {
  const raw = typeof body?.audioBase64 === 'string' ? body.audioBase64 : '';
  const base64 = (raw.includes(',') ? raw.split(',')[1] : raw).trim();
  const mimeType = String(body?.mimeType || '').split(';')[0].trim().toLowerCase();
  const index = Number(body?.index);
  if (!base64 || !ALLOWED_MIME.test(mimeType) || !Number.isInteger(index) || index < 0 || index > 100000) {
    return fail(400, { error: 'Send one audio piece with its type and number.' });
  }
  const audio = Buffer.from(base64, 'base64');
  if (audio.length === 0) return fail(400, { error: 'The audio piece is empty.' });
  if (audio.length > MAX_CHUNK_AUDIO_BYTES) return fail(413, { tooLarge: true, error: 'The audio piece is too large.' });

  const language = String(body?.language || '').slice(0, 12);
  const { index: remedyIndexMap } = remedyHelpers(database);
  const fixNames = lines => lines
    .map(l => ({ text: correctRemedyNames(l.text, remedyIndexMap), unsure: l.unsure }))
    .filter(l => l.text.trim());
  const started = Date.now();

  try {
    const options = { fetchImpl, retryBusy: false, budgetMs: Math.max(20000, CHUNK_BUDGET_MS - (Date.now() - started)) };
    const heard = await transcribeWithOpenAI(audio, mimeType, { ...options, language });
    return {
      status: 200,
      payload: {
        success: true, index, lines: fixNames(heard.lines), dropped: heard.dropped,
        language: heard.language, engine: heard.service,
      },
    };
  } catch (err) {
    console.error(`[AI Voice chunk] piece ${index} failed: ${err.status ? `HTTP ${err.status}` : err.code || 'request error'}`);
    if (/Missing required environment variable/.test(err.message) || err.keyRefused) {
      return fail(503, { notSetUp: true, error: 'The speech service is not set up on the server.' });
    }
    if (err.status === 429) {
      return fail(429, { busy: true, retryAfter: Math.min(120, Math.max(5, Math.ceil(err.retryAfter || 20))), error: 'The speech service is busy. The piece is kept and sent again.' });
    }
    if (err.status && err.status >= 400 && err.status < 500 && err.status !== 408) {
      return fail(422, { rejected: true, error: 'The speech service could not read this audio piece.' });
    }
    return fail(502, { retry: true, error: 'The speech service did not answer. The piece is kept and sent again.' });
  }
}
