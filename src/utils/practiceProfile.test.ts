import { describe, expect, it } from 'vitest';
import {
  EMPTY_CLINIC_PROFILE,
  EMPTY_DOCTOR_PROFILE,
  cleanProfileText,
  clinicContactLine,
  displayBloodPressure,
  displayVital,
  displayWebsite,
  formatProfileDate,
  hasProfileValue,
  isValidEmail,
  isValidPhone,
  missingClinicProfileFields,
  missingRequiredProfileFields,
  optionalProfileProblem,
  prescriptionDoseLine,
  profileFallbackName,
  valuesFromProfiles,
} from './practiceProfile';

const filled = valuesFromProfiles(
  { fullName: 'Dr. Asha Rao', qualification: 'B.H.M.S.', registrationNo: 'HOM-MAH-1' },
  {
    clinicId: 'c1',
    name: 'Peace Clinic',
    address: '12 Station Road\nPune 411001',
    phone: '+91 98234 00000',
    email: 'clinic@example.com',
    website: 'https://peace.example.com',
  }
);

describe('profile values', () => {
  it('uses the saved values and keeps address line breaks', () => {
    expect(filled.doctorName).toBe('Dr. Asha Rao');
    expect(filled.clinicAddress).toBe('12 Station Road\nPune 411001');
  });

  it('falls back to the sign-in name and clinic name only when the saved value is empty', () => {
    const values = valuesFromProfiles(EMPTY_DOCTOR_PROFILE, EMPTY_CLINIC_PROFILE, 'Asha Rao', 'Peace Clinic');
    expect(values.doctorName).toBe('Asha Rao');
    expect(values.clinicName).toBe('Peace Clinic');
  });

  it('treats dashes and empty boxes as "not recorded"', () => {
    expect(hasProfileValue('—')).toBe(false);
    expect(hasProfileValue('  - ')).toBe(false);
    expect(hasProfileValue('N/A')).toBe(false);
    expect(hasProfileValue('Arnica')).toBe(true);
    expect(cleanProfileText('  Asha   Rao ')).toBe('Asha Rao');
  });

  it('never puts an email address in the doctor name box', () => {
    expect(profileFallbackName('local-test@homeos-test.invalid')).toBe('');
    expect(profileFallbackName('  Asha Rao ')).toBe('Asha Rao');
    expect(profileFallbackName('')).toBe('');
  });
});

describe('required profile details', () => {
  it('names every missing required field', () => {
    const missing = missingRequiredProfileFields(valuesFromProfiles(EMPTY_DOCTOR_PROFILE, EMPTY_CLINIC_PROFILE));
    expect(missing).toEqual([
      'Your full name',
      'Clinic name',
      'Clinic address',
      'Clinic phone number',
      'Clinic email address',
    ]);
  });

  it('accepts a complete profile', () => {
    expect(missingRequiredProfileFields(filled)).toEqual([]);
  });

  it('asks for a usable phone and email', () => {
    expect(missingRequiredProfileFields({ ...filled, clinicPhone: '12', clinicEmail: 'not-an-email' })).toEqual([
      'A valid clinic phone number',
      'A valid clinic email address',
    ]);
    expect(isValidPhone('+91 98234 00000')).toBe(true);
    expect(isValidEmail('clinic@example.com')).toBe(true);
  });

  it('checks the clinic block separately for a doctor who is not the owner', () => {
    expect(missingClinicProfileFields(filled)).toEqual([]);
    expect(missingClinicProfileFields(valuesFromProfiles(EMPTY_DOCTOR_PROFILE, EMPTY_CLINIC_PROFILE))).toEqual([
      'Clinic name',
      'Clinic address',
      'Clinic phone number',
      'Clinic email address',
    ]);
    expect(missingClinicProfileFields({ ...filled, clinicAddress: '', clinicPhone: '', clinicEmail: '' })).toEqual([
      'Clinic address',
      'Clinic phone number',
      'Clinic email address',
    ]);
  });

  it('only complains about the optional website when it is filled in wrongly', () => {
    expect(optionalProfileProblem(filled)).toBe('');
    expect(optionalProfileProblem({ ...filled, clinicWebsite: 'not a website' })).toContain('does not look like');
  });
});

describe('printed values', () => {
  it('shows an em dash for missing vitals, never a guess', () => {
    expect(displayVital('', '%')).toBe('—');
    expect(displayVital(0, 'kg')).toBe('—');
    expect(displayVital(98, '%')).toBe('98%');
    expect(displayVital(72, 'kg')).toBe('72 kg');
    expect(displayBloodPressure('', '')).toBe('—');
    expect(displayBloodPressure(120, '')).toBe('—');
    expect(displayBloodPressure(120, 80)).toBe('120/80 mmHg');
  });

  it('formats the saved consultation date as DD/MM/YYYY', () => {
    expect(formatProfileDate('2026-12-04')).toBe('04/12/2026');
    expect(formatProfileDate('2026-02-31')).toBe('2026-02-31');
    expect(formatProfileDate('')).toBe('');
    expect(formatProfileDate('04/12/2026')).toBe('04/12/2026');
  });

  it('combines the dose and timing without repeating the same text', () => {
    expect(prescriptionDoseLine('', '4 globules morning and night')).toBe('4 globules morning and night');
    expect(prescriptionDoseLine('4 globules', '4 globules')).toBe('4 globules');
    expect(prescriptionDoseLine('4 globules', 'morning and night')).toBe('4 globules · morning and night');
    expect(prescriptionDoseLine('', '')).toBe('—');
  });

  it('prints only the contact parts that exist', () => {
    expect(clinicContactLine('98234 00000', 'clinic@example.com', 'https://peace.example.com')).toBe(
      'Phone: 98234 00000 · Email: clinic@example.com · Website: peace.example.com'
    );
    expect(clinicContactLine('', '', '')).toBe('');
    expect(displayWebsite('https://peace.example.com/')).toBe('peace.example.com');
  });
});
