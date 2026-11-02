import { describe, expect, it } from 'vitest';
import { cleanAddress, cleanName, cleanPhone, indianMobile, phoneProblem, validatePatientForm, type PatientFormValues } from './patientForm';

const ok: PatientFormValues = { firstName: 'Asha', middleName: '', surname: 'Patil', guardianName: '', mothersName: '', age: 34, ageUnit: 'Years', dob: '', phone: '9876543210', address: 'Flat 4, MG Road', city: 'Pune', refByDoctor: 'SELF' };

describe('patient form: typing', () => {
  it('phone keeps only digits and one leading +', () => {
    expect(cleanPhone('98765 43210')).toBe('9876543210');
    expect(cleanPhone('+91-98765-43210')).toBe('+919876543210');
    expect(cleanPhone('abc98<script>76')).toBe('9876');
    expect(cleanPhone('9876543210987654')).toHaveLength(13);
    expect(cleanPhone('12+34')).toBe('1234');
  });
  it('names keep letters (also Hindi and Marathi), dots, apostrophes and hyphens only', () => {
    expect(cleanName('Asha123!')).toBe('Asha');
    expect(cleanName("D'Souza-Patil")).toBe("D'Souza-Patil");
    expect(cleanName('राम  कुमार')).toBe('राम कुमार');
    expect(cleanName('<img src=x>')).toBe('img srcx');
    expect(cleanName('   Asha')).toBe('Asha');
    expect(cleanName('a'.repeat(80))).toHaveLength(40);
  });
  it('address keeps text, numbers and common punctuation', () => {
    expect(cleanAddress('Flat 4/B, MG Road (near temple) #12')).toBe('Flat 4/B, MG Road (near temple) #12');
    expect(cleanAddress('Road\u0000<>{}"; drop')).toBe('Road drop');
  });
});

describe('patient form: phone numbers', () => {
  it('accepts Indian mobiles with or without +91 / 0', () => {
    for (const p of ['9876543210', '+919876543210', '919876543210', '09876543210']) expect(indianMobile(p)).toBe('9876543210');
    expect(phoneProblem('')).toBe('');
  });
  it('refuses junk, short numbers, landline-like starts and repeated digits', () => {
    for (const p of ['12345', '1234567890', '98765', 'abcdefghij', '5876543210', '98765432101']) expect(phoneProblem(p)).not.toBe('');
    expect(phoneProblem('9999999999')).toMatch(/real mobile/);
    expect(indianMobile('+9198765432')).toBe('');
    expect(indianMobile('+44 7700 900123')).toBe('');
    expect(phoneProblem('+91 98765 432')).toMatch(/10-digit/);
  });
});

describe('patient form: Save', () => {
  it('passes a correct form', () => {
    expect(validatePatientForm(ok)).toEqual({});
  });
  it('needs first name and surname with letters', () => {
    const e = validatePatientForm({ ...ok, firstName: ' ', surname: '...' });
    expect(e.firstName).toMatch(/first name/);
    expect(e.surname).toMatch(/letters/);
  });
  it('needs an age in range, or a real date of birth', () => {
    expect(validatePatientForm({ ...ok, age: '' }).age).toMatch(/age or the date of birth/);
    expect(validatePatientForm({ ...ok, age: 130 }).age).toMatch(/0 and 120/);
    expect(validatePatientForm({ ...ok, age: 30, ageUnit: 'Months' }).age).toMatch(/0 and 24 months/);
    expect(validatePatientForm({ ...ok, age: '', dob: '2090-01-01' }, '2026-11-03').dob).toMatch(/not in the future/);
    expect(validatePatientForm({ ...ok, age: '', dob: '1990-05-01' }, '2026-11-03')).toEqual({});
  });
  it('checks the phone and name-like fields', () => {
    expect(validatePatientForm({ ...ok, phone: '12345' }).phone).toMatch(/10-digit/);
    expect(validatePatientForm({ ...ok, city: '123' }).city).toMatch(/letters/);
    expect(validatePatientForm({ ...ok, phone: '' })).toEqual({});
  });
});
