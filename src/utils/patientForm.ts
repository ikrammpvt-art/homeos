/**
 * Rules for the patient registration form. Two kinds of help:
 *  - "clean" functions run while typing, so junk characters never get into a field;
 *  - validatePatientForm runs on Save and returns a plain message per field that is still wrong.
 */
import type { AgeUnit } from '../types';

export type PatientField = 'firstName' | 'middleName' | 'surname' | 'guardianName' | 'mothersName' | 'age' | 'dob' | 'phone' | 'address' | 'city' | 'refByDoctor';

const collapse = (s: string) => s.replace(/\s{2,}/g, ' ');

/** Letters of any language (Hindi, Marathi, English), spaces, dot, apostrophe and hyphen. No digits or symbols. */
export function cleanName(raw: string, max = 40): string {
  return collapse(String(raw ?? '').replace(/[^\p{L}\p{M} .'-]/gu, '')).replace(/^\s+/, '').slice(0, max);
}

/** Address: ordinary text, numbers and , . / # - ( ) allowed; control characters and other symbols removed. */
export function cleanAddress(raw: string, max = 200): string {
  return collapse(String(raw ?? '').replace(/[^\p{L}\p{M}\p{N} ,./#()'&-]/gu, '')).replace(/^\s+/, '').slice(0, max);
}

/** While typing a phone number: digits only, with one optional + at the start. */
export function cleanPhone(raw: string): string {
  const s = String(raw ?? '').trim();
  const plus = s.startsWith('+') ? '+' : '';
  return (plus + s.replace(/\D/g, '')).slice(0, 13);
}

/** The 10-digit Indian mobile number inside what was typed (+91 / 91 / 0 in front are removed), or '' if none. */
export function indianMobile(raw: string): string {
  const text = String(raw ?? '').trim();
  let d = text.replace(/\D/g, '');
  // With a "+", only an Indian number (+91 and exactly 10 more digits) counts.
  if (text.startsWith('+')) return /^91[6-9]\d{9}$/.test(d) ? d.slice(2) : '';
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : '';
}

export function phoneProblem(raw: string): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  if (!indianMobile(s)) return 'Enter a 10-digit mobile number (it starts with 6, 7, 8 or 9).';
  if (/^(\d)\1{9}$/.test(indianMobile(s))) return 'This does not look like a real mobile number.';
  return '';
}

const AGE_MAX: Record<AgeUnit, number> = { Years: 120, Months: 24, Days: 31 };

export interface PatientFormValues {
  firstName: string; middleName: string; surname: string; guardianName: string; mothersName: string;
  age: number | ''; ageUnit: AgeUnit; dob: string; phone: string; address: string; city: string; refByDoctor: string;
}

export function validatePatientForm(v: PatientFormValues, today = new Date().toISOString().slice(0, 10)): Partial<Record<PatientField, string>> {
  const errors: Partial<Record<PatientField, string>> = {};
  const hasLetter = (s: string) => /\p{L}/u.test(s);
  if (!v.firstName.trim()) errors.firstName = 'Enter the first name.';
  else if (!hasLetter(v.firstName)) errors.firstName = 'The first name needs letters.';
  if (!v.surname.trim()) errors.surname = 'Enter the surname.';
  else if (!hasLetter(v.surname)) errors.surname = 'The surname needs letters.';
  for (const f of ['middleName', 'guardianName', 'mothersName'] as const) {
    if (v[f].trim() && !hasLetter(v[f])) errors[f] = 'Use letters only.';
  }
  if (!v.dob) {
    if (v.age === '' || v.age === null || v.age === undefined) errors.age = 'Enter the age or the date of birth.';
    else if (!Number.isInteger(Number(v.age)) || Number(v.age) < 0 || Number(v.age) > AGE_MAX[v.ageUnit]) {
      errors.age = `Age must be between 0 and ${AGE_MAX[v.ageUnit]} ${v.ageUnit.toLowerCase()}.`;
    }
  } else if (!/^\d{4}-\d{2}-\d{2}$/.test(v.dob) || v.dob > today || v.dob < '1900-01-01') {
    errors.dob = 'Enter a real date of birth (not in the future).';
  }
  const phone = phoneProblem(v.phone);
  if (phone) errors.phone = phone;
  if (v.city.trim() && !hasLetter(v.city)) errors.city = 'Use letters for the city.';
  if (v.refByDoctor.trim() && !hasLetter(v.refByDoctor)) errors.refByDoctor = 'Use letters for the name.';
  return errors;
}

/** The order fields appear on screen, so the first wrong one gets the cursor. */
export const FIELD_ORDER: PatientField[] = ['firstName', 'middleName', 'surname', 'guardianName', 'mothersName', 'age', 'dob', 'phone', 'address', 'city', 'refByDoctor'];
