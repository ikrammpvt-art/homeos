import { describe, expect, it } from 'vitest';
import { formatFullName, titleForGender } from './names';

describe('formatFullName', () => {
  it('never leaves a double space when the middle name is empty', () => {
    expect(formatFullName({ title: 'Mr.', firstName: 'ekram', middleName: '', surname: 'qres' })).toBe('Mr. ekram qres');
  });
  it('skips missing and whitespace-only parts and trims the rest', () => {
    expect(formatFullName({ title: ' ', firstName: ' Asha ', middleName: undefined, surname: ' Rao ' })).toBe('Asha Rao');
    expect(formatFullName({ firstName: 'A', middleName: null, surname: '' })).toBe('A');
  });
  it('can leave the title out', () => {
    expect(formatFullName({ title: 'Dr.', firstName: 'A', middleName: 'B', surname: 'C' }, { withTitle: false })).toBe('A B C');
  });
  it('gives an empty string for an empty patient', () => {
    expect(formatFullName({})).toBe('');
  });
});

describe('titleForGender', () => {
  it('changes Mr. or Master to Mrs. for a woman', () => {
    expect(titleForGender('Female', 'Mr.')).toBe('Mrs.');
    expect(titleForGender('Female', 'Master')).toBe('Mrs.');
  });
  it('changes Mrs. or Miss to Mr. for a man', () => {
    expect(titleForGender('Male', 'Mrs.')).toBe('Mr.');
    expect(titleForGender('Male', 'Miss')).toBe('Mr.');
  });
  it('keeps a title that already fits or is neutral', () => {
    expect(titleForGender('Female', 'Miss')).toBe('Miss');
    expect(titleForGender('Female', 'Dr.')).toBe('Dr.');
    expect(titleForGender('Male', 'Baby')).toBe('Baby');
    expect(titleForGender('Other', 'Mr.')).toBe('Mr.');
  });
});
