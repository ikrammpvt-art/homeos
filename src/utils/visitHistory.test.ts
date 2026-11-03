import { describe, expect, it } from 'vitest';
import type { OpdVisit } from '../types';
import { addPreviousSynthesis, earlierVisits, isCompletedVisit, recordedText } from './visitHistory';

const visit = (id: string, patientId: string, visitNo: number, date: string, extra: Partial<OpdVisit> = {}) =>
  ({ id, patientId, visitNo, date, status: 'Completed', ...extra }) as OpdVisit;

describe('earlier visits for the follow-up file', () => {
  const all = [
    visit('a1', 'A', 1, '2026-09-01'),
    visit('a3', 'A', 3, '2026-10-20'),
    visit('a2', 'A', 2, '2026-10-01'),
    visit('b1', 'B', 1, '2026-10-02'),
    visit('a4', 'A', 4, '2026-11-03', { status: 'In Consultation' }),
  ];

  it('lists only this patient, newest first, without the open visit', () => {
    expect(earlierVisits(all, 'A', all[4]).map(v => v.id)).toEqual(['a3', 'a2', 'a1']);
  });

  it('on the 4th visit the newest earlier one is the 3rd', () => {
    expect(earlierVisits(all, 'A', all[4])[0].id).toBe('a3');
  });

  it('opening an older visit leaves out the later ones', () => {
    expect(earlierVisits(all, 'A', all[2]).map(v => v.id)).toEqual(['a1']);
  });

  it('a clashing visit number on an older day still counts as earlier', () => {
    const clash = [visit('a1', 'A', 1, '2026-09-01'), visit('a3', 'A', 3, '2026-10-20'), visit('new', 'A', 3, '2026-11-03')];
    expect(earlierVisits(clash, 'A', clash[2]).map(v => v.id)).toEqual(['a3', 'a1']);
  });

  it('first visit has no history', () => {
    expect(earlierVisits(all, 'A', all[0])).toEqual([]);
    expect(earlierVisits(all, 'C', null)).toEqual([]);
  });

  it('never changes the visits it is given', () => {
    const copy = JSON.stringify(all);
    earlierVisits(all, 'A', all[4]);
    expect(JSON.stringify(all)).toBe(copy);
  });

  it('tells completed visits apart', () => {
    expect(isCompletedVisit(all[0])).toBe(true);
    expect(isCompletedVisit(all[4])).toBe(false);
  });
});

describe('recorded text', () => {
  it('treats empty and dash as not recorded', () => {
    expect(recordedText('')).toBe('');
    expect(recordedText(' - ')).toBe('');
    expect(recordedText(undefined)).toBe('');
    expect(recordedText(' Fever ')).toBe('Fever');
  });
});

describe('copy previous case synthesis into today', () => {
  it('fills an empty box', () => {
    expect(addPreviousSynthesis('', 'Psoric, chilly')).toBe('Psoric, chilly');
  });
  it('keeps what the doctor typed and adds below it', () => {
    expect(addPreviousSynthesis('Better today', 'Psoric, chilly')).toBe('Better today\n\nPsoric, chilly');
  });
  it('does not add it twice', () => {
    expect(addPreviousSynthesis('Better\n\nPsoric, chilly', 'Psoric, chilly')).toBe('Better\n\nPsoric, chilly');
  });
  it('does nothing when there is nothing to copy', () => {
    expect(addPreviousSynthesis('Better', '  ')).toBe('Better');
  });
});
