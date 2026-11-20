/**
 * Typo-tolerant search used by every search box in the app.
 *
 * Each typed word must match some word of the record (any order). A word matches, from best to
 * weakest: exactly, as the start of a word, by sound (Indian name spellings such as Mohammad /
 * Muhammed, Sunita / Suneeta), with a few typing mistakes, or inside a longer word.
 * Records are indexed once by their distinct words, so a keystroke only scans the vocabulary.
 */

export interface SearchField {
  /** Shown as the reason for a match ("phone", "city"). */
  key: string;
  text: string | number | null | undefined;
  /** 1 for the main field (name); lower for fields that should rank below a name match. */
  weight?: number;
  /** Phone numbers: matched as one digit string, ignoring spaces, +91 and a leading 0. */
  phone?: boolean;
}

export interface SearchHit<T> {
  item: T;
  score: number;
  /** The field that matched best (as a one-item list). */
  matchedFields: string[];
}

interface Posting { rec: number; field: number; weight: number; }
interface VocabEntry { word: string; sound: string; numeric: boolean; postings: Posting[]; }

export interface SearchIndex<T> {
  items: T[];
  fields: SearchField[][];
  vocab: VocabEntry[];
  /** Fast paths for the common exact and sound-alike query cases. */
  exact: Map<string, VocabEntry>;
  prefixes: Map<string, VocabEntry[]>;
  sounds: Map<string, VocabEntry[]>;
}

/** Lower case, accents and punctuation removed, single spaces. */
export function normalize(text: unknown): string {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export const words = (text: unknown): string[] => normalize(text).split(' ').filter(Boolean);

/** Digits only, without a +91 / 91 country code or trunk 0 on Indian mobile numbers. */
export function phoneDigits(text: unknown): string {
  let d = String(text ?? '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return d;
}

/**
 * A sound key for Latin-script names: spellings that sound alike get the same key.
 * mohammad / muhammed / mohamed -> "mhmd"; sunita / suneeta -> "snt"; ekram / ikram -> "akrm".
 */
export function soundKey(word: string): string {
  let w = normalize(word).replace(/ /g, '');
  if (!/^[a-z]+$/.test(w)) return w;
  w = w
    .replace(/ph/g, 'f').replace(/ck/g, 'k').replace(/q/g, 'k').replace(/x/g, 'ks')
    .replace(/z/g, 'j').replace(/w/g, 'v').replace(/sh/g, 's')
    .replace(/([kgcjtdpb])h/g, '$1')
    .replace(/(.)\1+/g, '$1')
    .replace(/y/g, 'i');
  const first = /[aeiou]/.test(w[0]) ? 'a' : w[0];
  return first + w.slice(1).replace(/[aeiouh]/g, '');
}

/** Damerau-Levenshtein distance (a swap of two letters counts as one), stopping above `max`. */
export function editDistance(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const rows: number[][] = [];
  for (let i = 0; i <= a.length; i++) {
    rows[i] = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      if (i === 0) { rows[0][j] = j; continue; }
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, rows[i - 2][j - 2] + 1);
      rows[i][j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (i > 0 && rowMin > max) return max + 1;
  }
  return rows[a.length][b.length];
}

/** Typing mistakes allowed for a typed word of this length. Short words must be exact. */
export const allowedTypos = (length: number): number => (length <= 3 ? 0 : length <= 5 ? 1 : 2);

/** How well one typed word matches one indexed word, 0 to 100. */
export function wordScore(typed: string, typedSound: string, entry: Pick<VocabEntry, 'word' | 'sound' | 'numeric'>): number {
  const w = entry.word;
  if (w === typed) return 100;
  if (w.startsWith(typed)) return 90;
  if (entry.numeric || /^\d+$/.test(typed)) {
    // Numbers: start or inside only, plus one slip in a long number (a phone typed with one wrong digit).
    if (typed.length >= 4 && w.includes(typed)) return 50;
    if (typed.length >= 8 && editDistance(typed, w, 1) <= 1) return 45;
    return 0;
  }
  if (typed.length >= 3 && typedSound.length >= 2) {
    if (typedSound === entry.sound && editDistance(typed, w, Math.ceil(typed.length * 0.4)) <= Math.ceil(typed.length * 0.4)) return 80;
  }
  const max = allowedTypos(typed.length);
  if (max > 0) {
    const d = editDistance(typed, w, max);
    if (d <= max) return 70 - d * 10;
    // Half-typed word with a slip: compare with the start of the indexed word.
    if (w.length > typed.length) {
      const dp = editDistance(typed, w.slice(0, typed.length), max);
      if (dp <= max) return 60 - dp * 10;
    }
  }
  if (typed.length >= 4 && w.includes(typed)) return 40;
  return 0;
}

export function buildSearchIndex<T>(items: T[], getFields: (item: T) => SearchField[]): SearchIndex<T> {
  const byWord = new Map<string, VocabEntry>();
  const fields = items.map(getFields);
  fields.forEach((list, rec) => {
    list.forEach((f, field) => {
      const tokens = f.phone ? [phoneDigits(f.text)].filter(d => d.length >= 3) : words(f.text);
      for (const word of new Set(tokens)) {
        let entry = byWord.get(word);
        if (!entry) {
          entry = { word, sound: soundKey(word), numeric: /^\d+$/.test(word), postings: [] };
          byWord.set(word, entry);
        }
        entry.postings.push({ rec, field, weight: f.weight ?? 1 });
      }
    });
  });
  const vocab = [...byWord.values()];
  const exact = new Map(vocab.map(entry => [entry.word, entry]));
  const prefixes = new Map<string, VocabEntry[]>();
  const sounds = new Map<string, VocabEntry[]>();
  for (const entry of vocab) {
    for (let length = 1; length <= entry.word.length; length++) {
      const prefix = entry.word.slice(0, length);
      const list = prefixes.get(prefix);
      if (list) list.push(entry);
      else prefixes.set(prefix, [entry]);
    }
    const list = sounds.get(entry.sound);
    if (list) list.push(entry);
    else sounds.set(entry.sound, [entry]);
  }
  return { items, fields, vocab, exact, prefixes, sounds };
}

/** The typed words; a query that looks like a phone number becomes one digit string. */
export function queryWords(query: string): string[] {
  const q = String(query ?? '').trim();
  if (/^[\d\s+()-]+$/.test(q) && q.replace(/\D/g, '').length >= 4) return [phoneDigits(q)];
  return [...new Set(words(q))];
}

/** Best matches first. Every typed word must match; ties keep the original order. */
export function searchIndex<T>(index: SearchIndex<T>, query: string, limit = 50): SearchHit<T>[] {
  const typed = queryWords(query);
  if (typed.length === 0) return [];
  // Flat arrays, not maps: common words in visit notes can have tens of thousands of postings.
  const n = index.items.length, T = typed.length;
  const best = new Float32Array(n * T);          // best weighted score per record and typed word
  const topScore = new Float32Array(n);          // best single field per record, for "matched in"
  const topField = new Int16Array(n).fill(-1);
  const seen = new Uint8Array(n);
  const touched: number[] = [];
  typed.forEach((t, ti) => {
    const sound = soundKey(t);
    const fast = [
      ...(index.exact.get(t) ? [index.exact.get(t)!] : []),
      ...(index.prefixes.get(t) || []),
      ...(index.sounds.get(sound) || []),
    ];
    const candidates = [...new Set(fast)];
    let matchedForWord = false;
    const scoreEntries = (entries: VocabEntry[]) => {
      for (const entry of entries) {
      const s = wordScore(t, sound, entry);
      if (!s) continue;
      matchedForWord = true;
      for (const { rec, field, weight } of entry.postings) {
        const w = s * weight;
        const at = rec * T + ti;
        if (w > best[at]) best[at] = w;
        if (w > topScore[rec]) { topScore[rec] = w; topField[rec] = field; }
        if (!seen[rec]) { seen[rec] = 1; touched.push(rec); }
      }
      }
    };
    // Exact/sound candidates cover the normal case. If they do not produce a match, retain the
    // original typo-tolerant behavior by scanning the complete vocabulary as a fallback.
    scoreEntries(candidates.length ? candidates : index.vocab);
    if (!matchedForWord && candidates.length) {
      scoreEntries(index.vocab);
    }
  });
  const hits: (SearchHit<T> & { rec: number })[] = [];
  for (const rec of touched) {
    let sum = 0, all = true;
    for (let ti = 0; ti < T; ti++) { const v = best[rec * T + ti]; if (v === 0) { all = false; break; } sum += v; }
    if (!all) continue;
    hits.push({ rec, item: index.items[rec], score: sum / T, matchedFields: [index.fields[rec][topField[rec]].key] });
  }
  return hits
    .sort((a, b) => b.score - a.score || a.rec - b.rec)
    .slice(0, limit)
    .map(({ item, score, matchedFields }) => ({ item, score, matchedFields }));
}

/** One-off filter for small lists: items matching the query, best first; all items when the query is empty. */
export function fuzzyFilter<T>(items: T[], query: string, getFields: (item: T) => SearchField[]): T[] {
  if (!String(query ?? '').trim()) return items;
  return searchIndex(buildSearchIndex(items, getFields), query, items.length).map(h => h.item);
}

/** True when this displayed word matches one of the typed words (for highlighting). */
export function wordMatchesQuery(word: string, query: string): boolean {
  const w = normalize(word).replace(/ /g, '');
  if (!w) return false;
  const entry = { word: w, sound: soundKey(w), numeric: /^\d+$/.test(w) };
  return queryWords(query).some(t => wordScore(t, soundKey(t), entry) >= 60);
}
