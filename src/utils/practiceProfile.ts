/**
 * Doctor and clinic details that print on prescriptions (migration 0023).
 * Pure helpers only, so the rules can be unit tested without a browser or database.
 */

export interface DoctorProfileData {
  fullName: string;
  qualification: string;
  registrationNo: string;
}

export interface ClinicProfileData {
  clinicId: string;
  name: string;
  address: string;
  phone: string;
  email: string;
  website: string;
}

export interface PracticeProfileValues {
  doctorName: string;
  qualification: string;
  registrationNo: string;
  clinicName: string;
  clinicAddress: string;
  clinicPhone: string;
  clinicEmail: string;
  clinicWebsite: string;
}

export const EMPTY_DOCTOR_PROFILE: DoctorProfileData = { fullName: '', qualification: '', registrationNo: '' };

export const EMPTY_CLINIC_PROFILE: ClinicProfileData = {
  clinicId: '',
  name: '',
  address: '',
  phone: '',
  email: '',
  website: '',
};

/** Values people type as "nothing" in a medical paper record. */
const EMPTY_MARKS = new Set(['', '-', '--', '—', '–', 'n/a', 'na', 'nil', 'none']);

export function cleanProfileText(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

/** Free-text fields keep line breaks; only the ends are trimmed. */
export function cleanMultiline(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\r\n/g, '\n').trim() : '';
}

export function hasProfileValue(value: unknown): boolean {
  if (typeof value === 'number') return Number.isFinite(value) && value !== 0;
  const text = String(value ?? '').trim();
  return !EMPTY_MARKS.has(text.toLowerCase());
}

/** The sign-in name, unless it is really an email address (some accounts have no name set). */
export function profileFallbackName(value: unknown): string {
  const text = cleanProfileText(value);
  return text.includes('@') ? '' : text;
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());
}

export function isValidPhone(value: string): boolean {
  const digits = value.replace(/\D/g, '');
  return digits.length >= 6 && digits.length <= 15;
}

export function valuesFromProfiles(
  doctor: DoctorProfileData,
  clinic: ClinicProfileData,
  fallbackDoctorName = '',
  fallbackClinicName = ''
): PracticeProfileValues {
  return {
    doctorName: cleanProfileText(doctor.fullName) || cleanProfileText(fallbackDoctorName),
    qualification: cleanProfileText(doctor.qualification),
    registrationNo: cleanProfileText(doctor.registrationNo),
    clinicName: cleanProfileText(clinic.name) || cleanProfileText(fallbackClinicName),
    clinicAddress: cleanMultiline(clinic.address),
    clinicPhone: cleanProfileText(clinic.phone),
    clinicEmail: cleanProfileText(clinic.email),
    clinicWebsite: cleanProfileText(clinic.website),
  };
}

/** The clinic block a prescription letterhead needs. Only the owner can fill it in. */
export function missingClinicProfileFields(values: PracticeProfileValues): string[] {
  const missing: string[] = [];
  if (!cleanProfileText(values.clinicName)) missing.push('Clinic name');

  const address = cleanMultiline(values.clinicAddress);
  if (!address) missing.push('Clinic address');

  const phone = cleanProfileText(values.clinicPhone);
  if (!phone) missing.push('Clinic phone number');
  else if (!isValidPhone(phone)) missing.push('A valid clinic phone number');

  const email = cleanProfileText(values.clinicEmail);
  if (!email) missing.push('Clinic email address');
  else if (!isValidEmail(email)) missing.push('A valid clinic email address');

  return missing;
}

/** Labels of the details a prescription cannot be printed correctly without. */
export function missingRequiredProfileFields(values: PracticeProfileValues): string[] {
  const missing: string[] = [];
  if (!cleanProfileText(values.doctorName)) missing.push('Your full name');
  return missing.concat(missingClinicProfileFields(values));
}

/** Same rule for the qualification / registration / website lines. */
export function optionalProfileProblem(values: PracticeProfileValues): string {
  const website = cleanProfileText(values.clinicWebsite);
  if (website && website.length > 200) return 'The clinic website is too long (200 characters at most).';
  if (website && !/^(https?:\/\/)?[^\s.]+\.[^\s]{2,}$/i.test(website)) {
    return 'The clinic website does not look like an address (for example clinic.example.com).';
  }
  return '';
}

/** "2026-12-04" -> "04/12/2026". Anything else is returned unchanged, trimmed. */
export function formatProfileDate(value: unknown): string {
  const text = String(value ?? '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return text;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return text;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

/** A saved measurement, or an em dash when it was not recorded. */
export function displayVital(value: unknown, unit = ''): string {
  const text = String(value ?? '').trim();
  if (!hasProfileValue(text)) return '—';
  const number = Number(text);
  if (Number.isFinite(number) && number === 0) return '—';
  if (!unit) return text;
  return unit === '%' ? `${text}%` : `${text} ${unit}`;
}

/** Blood pressure only when both numbers exist. */
export function displayBloodPressure(sys: unknown, dia: unknown): string {
  const top = String(sys ?? '').trim();
  const bottom = String(dia ?? '').trim();
  if (!hasProfileValue(top) || !hasProfileValue(bottom)) return '—';
  if (Number(top) === 0 || Number(bottom) === 0) return '—';
  return `${top}/${bottom} mmHg`;
}

/**
 * The prescription builder stores one free-text line for dose and timing ("4 globules morning
 * and night"). Older rows can also carry a separate dosage. Show both without repeating text.
 */
export function prescriptionDoseLine(dosage: unknown, prescription: unknown): string {
  const parts: string[] = [];
  for (const raw of [dosage, prescription]) {
    const text = cleanProfileText(raw);
    if (text && !parts.includes(text)) parts.push(text);
  }
  return parts.length ? parts.join(' · ') : '—';
}

/** "Phone: ... · Email: ... · Website: ..." with only the parts that exist. */
export function clinicContactLine(phone: unknown, email: unknown, website: unknown): string {
  const phoneText = cleanProfileText(phone);
  const emailText = cleanProfileText(email);
  const websiteText = displayWebsite(website);
  return [
    phoneText ? `Phone: ${phoneText}` : '',
    emailText ? `Email: ${emailText}` : '',
    websiteText ? `Website: ${websiteText}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Drops a scheme so the printed website line stays short; the saved value is untouched. */
export function displayWebsite(value: unknown): string {
  return cleanProfileText(value).replace(/^https?:\/\//i, '').replace(/\/$/, '');
}
