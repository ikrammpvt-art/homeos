/**
 * Rules for putting the written-out pieces of one recording back together. No browser APIs, so they are tested.
 */

export interface PieceLine {
  text: string;
  /** Shown with "(?)" if marked unsure (older saved pieces); gpt-transcribe gives no per-line confidence. */
  unsure: boolean;
}

export interface WrittenPiece {
  index: number;
  lines: PieceLine[];
  /** Language code reported for this piece ("hi", "mr", "en", ...). */
  language?: string;
}

export const UNSURE_MARK = ' (?)';

const LANGUAGE_CODES: Record<string, string> = {
  hindi: 'hi', marathi: 'mr', gujarati: 'gu', bengali: 'bn', punjabi: 'pa', tamil: 'ta',
  telugu: 'te', kannada: 'kn', malayalam: 'ml', urdu: 'ur', english: 'en',
};

/** All pieces in recording order, one line per stretch of speech. */
export function joinPieces(pieces: WrittenPiece[]): string {
  return [...pieces]
    .sort((a, b) => a.index - b.index)
    .flatMap(p => p.lines.map(l => `${l.text.trim()}${l.unsure ? UNSURE_MARK : ''}`))
    .filter(l => l.trim())
    .join('\n');
}

/**
 * The Indian language heard most so far, as a short code ("hi", "mr", ...). English is not counted:
 * it is mixed in anyway.
 */
export function mainLanguage(pieces: WrittenPiece[]): string | null {
  const counts = new Map<string, number>();
  for (const p of pieces) {
    const code = LANGUAGE_CODES[String(p.language || '').toLowerCase()];
    if (!code || code === 'en') continue;
    const words = p.lines.reduce((n, l) => n + l.text.split(/\s+/).filter(Boolean).length, 0);
    counts.set(code, (counts.get(code) || 0) + Math.max(1, words));
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [code, n] of counts) if (n > bestCount) { best = code; bestCount = n; }
  return best;
}

/** Number of lines the doctor should check. */
export function unsureCount(pieces: WrittenPiece[]): number {
  return pieces.reduce((n, p) => n + p.lines.filter(l => l.unsure).length, 0);
}

/** Loudness (root-mean-square) to the 0..1 level the wave and island use: about -46 dB is still, -10 dB is full. */
export function levelFromRms(value: number): number {
  if (!(value > 0)) return 0;
  return Math.min(1, Math.max(0, (20 * Math.log10(value) + 46) / 36));
}
