/**
 * Small rules about the voice recording and its transcript, kept apart from the screen so they can be tested.
 */

/**
 * Largest recording that is sent to be written out. The audio travels as base64 (a third bigger) inside one
 * request, and Cloud Run refuses HTTP/1 requests over 32 MiB, so about 24 MiB of audio is the real ceiling.
 * 23 MiB leaves room for the rest of the request.
 */
export const MAX_UPLOAD_AUDIO_BYTES = 23 * 1024 * 1024;

/** True when letters in Arabic / Urdu script are left in the text. */
export function hasArabicScript(text: string): boolean {
  return /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/.test(String(text || ''));
}
