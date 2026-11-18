/**
 * Turns the raw speech-to-text output of a consultation into the "Full Transcript".
 * Since Step 191 the default speech service (Lemonfox) translates each piece into English, so the text is
 * English with proper spelling; VOICE_TRANSCRIBER=lemonfox keeps the older word-for-word English-letter way.
 * With VOICE_LABEL_MODE=numbered or rewrite, Gemini adds a Doctor / Patient / Attendant label to each line.
 *
 * Whisper cannot tell voices apart, so the labels are worked out by Gemini from what
 * is said (the doctor asks, the patient answers). If Gemini is not reachable, or its
 * answer drops words, the raw lines are kept unlabelled: words are never lost.
 *
 * Chosen by VOICE_LABEL_MODE:
 * - "off" (default since Step 186, owner: no Gemini in the transcript for now): the words are returned as
 *   heard, no labels.
 * - "numbered": Gemini sees the whole conversation as numbered lines and answers only who speaks each
 *   line. The words stay exactly as Whisper heard them.
 * - "rewrite" (old way, kept for comparison): Gemini rewrites each 6000-character chunk with labels.
 */

import { generateWithGemini, geminiModels, geminiApiKey } from './geminiModels.js';

const SPEAKER_LINE = /^(Doctor|Patient|Attendant)\s*:/i;
const CHUNK_CHARS = 6000;
const PARALLEL_CHUNKS = 4;
const CHUNK_TIMEOUT_MS = 45000;
// All pieces together must finish in this time (Cloud Run stops a request at 5 minutes); late pieces stay unlabelled.
const TOTAL_BUDGET_MS = 120000;
// Labelling normally takes 3-10 s; a model that hangs (seen on an over-quota free key) must not hold the doctor for long.
const LABEL_TIMEOUT_MS = 45000;
const ROMAN_TIMEOUT_MS = 60000;
const ROMAN_BATCH_CHARS = 4000;
// Labelling needs reading, not reasoning; a small thinking budget keeps it quick.
const LABEL_THINKING_BUDGET = 512;
const SPEAKERS = { D: 'Doctor', P: 'Patient', A: 'Attendant' };

/** VOICE_LABEL_MODE: 'numbered' or 'rewrite' when set so, otherwise 'off'. */
export function voiceLabelMode(env = process.env) {
  const mode = String(env.VOICE_LABEL_MODE || '').trim().toLowerCase();
  return mode === 'rewrite' || mode === 'numbered' ? mode : 'off';
}

/**
 * Who writes out the recording, VOICE_TRANSCRIBER:
 * - "english" (default since Step 191, owner: the text must be English, not Urdu or Devanagari):
 *   Lemonfox's Whisper translates each piece into English, told the spoken language.
 * - "lemonfox": word for word in the spoken language, put into English letters in the browser.
 * - "gemini": Gemini listens and writes English with Doctor / Patient (Step 180), Lemonfox's English as backup.
 */
export function voiceTranscriber(env = process.env) {
  const mode = String(env.VOICE_TRANSCRIBER || '').trim().toLowerCase();
  return mode === 'gemini' || mode === 'lemonfox' ? mode : 'english';
}

/** True when the transcript holds at least a few real letters, not just "." or silence. */
export function isMeaningfulTranscript(text) {
  const letters = String(text || '').match(/\p{L}/gu);
  return !!letters && letters.length >= 3;
}

// Whisper's own signs that a segment is invented: it repeats itself in a loop (compression ratio above 2.4)
// or it is a stock phrase it likes to write over silence.
const LOOP_COMPRESSION_RATIO = 2.4;
const STOCK_SILENCE_PHRASE = /^(thank you( very much)?|thanks for watching|thank you for watching|please subscribe|bye|you|subtitles? by .*|धन्यवाद|शुक्रिया|شکریہ)[.!\s]*$/iu;
const REPEAT_LIMIT = 4;

const sameLine = (a, b) => a.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '') === b.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** A line repeated 4 or more times in a row (a Whisper loop) is kept once. Shorter repeats are real speech and stay. */
export function collapseRepeats(lines) {
  const out = [];
  let i = 0;
  while (i < lines.length) {
    let j = i + 1;
    while (j < lines.length && sameLine(lines[j], lines[i])) j++;
    if (j - i >= REPEAT_LIMIT) out.push(lines[i]);
    else out.push(...lines.slice(i, j));
    i = j;
  }
  return out;
}

/** True when Whisper's own numbers say this segment was not really spoken. */
export function isInventedSegment(s) {
  const noSpeech = Number(s?.no_speech_prob);
  if (noSpeech > 0.6 && Number(s?.avg_logprob) < -1) return true;
  if (Number(s?.compression_ratio) > LOOP_COMPRESSION_RATIO) return true;
  return noSpeech > 0.5 && STOCK_SILENCE_PHRASE.test(String(s?.text || '').trim());
}

/**
 * Whisper segments -> lines { text, unsure }, plus how many were dropped as silence or loops.
 * `unsure` marks a kept line whose confidence is below `lowConfidence` (Whisper's avg_logprob).
 */
export function segmentsToLines(segments, fallbackText = '', { lowConfidence = -Infinity } = {}) {
  if (!Array.isArray(segments) || segments.length === 0) {
    const text = String(fallbackText || '').trim();
    return { lines: text ? [{ text, unsure: false }] : [], dropped: 0, loops: 0 };
  }
  let loops = 0;
  const kept = [];
  for (const s of segments) {
    if (isInventedSegment(s)) {
      if (Number(s?.compression_ratio) > LOOP_COMPRESSION_RATIO) loops++;
      continue;
    }
    const text = String(s?.text || '').trim();
    // Lemonfox's speaker recognition names who spoke each segment (SPEAKER_00, ...); kept so turns stay apart.
    if (text) kept.push({ text, unsure: Number(s?.avg_logprob) < lowConfidence, ...(s?.speaker ? { speaker: String(s.speaker) } : {}) });
  }
  const texts = collapseRepeats(kept.map(k => k.text));
  // collapseRepeats keeps lines in order, so walk both lists to carry the flags over.
  const lines = [];
  let j = 0;
  for (const text of texts) {
    while (j < kept.length && kept[j].text !== text) j++;
    lines.push({ text, unsure: j < kept.length ? kept[j].unsure : false, ...(kept[j]?.speaker ? { speaker: kept[j].speaker } : {}) });
    j++;
  }
  const collapsed = kept.length - texts.length;
  if (collapsed > 0) loops++;
  return { lines, dropped: segments.length - kept.length + collapsed, loops };
}

/** Whisper segments -> one line per segment. Drops segments Whisper itself marks as silence or as a loop. */
export function segmentsToText(segments, fallbackText = '') {
  return segmentsToLines(segments, fallbackText).lines.map(l => l.text).join('\n');
}

/** Share (0 to 1) of the letters that are in Arabic / Urdu script. */
export function arabicScriptShare(text) {
  const all = String(text || '').match(/\p{L}/gu);
  if (!all || !all.length) return 0;
  const arabic = String(text).match(/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/g);
  return (arabic ? arabic.length : 0) / all.length;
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
The speech is an Indian language (Hindi, Marathi, Gujarati, Bengali, Punjabi, Tamil, Telugu, Kannada, Malayalam
or Urdu), English, or a mix. Some of it may be written in an Indian script or in Urdu (Arabic) script,
because speech recognition sometimes mistakes Hindi for Urdu.

Rewrite it as a dialogue, following these rules exactly:
1. Keep EVERY word that was spoken, in the same order. Do not summarise, shorten, skip, merge away or add anything.
2. Write everything in English letters (Roman script), including any Indian or Urdu script. Write Indian-language words as they sound,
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
  apiKey = geminiApiKey(),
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

// ---- "numbered" mode ----

const wordKey = w => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** True when a romanised line has (about) the same number of words as the original and no script left. */
export function lineWordsMatch(original, romanised) {
  if (hasNonLatinLetters(romanised)) return false;
  const a = countWords(original);
  const b = countWords(romanised);
  if (a === 0) return b === 0;
  return Math.abs(a - b) <= Math.max(1, Math.round(a * 0.25));
}

export function buildRomanisePrompt(items) {
  return `You are a medical transcription assistant for a homeopathy clinic in India.
Each numbered line below is speech from one consultation, written in an Indian script (Devanagari, Gujarati,
Bengali, Gurmukhi, Tamil, Telugu, Kannada, Malayalam) or in Urdu (Arabic) script.
Rewrite every line in English letters (Roman script), word for word, as it sounds,
e.g. "mujhe do din se sar mein dard hai". Do NOT translate. Do not add, drop or join words. Keep the numbers.
Answer only with a JSON object: {"<number>": "<line in English letters>", ...}

${items.map(it => `${it.n}: ${it.text}`).join('\n')}`;
}

/** Reads the romanised answer; only lines that pass the word check are used. */
export function parseRomanised(text, items) {
  let obj;
  try {
    const t = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    obj = JSON.parse(t);
  } catch {
    return new Map();
  }
  const out = new Map();
  for (const it of items) {
    const v = obj && typeof obj === 'object' ? obj[String(it.n)] : undefined;
    if (typeof v === 'string' && lineWordsMatch(it.text, v)) out.set(it.n, v.trim());
  }
  return out;
}

function batchByChars(items, maxChars) {
  const batches = [];
  let current = [];
  let size = 0;
  for (const it of items) {
    if (current.length && size + it.text.length > maxChars) { batches.push(current); current = []; size = 0; }
    current.push(it);
    size += it.text.length;
  }
  if (current.length) batches.push(current);
  return batches;
}

/** Lines in Devanagari/Urdu script are written in English letters; a line that fails the check stays as it was. */
async function romaniseLines(lines, { apiKey, models, fetchImpl, deadlineAt, problems }) {
  const items = lines.map((text, i) => ({ n: i + 1, text })).filter(it => hasNonLatinLetters(it.text));
  if (!items.length) return { lines, romanised: 0, kept: 0 };
  const batches = batchByChars(items, ROMAN_BATCH_CHARS);
  const result = lines.slice();
  let romanised = 0;
  let next = 0;
  const worker = async () => {
    while (next < batches.length) {
      const batch = batches[next++];
      let found = new Map();
      await generateWithGemini({
        apiKey, models, fetchImpl, deadlineAt, json: true, problems,
        timeoutMs: ROMAN_TIMEOUT_MS,
        thinkingBudget: LABEL_THINKING_BUDGET,
        prompt: buildRomanisePrompt(batch),
        label: 'Voice romanise',
        // Most lines must pass; the few that do not stay in their script and are shown as they are.
        accept: text => { found = parseRomanised(text, batch); return found.size >= Math.ceil(batch.length * 0.8); },
      });
      for (const [n, v] of found) { result[n - 1] = v; romanised++; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL_CHUNKS, batches.length) }, worker));
  return { lines: result, romanised, kept: items.length - romanised };
}

export function buildNumberedSpeakerPrompt(lines) {
  return `You are a medical transcription assistant for a homeopathy clinic in India.
Below is the complete speech-to-text transcript of one doctor-patient consultation, one numbered line per
piece of speech. It is an Indian language (such as Hindi, Marathi, Gujarati, Bengali, Punjabi, Tamil, Telugu,
Kannada, Malayalam or Urdu), English, or a mix. Read the whole conversation first.
A line ending in "(?)" was hard to hear; label it like any other line.

For every line, say who is speaking: D = Doctor, P = Patient, A = Attendant (a relative or companion).
Decide from what is said and from the flow of the talk: the doctor asks questions and gives advice; the patient
describes complaints; an attendant speaks about the patient.

Answer with one line per transcript line and nothing else, in this exact form:
1:D
2:P
If the speaker changes inside a line, give the first words where the new speaker starts, copied exactly:
3:D>P:do hafte se
Do not rewrite, translate or repeat the transcript. If you cannot tell, leave that line out.

Transcript:
${lines.map((l, i) => `${i + 1}: ${l}`).join('\n')}`;
}

/** "3:D>P:do hafte se" -> Map 3 -> { first: 'D', switches: [{ speaker: 'P', phrase: 'do hafte se' }] }. Bad lines are skipped. */
export function parseSpeakerLabels(text, lineCount) {
  const labels = new Map();
  for (const raw of String(text || '').split('\n')) {
    const m = raw.trim().replace(/^```\w*|```$/g, '').match(/^\[?(\d+)\]?\s*[:.)]?\s*(Doctor|Patient|Attendant|[DPA])\b\s*(.*)$/i);
    if (!m) continue;
    const n = Number(m[1]);
    if (n < 1 || n > lineCount || labels.has(n)) continue;
    const switches = [];
    for (const part of m[3].split('>').slice(1)) {
      const sw = part.match(/^\s*(Doctor|Patient|Attendant|[DPA])\s*:\s*["']?(.+?)["']?\s*$/i);
      if (sw) switches.push({ speaker: sw[1][0].toUpperCase(), phrase: sw[2] });
    }
    labels.set(n, { first: m[2][0].toUpperCase(), switches });
  }
  return labels;
}

/** Cuts one line where each new speaker starts. A phrase that is not found is ignored (no guessing). */
function splitLine(line, label) {
  const words = line.split(/\s+/).filter(Boolean);
  const keys = words.map(wordKey);
  const turns = [];
  let speaker = label.first;
  let start = 0;
  for (const sw of label.switches) {
    const phrase = sw.phrase.split(/\s+/).map(wordKey).filter(Boolean);
    if (!phrase.length) continue;
    let at = -1;
    for (let i = start + 1; i + phrase.length <= keys.length; i++) {
      if (phrase.every((p, j) => keys[i + j] === p)) { at = i; break; }
    }
    if (at < 0) continue;
    turns.push({ speaker, text: words.slice(start, at).join(' ') });
    speaker = sw.speaker;
    start = at;
  }
  turns.push({ speaker, text: words.slice(start).join(' ') });
  return turns.filter(t => t.text);
}

/** Puts the labels on Whisper's own words; joins one speaker's back-to-back lines into one turn. */
export function applySpeakerLabels(lines, labels) {
  const turns = [];
  lines.forEach((line, i) => {
    const label = labels.get(i + 1);
    const parts = label ? splitLine(line, label) : [{ speaker: null, text: line }];
    for (const part of parts) {
      const last = turns[turns.length - 1];
      if (part.speaker && last && last.speaker === part.speaker) last.text += ' ' + part.text;
      else turns.push({ ...part });
    }
  });
  return turns.map(t => (t.speaker ? `${SPEAKERS[t.speaker]}: ${t.text}` : t.text)).join('\n');
}

/**
 * "numbered" mode. Returns { text, speakerLabels, romanised, unlabelledLines, problems }.
 * `problems` lists why Gemini tries failed (see generateWithGemini), for the screen.
 * The words of every line are Whisper's own; only non-Latin script is written in English letters.
 */
export async function buildNumberedTranscript(rawText, {
  apiKey = geminiApiKey(),
  models = null,
  fetchImpl = fetch,
  budgetMs = TOTAL_BUDGET_MS,
} = {}) {
  const text = String(rawText || '').trim();
  if (!isMeaningfulTranscript(text)) return { text, speakerLabels: 'none' };
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  if (lines.every(l => SPEAKER_LINE.test(l))) return { text, speakerLabels: 'all' };
  if (!apiKey || apiKey === 'OFFLINE') return { text, speakerLabels: 'none' };

  const deadlineAt = Date.now() + budgetMs;
  const problems = [];
  const modelList = models || await geminiModels({ apiKey, fetchImpl });
  const roman = await romaniseLines(lines, { apiKey, models: modelList, fetchImpl, deadlineAt, problems });

  let labels = new Map();
  await generateWithGemini({
    apiKey, models: modelList, fetchImpl, deadlineAt, problems,
    timeoutMs: LABEL_TIMEOUT_MS,
    thinkingBudget: LABEL_THINKING_BUDGET,
    prompt: buildNumberedSpeakerPrompt(roman.lines),
    label: 'Voice speakers',
    // An answer that labels fewer than half the lines is treated as a failed answer.
    accept: answer => { labels = parseSpeakerLabels(answer, roman.lines.length); return labels.size >= Math.ceil(roman.lines.length / 2); },
  });
  if (labels.size < Math.ceil(roman.lines.length / 2)) labels = new Map();

  const unlabelledLines = roman.lines.length - labels.size;
  return {
    text: applySpeakerLabels(roman.lines, labels),
    speakerLabels: labels.size === 0 ? 'none' : (unlabelledLines === 0 ? 'all' : 'some'),
    romanised: roman.romanised,
    unlabelledLines,
    problems,
  };
}

/** The Full Transcript in the mode set by VOICE_LABEL_MODE ('off': the words as heard, speakerLabels 'off'). */
export async function buildTranscript(rawText, options = {}) {
  const mode = voiceLabelMode(options.env);
  if (mode === 'off') return { text: String(rawText || '').trim(), speakerLabels: 'off' };
  return mode === 'rewrite' ? buildFullTranscript(rawText, options) : buildNumberedTranscript(rawText, options);
}
