/**
 * Rules for the OPD Triage & Vitals form. Every measurement is compulsory, and each must be a believable
 * number (a typing slip like 1800 cm is caught). BMI is always worked out from height and weight, never typed.
 */
import type { Vitals } from '../types';

export type VitalsField = 'heightCm' | 'weightKg' | 'bmi' | 'pulseBpm' | 'bpSys' | 'bpDia' | 'rrBpm' | 'spo2Pct' | 'bslR' | 'caseBeforeTaking';

/** Names shown to the receptionist, in the order the fields appear on screen. */
export const VITALS_LABEL: Record<VitalsField, string> = {
  heightCm: 'Height', weightKg: 'Weight', bmi: 'Body Mass Index', pulseBpm: 'Pulse Rate',
  bpSys: 'Blood Pressure (upper)', bpDia: 'Blood Pressure (lower)', rrBpm: 'Respiratory Rate',
  spo2Pct: 'SpO2 Oxygen', bslR: 'Blood Sugar (Random)', caseBeforeTaking: 'Before Case Taking',
};
export const VITALS_ORDER: VitalsField[] = ['heightCm', 'weightKg', 'bmi', 'pulseBpm', 'bpSys', 'bpDia', 'rrBpm', 'spo2Pct', 'bslR', 'caseBeforeTaking'];

/** Believable limits: [lowest, highest, unit]. Outside these the number is almost certainly a typing slip. */
export const VITALS_RANGE: Record<Exclude<VitalsField, 'bmi' | 'caseBeforeTaking'>, [number, number, string]> = {
  heightCm: [30, 250, 'cm'], weightKg: [1, 300, 'kg'], pulseBpm: [20, 250, 'bpm'],
  bpSys: [50, 260, 'mmHg'], bpDia: [30, 160, 'mmHg'], rrBpm: [4, 80, 'breaths/min'],
  spo2Pct: [50, 100, '%'], bslR: [10, 800, 'mg/dL'],
};
export const OBSERVATION_MIN_LETTERS = 3;
/** The note is a short observation, not a case history; the same limit is used on every screen. */
export const CASE_BEFORE_TAKING_MAX = 1000;

/** What to enter, in plain words, for the "Enter the ..." message. */
const VITALS_NOUN: Record<keyof typeof VITALS_RANGE, string> = {
  heightCm: 'height', weightKg: 'weight', pulseBpm: 'pulse rate', bpSys: 'upper blood pressure',
  bpDia: 'lower blood pressure', rrBpm: 'respiratory rate', spo2Pct: 'SpO2 oxygen level', bslR: 'random blood sugar',
};

/** BMI to one decimal, or '' until both height and weight are believable numbers (a slip like 1800 cm gives no BMI). */
export function calcBmi(heightCm: number | '' | string, weightKg: number | '' | string): number | '' {
  const h = Number(heightCm), w = Number(weightKg);
  if (!Number.isFinite(h) || !Number.isFinite(w) || h <= 0 || w <= 0) return '';
  if (h < VITALS_RANGE.heightCm[0] || h > VITALS_RANGE.heightCm[1] || w < VITALS_RANGE.weightKg[0] || w > VITALS_RANGE.weightKg[1]) return '';
  const m = h / 100;
  return Number((w / (m * m)).toFixed(1));
}

const filled = (v: unknown) => v !== '' && v !== null && v !== undefined && String(v).trim() !== '';

/**
 * The one rule for the "Before Case Taking" note, shared by the OPD form, the patient intake
 * forms and the consultation gate. Returns '' when the note is usable, else a plain message.
 */
export function caseBeforeTakingProblem(value: unknown): string {
  const note = String(value ?? '');
  if (!note.trim()) return 'Write what you observed before case taking.';
  if ((note.match(/\p{L}/gu) || []).length < OBSERVATION_MIN_LETTERS) {
    return 'Write a short observation in words (at least 3 letters).';
  }
  return '';
}

export type VitalsErrors = Partial<Record<VitalsField, string>>;

export function validateVitals(v: Partial<Vitals> | null | undefined): VitalsErrors {
  const vit = v || {};
  const errors: VitalsErrors = {};
  for (const f of Object.keys(VITALS_RANGE) as (keyof typeof VITALS_RANGE)[]) {
    const raw = vit[f];
    const [lo, hi, unit] = VITALS_RANGE[f];
    // Blood Sugar (R) is optional: only validate if a value was entered
    if (f === 'bslR' && !filled(raw)) continue;
    if (!filled(raw)) { errors[f] = `Enter the ${VITALS_NOUN[f]}.`; continue; }
    const n = Number(raw);
    if (!Number.isFinite(n) || n < lo || n > hi) errors[f] = `${VITALS_LABEL[f]} must be between ${lo} and ${hi} ${unit}.`;
  }
  if (!errors.bpSys && !errors.bpDia && Number(vit.bpSys) <= Number(vit.bpDia)) {
    errors.bpSys = 'The upper blood pressure must be higher than the lower one.';
  }
  if (!errors.heightCm && !errors.weightKg) {
    if (!calcBmi(vit.heightCm ?? '', vit.weightKg ?? '')) errors.bmi = 'BMI could not be calculated. Check height and weight.';
  } else {
    errors.bmi = 'BMI is calculated from height and weight. Enter both first.';
  }
  const noteProblem = caseBeforeTakingProblem(vit.caseBeforeTaking);
  if (noteProblem) errors.caseBeforeTaking = noteProblem;
  return errors;
}

/**
 * Messages to show while the person is still typing: only for boxes that already hold something wrong
 * (an impossible number), never "Enter the ..." for boxes not reached yet.
 */
export function liveVitalsErrors(v: Partial<Vitals> | null | undefined): VitalsErrors {
  const vit = v || {};
  const all = validateVitals(vit);
  const live: VitalsErrors = {};
  for (const f of Object.keys(VITALS_RANGE) as (keyof typeof VITALS_RANGE)[]) {
    if (all[f] && filled(vit[f])) live[f] = all[f];
  }
  return live;
}

/** Fields that are wrong, in on-screen order. */
export const missingFields = (errors: VitalsErrors): VitalsField[] => VITALS_ORDER.filter(f => errors[f]);

/** One sentence for the summary above the buttons. */
export function vitalsSummary(errors: VitalsErrors): string {
  const names = missingFields(errors).map(f => VITALS_LABEL[f]);
  if (!names.length) return '';
  return `Complete all vitals before continuing. Needs attention: ${names.join(', ')}.`;
}

/**
 * Keys a vitals number box accepts: digits, a decimal point where the field allows one, and editing or
 * navigation keys (Backspace, arrows, Tab, shortcuts). Some browsers let letters into number boxes;
 * this keeps "wwww" out everywhere.
 */
export function allowNumberKey(key: string, decimal: boolean, withShortcut = false): boolean {
  if (withShortcut || key.length > 1) return true;
  if (/^[0-9]$/.test(key)) return true;
  return decimal && key === '.';
}

/** True when pasted text is a plain number this field can hold (no letters, signs or spaces). */
export function isCleanNumber(text: string, decimal: boolean): boolean {
  return (decimal ? /^\d+(\.\d+)?$/ : /^\d+$/).test(text.trim());
}
