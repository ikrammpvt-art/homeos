/**
 * POST /api/ai-voice/chunk: writes out one piece (up to about 30 s) of a consultation while it is still
 * being recorded. The browser keeps every piece until it is written out, so a failed piece is sent again
 * instead of losing the consultation. Nothing is stored on the server.
 */

import { transcribeAudioDetailed, whisperLanguageFor } from './groqWhisperService.js';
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
  const hint = whisperLanguageFor(String(body?.languageHint || '').slice(0, 12)) || 'hi';
  const context = String(body?.context || '').slice(-1000);
  const { remedies, index: remedyIndexMap } = remedyHelpers(database);

  try {
    const heard = await transcribeAudioDetailed(audio, mimeType, language, {
      fetchImpl, remedies, context, fallbackLanguage: hint, retryLoops: true, retryBusy: false, budgetMs: CHUNK_BUDGET_MS,
    });
    const lines = heard.lines
      .map(l => ({ text: correctRemedyNames(l.text, remedyIndexMap), unsure: l.unsure }))
      .filter(l => l.text.trim());
    return {
      status: 200,
      payload: {
        success: true,
        index,
        lines,
        dropped: heard.dropped,
        language: heard.detectedLanguage || '',
        redo: heard.redo || null,
      },
    };
  } catch (err) {
    console.error(`[AI Voice chunk] piece ${index} failed: ${String(err.message).slice(0, 200)}`);
    if (/Missing required environment variable/.test(err.message)) {
      return fail(503, { notSetUp: true, error: 'The speech service is not set up on the server.' });
    }
    if (err.status === 429) {
      return fail(429, { busy: true, retryAfter: Math.min(120, Math.max(5, Math.ceil(err.retryAfter || 20))), error: 'The free speech service is busy. The piece is kept and sent again.' });
    }
    if (err.status && err.status >= 400 && err.status < 500 && err.status !== 408) {
      return fail(422, { rejected: true, error: 'The speech service could not read this audio piece.' });
    }
    return fail(502, { retry: true, error: 'The speech service did not answer. The piece is kept and sent again.' });
  }
}
