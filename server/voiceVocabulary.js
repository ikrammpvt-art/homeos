/**
 * Words the speech engine should expect, taken from the clinic's own repertory (data/homeopathy_master.db),
 * and a careful fix for remedy names it mishears.
 */

// Shows Whisper the style we want: Hindi / Marathi in Devanagari, English words in English letters, as
// people really mix them. Whisper learned Hindi from Devanagari text; asked for Hindi in English letters it
// guesses spellings sound by sound ("mre mra mim ikram hr") and gets most words wrong. The Devanagari is put
// into English letters afterwards (Gemini, or the transliterator in the browser), so the case paper still
// reads in English letters.
export const CODE_MIXED_HINT = 'नमस्ते डॉक्टर, दो हफ्ते से सिर में दर्द है और acidity की problem है।';

// Whisper reads only the last 224 prompt tokens, and a longer prompt can be refused. Token use is estimated
// on the safe side: about 3.5 English letters per token, up to 1.5 tokens for each Indian-script letter.
const PROMPT_MAX_TOKENS = 190;
const CONTEXT_MAX_TOKENS = 90;
const PROMPT_REMEDIES = 20;

export function estimateWhisperTokens(text) {
  let latin = 0;
  let other = 0;
  for (const ch of String(text || '')) {
    if (ch.codePointAt(0) <= 0x024f) latin++;
    else other++;
  }
  return Math.ceil(latin / 3.5 + other * 1.5);
}

let cache = null;

/** The most used remedies (by rubric count) with their full names, most used first. */
export function loadRemedyVocabulary(database, limit = 400) {
  if (cache && cache.limit >= limit) return cache.names.slice(0, limit);
  let names = [];
  try {
    names = database.prepare(
      `SELECT r.name AS name FROM rubric_remedies rr JOIN remedies r ON r.id = rr.remedy_id
       GROUP BY rr.remedy_id ORDER BY COUNT(*) DESC LIMIT ?`,
    ).all(limit).map(r => String(r.name || '').trim()).filter(Boolean);
  } catch (err) {
    console.warn(`[AI Voice] remedy list unavailable: ${err.message}`);
  }
  cache = { limit, names };
  return names;
}

export function resetRemedyVocabulary() { cache = null; }

/** Short name the doctor says aloud: "Lycopodium Clavatum" -> "Lycopodium", "Nux Vomica" stays. */
export function spokenName(name) {
  const words = String(name || '').trim().split(/\s+/);
  if (words.length <= 1) return words[0] || '';
  const twoWord = /^(nux|natrium|kali|kalium|calcarea|carbo|china|mercurius|rhus|arsenicum|acidum|ferrum|magnesia|magnesium|baryta|ammonium|hepar|cuprum|aurum|zincum|plumbum|veratrum|aconitum|nitricum|phosphoricum|cocculus)$/i;
  return twoWord.test(words[0]) ? `${words[0]} ${words[1]}` : words[0];
}

/** The end of `text` that fits in `maxTokens`, starting at a whole word. */
function tailWithin(text, maxTokens) {
  if (estimateWhisperTokens(text) <= maxTokens) return text;
  const words = text.split(' ');
  const kept = [];
  let used = 0;
  for (let i = words.length - 1; i >= 0; i--) {
    const cost = estimateWhisperTokens(`${words[i]} `);
    if (used + cost > maxTokens) break;
    kept.unshift(words[i]);
    used += cost;
  }
  return kept.join(' ');
}

/**
 * The prompt for one piece of audio: the style hint, the most used remedies, and the end of what was
 * said just before (Whisper uses it to keep spelling and language the same across pieces). The context
 * goes last because Whisper pays most attention to the words nearest the audio.
 */
export function whisperPrompt({ remedies = [], context = '', withStyleHint = true } = {}) {
  const raw = String(context || '').replace(/\s+/g, ' ').trim();
  const head = withStyleHint ? CODE_MIXED_HINT : '';
  const tail = tailWithin(raw, Math.min(CONTEXT_MAX_TOKENS, PROMPT_MAX_TOKENS - estimateWhisperTokens(head)));
  let room = PROMPT_MAX_TOKENS - estimateWhisperTokens(head) - estimateWhisperTokens(tail) - 12;
  const names = [];
  for (const name of new Set(remedies.slice(0, PROMPT_REMEDIES).map(spokenName).filter(Boolean))) {
    const cost = estimateWhisperTokens(`${name}, `);
    if (room - cost < 0) break;
    names.push(name);
    room -= cost;
  }
  const parts = [head, names.length ? `Remedies: ${names.join(', ')}. Potency 30, 200, 1M.` : '', tail];
  return parts.filter(Boolean).join(' ');
}

// A potency right after a word marks it as a remedy name: "30", "200", "1M", "30C", "6X", "LM1", "Q".
const POTENCY = /^(\d{1,4}\s?(c|ch|x|k)?|[0-9]{1,2}m|cm|lm\s?\d{0,2}|q|mt)$/i;

function editDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < best) best = cur[j];
    }
    if (best > max) return max + 1;
    prev.splice(0, prev.length, ...cur);
  }
  return prev[b.length];
}

/** Index of spoken remedy first words, built once per remedy list. */
export function buildRemedyIndex(remedies) {
  const byKey = new Map();
  for (const name of remedies) {
    const first = spokenName(name).split(' ')[0];
    const key = first.toLowerCase();
    if (key.length >= 5 && !byKey.has(key)) byKey.set(key, first);
  }
  return byKey;
}

/**
 * Corrects a misheard remedy name, but only for a word directly followed by a potency ("palsatila 200"),
 * because an ordinary word next to a number is rare. Words shorter than 5 letters are never changed.
 */
export function correctRemedyNames(text, index) {
  if (!index || index.size === 0) return String(text || '');
  return String(text || '').split('\n').map(line => {
    const words = line.split(/(\s+)/);
    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      if (/^\s+$/.test(word) || !word) continue;
      let k = i + 1;
      while (k < words.length && /^\s+$/.test(words[k])) k++;
      const next = (words[k] || '').replace(/[.,;:!?]+$/, '');
      if (!POTENCY.test(next)) continue;
      const clean = word.replace(/[^\p{L}]/gu, '');
      if (clean.length < 5 || /[^a-z]/i.test(clean)) continue;
      const key = clean.toLowerCase();
      if (index.has(key)) continue;
      const max = key.length >= 8 ? 2 : 1;
      let best = null;
      let bestDist = max + 1;
      for (const [candidate, display] of index) {
        const d = editDistance(key, candidate, max);
        if (d < bestDist) { best = display; bestDist = d; }
      }
      if (best) words[i] = word.replace(clean, best);
    }
    return words.join('');
  }).join('\n');
}
