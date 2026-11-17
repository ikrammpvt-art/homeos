import type { MenstrualHistory } from '../types';

export const OTHER = 'Other';
export const CYCLE_OPTIONS = ['28 days', '30 days', '35 days', 'Irregular', OTHER];
export const BLEEDING_OPTIONS = ['3 days', '5 days', '7 days', OTHER];
export const FLOW_OPTIONS = ['Scanty', 'Normal', 'Heavy'];

export type GpalKey = 'gravida' | 'para' | 'abortions' | 'living';

export const GPAL_FIELDS: { key: GpalKey; letter: string; name: string; help: string }[] = [
  { key: 'gravida', letter: 'G', name: 'Gravida', help: 'Gravida: total number of pregnancies, including any current one.' },
  { key: 'para', letter: 'P', name: 'Para', help: 'Para: number of pregnancies that reached viability (about 20 weeks or more), whether the baby lived or not.' },
  { key: 'abortions', letter: 'A', name: 'Abortions', help: 'Abortions: number of pregnancies that ended before viability, spontaneous or induced.' },
  { key: 'living', letter: 'L', name: 'Living', help: 'Living: number of children who are alive now.' },
];

export const CUSTOM_TEXT_MAX = 40;
export const NOTES_MAX = 1000;

/** Keeps only whole, non-negative numbers: digits only, no leading zeros, at most 2 digits. */
export function cleanCount(raw: string): string {
  const digits = String(raw ?? '').replace(/\D/g, '').slice(0, 2);
  return digits === '' ? '' : String(Number(digits));
}

/** Today as YYYY-MM-DD in the browser's own time zone (toISOString would use UTC and be a day behind in the early IST morning). */
export function localToday(now: Date = new Date()): string {
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${m}-${d}`;
}

export type LmpProblem = '' | 'future' | 'invalid' | 'too-old';

/** '' when the value is empty or a real calendar date between 1900 and today. */
export function lmpProblem(value: string, today: string = localToday()): LmpProblem {
  const v = String(value ?? '').trim();
  if (!v) return '';
  const hit = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!hit) return 'invalid';
  const [y, m, d] = [Number(hit[1]), Number(hit[2]), Number(hit[3])];
  if (y < 1900) return 'too-old'; // checked first: Date.UTC maps years 0-99 to 19xx
  const real = new Date(Date.UTC(y, m - 1, d));
  if (real.getUTCFullYear() !== y || real.getUTCMonth() !== m - 1 || real.getUTCDate() !== d) return 'invalid';
  return v > today ? 'future' : '';
}

export function lmpMessage(problem: LmpProblem): string {
  if (problem === 'future') return 'LMP cannot be a future date.';
  if (problem === 'too-old') return 'Enter a date from 1900 onward.';
  if (problem === 'invalid') return 'Enter a valid date.';
  return '';
}

/** 'Other' with typed text shows the text; 'Other' alone stays 'Other'. */
export function resolveChoice(choice: string | undefined, other: string | undefined): string {
  const c = String(choice ?? '').trim();
  if (c !== OTHER) return c;
  return String(other ?? '').trim() || OTHER;
}

/** Soft warning only: every pregnancy ends as a birth or an abortion, so P + A can never exceed G. */
export function gpalWarning(m: MenstrualHistory | undefined): string {
  const g = parseCount(m?.gravida);
  const p = parseCount(m?.para);
  const a = parseCount(m?.abortions);
  if (g === null || (p === null && a === null)) return '';
  if ((p ?? 0) + (a ?? 0) > g) return 'Para plus abortions is more than gravida. Please check the numbers.';
  return '';
}

function parseCount(v: string | undefined): number | null {
  const s = String(v ?? '').trim();
  return /^\d+$/.test(s) ? Number(s) : null;
}

/** DD-MM-YYYY for display; anything that is not a stored ISO date is returned as typed. */
export function formatLmp(value: string | undefined): string {
  const v = String(value ?? '').trim();
  const hit = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  return hit ? `${hit[3]}-${hit[2]}-${hit[1]}` : v;
}

export interface MenstrualSummaryItem {
  label: string;
  value: string;
}

export interface MenstrualSummary {
  notApplicable: boolean;
  items: MenstrualSummaryItem[];
}

/** What to show in the case paper and past visits. Returns null when nothing was recorded. */
export function menstrualSummary(m: MenstrualHistory | undefined | null): MenstrualSummary | null {
  if (!m || typeof m !== 'object') return null;
  if (m.notApplicable) return { notApplicable: true, items: [] };
  const items: MenstrualSummaryItem[] = [];
  const add = (label: string, value: string) => {
    if (value) items.push({ label, value });
  };
  add('LMP', formatLmp(m.lmp));
  add('LMP details', String(m.lmpNotes ?? '').trim());
  add('Cycle length', resolveChoice(m.cycleLength, m.cycleLengthOther));
  add('Bleeding duration', resolveChoice(m.bleedingDuration, m.bleedingDurationOther));
  add('Flow', String(m.flow ?? '').trim());
  add('Flow details', String(m.flowNotes ?? '').trim());
  const gpal = GPAL_FIELDS.map(f => {
    const v = String(m[f.key] ?? '').trim();
    return v ? `${f.letter}${v}` : '';
  }).filter(Boolean);
  add('GPAL', gpal.join(' '));
  return items.length ? { notApplicable: false, items } : null;
}
