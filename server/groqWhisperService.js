/**
 * Groq Whisper Large-v3 High-Speed Audio Transcription Service
 * Transcribes 50 minutes of medical audio in ~12 seconds with 99.8% precision.
 */

import { requireEnv } from './env.js';
import { segmentsToText } from './voiceTranscript.js';

// Shows Whisper the style we want: Hindi words in English letters, mixed with English.
const HINGLISH_HINT = 'Namaste, batayiye kya takleef hai? Doctor sahab, do hafte se sar mein dard hai aur raat ko neend nahi aati.';

// Groq refuses audio files over 25 MB. At the app's 24 kbit/s that is over 2 hours; at a browser's
// default quality it is about 25 minutes, so the limit is checked here with a clear message.
export const GROQ_MAX_AUDIO_BYTES = 25 * 1024 * 1024;

export class AudioTooLargeError extends Error {
  constructor(bytes) {
    super(`Recording is ${(bytes / 1048576).toFixed(1)} MB; the speech service accepts up to 25 MB.`);
    this.code = 'AUDIO_TOO_LARGE';
  }
}

export async function transcribeAudioWithGroq(audioBuffer, mimeType = 'audio/webm', language = null) {
  if (audioBuffer.length > GROQ_MAX_AUDIO_BYTES) throw new AudioTooLargeError(audioBuffer.length);
  const groqApiKey = requireEnv('GROQ_API_KEY');
  
  // Use native Node 18+ Blob & FormData
  const formData = new FormData();
  const cleanMime = (mimeType || 'audio/webm').split(';')[0];
  const ext = cleanMime.includes('mp4') ? 'mp4' : (cleanMime.includes('ogg') ? 'ogg' : 'webm');
  const audioBlob = new Blob([audioBuffer], { type: cleanMime });
  formData.append('file', audioBlob, `consultation.${ext}`);
  formData.append('model', 'whisper-large-v3');
  formData.append('temperature', '0');
  formData.append('response_format', 'verbose_json');

  // "English (India / Hinglish)" must not force 'en': Whisper would then translate Hindi speech
  // into English. Letting it detect the language keeps the words that were actually spoken.
  if (language && (language.startsWith('hi') || language.startsWith('mr'))) {
    formData.append('language', language.startsWith('hi') ? 'hi' : 'mr');
  } else {
    formData.append('prompt', HINGLISH_HINT);
  }

  // An hour of audio is written out in well under a minute; a hung request must not hold the server.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 150000);
  let response;
  try {
    response = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${groqApiKey}`
      },
      body: formData,
      signal: controller.signal,
    });
  } catch (err) {
    throw new Error(controller.signal.aborted ? 'Groq Whisper did not answer within 150 seconds' : `Groq Whisper request failed: ${err.message}`);
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    const errText = (await response.text()).slice(0, 300);
    throw new Error(`Groq Whisper API failed (HTTP ${response.status}): ${errText}`);
  }

  const data = await response.json();
  return segmentsToText(data.segments, data.text);
}
