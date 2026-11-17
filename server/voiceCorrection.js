/**
 * The correction stage between speech-to-text and the doctor's review (Step 189):
 *   recording -> words as heard (raw) -> corrected transcript -> doctor edits and approves -> case analysis.
 *
 * The raw transcript is what the speech service heard, in English letters, and is never changed here. The
 * corrected transcript fixes spelling of mis-heard English and medical words ("tendars ke paiches" ->
 * "tenderness ke patches"), the usual Roman spelling of Hindi/Marathi words, punctuation and capitals. The
 * language stays the language spoken: Hindi stays Hindi in English letters, nothing is translated.
 *
 * Gemini sees numbered lines and answers one text per number. Every answer line is checked before it
 * replaces the raw line (checkCorrectedLine): about the same number of words, every number kept, a negation
 * kept, no foreign script. A line that fails the check, or that Gemini left out, keeps its raw words, so
 * no statement can be dropped or invented by the correction. An unclear medical word is kept as heard
 * with "[?]" after it, for the doctor to check.
 */

import { generateWithGemini, geminiApiKey } from './geminiModels.js';

export const UNSURE_MARK = '[?]';
// Lines per Gemini call; a 1-hour talk is about 300-500 lines, so 6-9 calls, PARALLEL_CHUNKS at a time.
const CHUNK_LINES = 60;
const PARALLEL_CHUNKS = 4;
const CHUNK_TIMEOUT_MS = 45000;
// All chunks together must finish in this time; late chunks keep their raw words.
const TOTAL_BUDGET_MS = 120000;
// Spelling needs reading, not reasoning; a small thinking budget keeps it quick.
const CORRECTION_THINKING_BUDGET = 256;
// A corrected line may have this share of the raw line's words (fewer = something dropped, more = something added).
const WORDS_MIN_RATIO = 0.6;
const WORDS_MAX_RATIO = 1.5;
// A line that says "no" in any of these ways must still say it after correction.
const NEGATIONS = /\b(nahi|nahin|nai|nahee|nhi|na|mat|no|not|never|none|nothing|nope|nay|kabhi nahi)\b/i;
export const MAX_TRANSCRIPT_CHARS = 200000;

export const CORRECTION_SCHEMA = {
  type: 'OBJECT',
  properties: {
    lines: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: { n: { type: 'INTEGER' }, text: { type: 'STRING' } },
        required: ['n', 'text'],
      },
    },
  },
  required: ['lines'],
};

const LANGUAGE_NAMES = {
  hi: 'Hindi', mr: 'Marathi', en: 'English', gu: 'Gujarati', bn: 'Bengali', pa: 'Punjabi', ur: 'Urdu',
  ta: 'Tamil', te: 'Telugu', kn: 'Kannada', ml: 'Malayalam',
};

/** "mr-IN" -> "Marathi"; "en-IN" / empty (Mixed) -> "Hindi, Marathi and English, often mixed in one sentence". */
export function spokenLanguageName(language) {
  const value = String(language || '').trim().toLowerCase();
  if (value === 'en') return 'English';
  if (!value || value === 'en-in') return 'Hindi, Marathi and English, often mixed in one sentence';
  return LANGUAGE_NAMES[value.split(/[-_]/)[0]] || 'Hindi, Marathi and English, often mixed in one sentence';
}

/** The transcript as its non-empty lines, in order. */
export function splitLines(text) {
  return String(text || '').split('\n').map(l => l.trim()).filter(Boolean);
}

export function buildCorrectionPrompt(lines, language) {
  const numbered = lines.map((l, i) => `${i + 1}: ${l}`).join('\n');
  return `You are correcting a clinic consultation transcript written by a speech-to-text service. The doctor and patient spoke ${spokenLanguageName(language)}. The words are written in English letters (Roman script).

Fix ONLY these things, line by line:
- the spelling of mis-heard English and medical words (for example "tendars ke paiches" -> "tenderness ke patches", "pait" -> "pet", "blad presher" -> "blood pressure");
- the usual Roman spelling of Hindi and Marathi words ("nahi", "hai", "dard", "neend", "bhookh");
- punctuation and capital letters, so each line reads as proper sentences;
- an obvious slip of grammar that does not change the meaning.

Keep exactly, in every line:
- the language of each word: Hindi stays Hindi in English letters, Marathi stays Marathi; NEVER translate into English;
- every statement, symptom, body part, duration, number, time, name, and every negation (nahi, no, not);
- the order of the lines and the number of lines; a "Doctor:" or "Patient:" label at the start of a line;
- what the patient did NOT say: add nothing, remove nothing, summarise nothing.

When a medical word, remedy name or symptom is unclear and you are not sure what was said, keep it as written and put ${UNSURE_MARK} right after that word. Never guess a symptom. A line that is already correct is returned unchanged.

Answer with JSON only: {"lines":[{"n":1,"text":"..."}, ...]} with exactly one entry for every numbered line below, with the same numbers.

Lines:
${numbered}`;
}

const words = text => String(text || '').replace(new RegExp(UNSURE_MARK.replace(/[[\]]/g, '\\$&'), 'g'), ' ').split(/\s+/).filter(Boolean);
const numbersIn = text => String(text || '').match(/\d+(?:[.,:]\d+)?/g) || [];

/**
 * Whether a corrected line may replace the raw one: { ok, reason }. The reasons are short words for logs
 * ("length", "number", "negation", "script", "empty"), never the text itself.
 */
export function checkCorrectedLine(raw, corrected) {
  const fixed = String(corrected || '').trim();
  if (!fixed) return { ok: false, reason: 'empty' };
  if (/[\p{Script=Devanagari}\p{Script=Arabic}\p{Script=Cyrillic}]/u.test(fixed)) return { ok: false, reason: 'script' };
  const rawWords = words(raw).length;
  const fixedWords = words(fixed).length;
  if (rawWords >= 3 && (fixedWords < rawWords * WORDS_MIN_RATIO || fixedWords > rawWords * WORDS_MAX_RATIO)) return { ok: false, reason: 'length' };
  const had = numbersIn(raw);
  const kept = new Set(numbersIn(fixed).map(n => n.replace(/[.,:]/g, '')));
  if (had.some(n => !kept.has(n.replace(/[.,:]/g, '')))) return { ok: false, reason: 'number' };
  if (NEGATIONS.test(raw) && !NEGATIONS.test(fixed)) return { ok: false, reason: 'negation' };
  return { ok: true };
}

/**
 * Puts Gemini's answer lines (by number) onto the raw lines. Returns
 * { lines: [{ raw, text, changed, unsure }], changedLines, unsureLines, keptRaw: { reason: count } }.
 */
export function applyCorrections(rawLines, answerLines, offset = 0) {
  const byNumber = new Map();
  for (const a of Array.isArray(answerLines) ? answerLines : []) {
    const n = Number(a?.n);
    if (Number.isInteger(n) && typeof a?.text === 'string' && !byNumber.has(n)) byNumber.set(n, a.text);
  }
  const keptRaw = {};
  let changedLines = 0;
  let unsureLines = 0;
  const lines = rawLines.map((raw, i) => {
    const answer = byNumber.get(i + 1 + offset);
    const check = answer === undefined ? { ok: false, reason: 'missing' } : checkCorrectedLine(raw, answer);
    const text = check.ok ? String(answer).trim() : raw;
    if (!check.ok) keptRaw[check.reason] = (keptRaw[check.reason] || 0) + 1;
    const changed = text !== raw;
    const unsure = text.includes(UNSURE_MARK);
    if (changed) changedLines++;
    if (unsure) unsureLines++;
    return { raw, text, changed, unsure };
  });
  return { lines, changedLines, unsureLines, keptRaw };
}

const chunksOf = (list, size) => {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push({ start: i, lines: list.slice(i, i + size) });
  return out;
};

/**
 * The corrected transcript of `rawText`. Returns
 * { raw, text, lines, changedLines, unsureLines, aiStatus: 'ok' | 'no-key' | 'failed' | 'partial', problems }.
 * Any failure keeps the raw words ('failed'); a chunk that failed while others worked gives 'partial'.
 */
export async function correctTranscript(rawText, { apiKey = geminiApiKey(), language = '', budgetMs = TOTAL_BUDGET_MS, fetchImpl = fetch, problems = [] } = {}) {
  const rawLines = splitLines(rawText);
  const raw = rawLines.join('\n');
  const asIs = status => ({
    raw, text: raw, lines: rawLines.map(l => ({ raw: l, text: l, changed: false, unsure: false })),
    changedLines: 0, unsureLines: 0, aiStatus: status, problems,
  });
  if (!rawLines.length) return asIs('failed');
  if (!apiKey || apiKey === 'OFFLINE') return asIs('no-key');

  const deadlineAt = Date.now() + budgetMs;
  const chunks = chunksOf(rawLines, CHUNK_LINES);
  const results = new Array(chunks.length);
  let failedChunks = 0;
  const run = async chunk => {
    const parse = text => {
      try {
        const parsed = JSON.parse(String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''));
        return Array.isArray(parsed?.lines) ? parsed.lines : null;
      } catch { return null; }
    };
    const answer = await generateWithGemini({
      apiKey, fetchImpl, deadlineAt, problems,
      prompt: buildCorrectionPrompt(chunk.lines, language),
      json: true, responseSchema: CORRECTION_SCHEMA, temperature: 0,
      timeoutMs: CHUNK_TIMEOUT_MS, thinkingBudget: CORRECTION_THINKING_BUDGET,
      label: 'Voice correction',
      accept: text => !!parse(text),
    });
    const lines = answer ? parse(answer.text) : null;
    if (!lines) failedChunks++;
    return applyCorrections(chunk.lines, lines || []);
  };
  for (let i = 0; i < chunks.length; i += PARALLEL_CHUNKS) {
    const batch = chunks.slice(i, i + PARALLEL_CHUNKS);
    const done = await Promise.all(batch.map(run));
    done.forEach((r, j) => { results[i + j] = r; });
  }

  const lines = results.flatMap(r => r.lines);
  const changedLines = results.reduce((n, r) => n + r.changedLines, 0);
  const unsureLines = results.reduce((n, r) => n + r.unsureLines, 0);
  const keptRaw = {};
  for (const r of results) for (const [reason, count] of Object.entries(r.keptRaw)) keptRaw[reason] = (keptRaw[reason] || 0) + count;
  const aiStatus = failedChunks === chunks.length ? 'failed' : failedChunks > 0 ? 'partial' : 'ok';
  // Counts only, never patient text.
  console.log(`[Voice correction] lines=${rawLines.length} changed=${changedLines} unsure=${unsureLines} keptRaw=${JSON.stringify(keptRaw)} chunks=${chunks.length} failed=${failedChunks} status=${aiStatus}`);
  return { raw, text: lines.map(l => l.text).join('\n'), lines, changedLines, unsureLines, aiStatus, problems };
}
