import type { AgeUnit } from '../types';

/**
 * Age helpers. The date of birth is the source of truth: when a patient has one, the age shown
 * everywhere is worked out from it, so the OPD desk, case paper, print and timeline always agree.
 * The age number saved on the patient is only a fallback for patients without a date of birth.
 */

export interface AgeValue {
  age: number;
  unit: AgeUnit;
}

interface AgeSource {
  age?: number | string | null;
  ageUnit?: AgeUnit | string | null;
  dob?: string | null;
}

const DOB_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Parses "YYYY-MM-DD" as a calendar date (no time zone shifts). Returns null when it is not a real date. */
function parseDob(dob: string | null | undefined): { y: number; m: number; d: number } | null {
  const match = DOB_RE.exec(String(dob || '').trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) return null;
  return { y, m, d };
}

/**
 * Age from a date of birth: whole years from 1 year old, whole months from 1 month, otherwise days.
 * Returns null for a missing, invalid or future date of birth.
 */
export function ageFromDob(dob: string | null | undefined, today: Date = new Date()): AgeValue | null {
  const b = parseDob(dob);
  if (!b) return null;
  const ty = today.getFullYear();
  const tm = today.getMonth() + 1;
  const td = today.getDate();

  let months = (ty - b.y) * 12 + (tm - b.m);
  if (td < b.d) months -= 1;
  if (months < 0) return null;
  if (months >= 12) return { age: Math.floor(months / 12), unit: 'Years' };
  if (months >= 1) return { age: months, unit: 'Months' };

  const days = Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(b.y, b.m - 1, b.d)) / 86_400_000);
  return days < 0 ? null : { age: days, unit: 'Days' };
}

/** The age to use for a patient: from the date of birth when there is one, else the saved number. */
export function patientAge(p: AgeSource, today: Date = new Date()): AgeValue | null {
  const fromDob = ageFromDob(p.dob, today);
  if (fromDob) return fromDob;
  const n = Number(p.age);
  if (!Number.isFinite(n) || n <= 0) return null;
  const unit: AgeUnit = p.ageUnit === 'Months' || p.ageUnit === 'Days' ? p.ageUnit : 'Years';
  return { age: n, unit };
}

/** Whole years, or null when unknown. Babies under a year give 0. */
export function ageInYears(p: AgeSource, today: Date = new Date()): number | null {
  const a = patientAge(p, today);
  if (!a) return null;
  if (a.unit === 'Years') return a.age;
  return 0;
}

/** "25 Years", "8 Months", "1 Year", or "" when unknown. */
export function formatAge(p: AgeSource, today: Date = new Date()): string {
  const a = patientAge(p, today);
  if (!a) return '';
  const unit = a.age === 1 ? a.unit.replace(/s$/, '') : a.unit;
  return `${a.age} ${unit}`;
}

/** "25y", "8m", "12d", or "" when unknown. For crowded lists. */
export function formatAgeShort(p: AgeSource, today: Date = new Date()): string {
  const a = patientAge(p, today);
  if (!a) return '';
  return `${a.age}${a.unit === 'Years' ? 'y' : a.unit === 'Months' ? 'm' : 'd'}`;
}
