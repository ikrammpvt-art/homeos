/**
 * Words the speech engine should expect, taken from the clinic's own repertory (data/homeopathy_master.db),
 * and a careful fix for remedy names it mishears.
 */

// Shows Whisper the style we want: Hindi words in English letters, mixed with English.
export const HINGLISH_HINT = 'Namaste, batayiye kya takleef hai? Doctor sahab, do hafte se sar mein dard hai aur raat ko neend nahi aati.';

// Whisper reads only the last 224 prompt tokens. About 20 remedy names, the style hint and 220 characters
// of English-letter context fit; Indian scripts cost several tokens a letter, so such context is cut shorter.
const PROMPT_MAX_CHARS = 700;
const CONTEXT_MAX_CHARS = 220;
const CONTEXT_MAX_CHARS_INDIC = 80;
const PROMPT_REMEDIES = 20;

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

const tailOf = (text, max) => (text.length > max ? text.slice(text.length - max).replace(/^\S*\s/, '') : text);

/**
 * The prompt for one piece of audio: the style hint, the most used remedies, and the end of what was
 * said just before (Whisper uses it to keep spelling and language the same across pieces).
 */
export function whisperPrompt({ remedies = [], context = '', withStyleHint = true } = {}) {
  const raw = String(context || '').replace(/\s+/g, ' ').trim();
  const tail = tailOf(raw, /[^\u0000-\u024F]/.test(raw) ? CONTEXT_MAX_CHARS_INDIC : CONTEXT_MAX_CHARS);
  const head = withStyleHint ? HINGLISH_HINT : '';
  let room = PROMPT_MAX_CHARS - head.length - tail.length - 40;
  const names = [];
  for (const name of new Set(remedies.slice(0, PROMPT_REMEDIES).map(spokenName).filter(Boolean))) {
    if (room - name.length - 2 < 0) break;
    names.push(name);
    room -= name.length + 2;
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
