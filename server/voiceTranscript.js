/**
 * Turns the raw speech-to-text output of a consultation into the "Full Transcript":
 * every spoken sentence, in order, in English letters (Hinglish, not translated),
 * with a Doctor / Patient / Attendant label on each line.
 *
 * Whisper cannot tell voices apart, so the labels are worked out by Gemini from what
 * is said (the doctor asks, the patient answers). If Gemini is not reachable, or its
 * answer drops words, the raw lines are kept unlabelled: words are never lost.
 */

import { generateWithGemini, geminiModels } from './geminiModels.js';

const SPEAKER_LINE = /^(Doctor|Patient|Attendant)\s*:/i;
const CHUNK_CHARS = 6000;
const PARALLEL_CHUNKS = 4;
const CHUNK_TIMEOUT_MS = 45000;
// All pieces together must finish in this time (Cloud Run stops a request at 5 minutes); late pieces stay unlabelled.
const TOTAL_BUDGET_MS = 120000;

/** True when the transcript holds at least a few real letters, not just "." or silence. */
export function isMeaningfulTranscript(text) {
  const letters = String(text || '').match(/\p{L}/gu);
  return !!letters && letters.length >= 3;
}

/** Whisper segments → one line per segment. Drops segments Whisper itself marks as silence. */
export function segmentsToText(segments, fallbackText = '') {
  if (!Array.isArray(segments) || segments.length === 0) return String(fallbackText || '').trim();
  return segments
    .filter(s => !(Number(s?.no_speech_prob) > 0.6 && Number(s?.avg_logprob) < -1))
    .map(s => String(s?.text || '').trim())
    .filter(Boolean)
    .join('\n');
}

/** True when letters from a non-Latin script (Devanagari, Urdu/Arabic, Gurmukhi, ...) are left. */
export function hasNonLatinLetters(text) {
  return /[\u0590-\u08FF\u0900-\u0DFF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(String(text || ''));
}

/** Words without the speaker labels, used to check that nothing was left out. */
export function countWords(text) {
  return String(text || '')
    .split('\n')
    .map(line => line.replace(SPEAKER_LINE, ''))
    .join(' ')
    .split(/\s+/)
    .filter(w => /\p{L}|\p{N}/u.test(w)).length;
}

// A long stretch with no full stops is cut between words.
function splitLongPiece(piece, maxChars) {
  const out = [];
  let current = '';
  for (const word of piece.split(/\s+/).filter(Boolean)) {
    if (current && current.length + word.length + 1 > maxChars) { out.push(current); current = ''; }
    current += (current ? ' ' : '') + word;
  }
  if (current) out.push(current);
  return out;
}

/** Splits at line or sentence ends so no sentence is cut in half. */
export function chunkTranscript(text, maxChars = CHUNK_CHARS) {
  const pieces = String(text || '')
    .split(/(?<=\n)|(?<=[.?!।])\s+/u)
    .filter(p => p.trim())
    .flatMap(p => (p.length <= maxChars ? [p] : splitLongPiece(p, maxChars)));
  const chunks = [];
  let current = '';
  for (const piece of pieces) {
    if (current && current.length + piece.length + 1 > maxChars) {
      chunks.push(current.trim());
      current = '';
    }
    current += (current && !current.endsWith('\n') ? ' ' : '') + piece;
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

export function buildSpeakerPrompt(chunk, part, total) {
  return `You are a medical transcription assistant for a homeopathy clinic in India.
Below is part ${part} of ${total} of a speech-to-text transcript of one doctor-patient consultation.
The speech is Hindi, Hinglish, Marathi, Urdu or English. Some of it may be written in Devanagari or in
Urdu (Arabic) script, because speech recognition sometimes mistakes Hindi for Urdu.

Rewrite it as a dialogue, following these rules exactly:
1. Keep EVERY word that was spoken, in the same order. Do not summarise, shorten, skip, merge away or add anything.
2. Write everything in English letters (Roman script), including any Devanagari or Urdu script. Write Hindi, Marathi or Urdu words as they sound,
   e.g. "mujhe do din se sar mein dard hai". Do NOT translate them into English. English words stay English.
3. Start each speaker turn on a new line with "Doctor: ", "Patient: " or "Attendant: " (a relative or companion).
   Decide from what is said: the doctor asks questions and gives advice; the patient describes complaints.
4. Fix only obvious spelling from speech recognition. Never change medical meaning.
5. Output only the dialogue lines. No title, notes, quotes or markdown.

Transcript:
"""
${chunk}
"""`;
}

/** True when the labelled text kept (about) all the words of the original chunk. */
export function keptAllWords(original, labelled) {
  const before = countWords(original);
  const after = countWords(labelled);
  if (before === 0) return after === 0;
  return after >= before * 0.85 && after <= before * 1.35;
}

/** Cleans Gemini's answer: strips code fences and puts each speaker label on its own line. */
export function cleanLabelledText(text) {
  let out = String(text || '').trim();
  if (out.startsWith('```')) out = out.replace(/^```\w*\s*/, '').replace(/\s*```$/, '').trim();
  return out
    .replace(/\s+(?=(Doctor|Patient|Attendant)\s*:)/g, '\n')
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean)
    .join('\n');
}

async function labelChunk(chunk, part, total, { apiKey, models, fetchImpl, timeoutMs, deadlineAt }) {
  const answer = await generateWithGemini({
    apiKey, models, fetchImpl, timeoutMs, deadlineAt,
    prompt: buildSpeakerPrompt(chunk, part, total),
    label: `Voice transcript ${part}/${total}`,
    // Only an answer that kept (about) every word is used.
    accept: text => keptAllWords(chunk, cleanLabelledText(text)),
  });
  return answer ? { text: cleanLabelledText(answer.text), labelled: true } : { text: chunk, labelled: false };
}

/**
 * Returns { text, speakerLabels } where speakerLabels is 'all', 'some' or 'none'.
 * Text that already has speaker labels (an earlier saved transcript) is returned as it is.
 */
export async function buildFullTranscript(rawText, {
  apiKey = process.env.GEMINI_API_KEY || '',
  models = null,
  fetchImpl = fetch,
  timeoutMs = CHUNK_TIMEOUT_MS,
  budgetMs = TOTAL_BUDGET_MS,
} = {}) {
  const text = String(rawText || '').trim();
  if (!isMeaningfulTranscript(text)) return { text, speakerLabels: 'none' };
  const lines = text.split('\n').filter(l => l.trim());
  if (lines.length > 0 && lines.every(l => SPEAKER_LINE.test(l.trim()))) return { text, speakerLabels: 'all' };
  if (!apiKey || apiKey === 'OFFLINE') return { text, speakerLabels: 'none' };

  const deadlineAt = Date.now() + budgetMs;
  const modelList = models || await geminiModels({ apiKey, fetchImpl });
  const chunks = chunkTranscript(text);
  const results = new Array(chunks.length);
  let next = 0;
  const worker = async () => {
    while (next < chunks.length) {
      const i = next++;
      results[i] = await labelChunk(chunks[i], i + 1, chunks.length, { apiKey, models: modelList, fetchImpl, timeoutMs, deadlineAt });
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL_CHUNKS, chunks.length) }, worker));

  const labelledCount = results.filter(r => r.labelled).length;
  return {
    text: results.map(r => r.text).join('\n'),
    speakerLabels: labelledCount === results.length ? 'all' : (labelledCount > 0 ? 'some' : 'none'),
  };
}
