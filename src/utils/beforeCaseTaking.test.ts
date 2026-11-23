import { describe, expect, it } from 'vitest';
import type { OpdVisit } from '../types';
import { beforeCaseTaking, caseTakingLink, hasCaseTakingSection } from './beforeCaseTaking';

const base = (id: string, patientId: string, visitNo: number, date: string, extra: Partial<OpdVisit> = {}) =>
  ({
    id,
    patientId,
    visitNo,
    date,
    status: 'Completed',
    caseHistory: {},
    physicalGenerals: {},
    mindLanguages: {},
    prescriptions: [],
    ...extra,
  }) as OpdVisit;

const counts = (result: ReturnType<typeof beforeCaseTaking>) =>
  Object.fromEntries(result.availability.map(part => [part.key, part.visits]));

describe('before case taking: which visits', () => {
  const all = [
    base('a1', 'A', 1, '2026-09-01'),
    base('a2', 'A', 2, '2026-10-01'),
    base('a3', 'A', 3, '2026-11-01'),
    base('b1', 'B', 1, '2026-10-02'),
  ];

  it('keeps only this patient, newest first, and never the open visit', () => {
    const result = beforeCaseTaking(all, 'A', all[1]);
    expect(result.previousVisitIds).toEqual(['a1']);
    expect(result.patientId).toBe('A');
    expect(result.currentVisitId).toBe('a2');
    expect(result.currentVisitNo).toBe(2);
  });

  it('leaves out visits that come after the open one', () => {
    const result = beforeCaseTaking(all, 'A', all[0]);
    expect(result.previousVisits).toEqual([]);
  });

  it('takes a visit the screen has not loaded yet, because the server copy is the truth', () => {
    const screenOnly = [all[0], all[1]];
    const freshFromServer = [...screenOnly, all[2]];
    const result = beforeCaseTaking(freshFromServer, 'A', all[2]);
    expect(result.previousVisitIds).toEqual(['a2', 'a1']);
  });

  it('never puts another patient in the history, even with the same visit number', () => {
    const result = beforeCaseTaking(all, 'A', all[2]);
    expect(result.previousVisits.map(v => v.patientId)).toEqual(['A', 'A']);
  });

  it('has nothing for a first visit', () => {
    const result = beforeCaseTaking([all[0]], 'A', all[0]);
    expect(result.previousVisits).toEqual([]);
    expect(result.previousVisitIds).toEqual([]);
    expect(result.availability.every(part => part.visits === 0)).toBe(true);
  });

  it('does not change the visits it is given', () => {
    const copy = JSON.stringify(all);
    beforeCaseTaking(all, 'A', all[2]);
    expect(JSON.stringify(all)).toBe(copy);
  });
});

describe('before case taking: what the earlier visits recorded', () => {
  const full = base('v1', 'A', 1, '2026-09-01', {
    caseHistory: {
      chiefComplaints: 'Throbbing headache',
      associatedComplaints: 'Nausea with light sensitivity',
      audioTranscript: 'Doctor: Tell me about the headache.',
      summaryOfTheCase: 'Chilly patient, reserved, worse consolation',
    } as OpdVisit['caseHistory'],
    prescriptions: [
      { id: 'rx1', medicineName: 'Belladonna', potency: '200C', prescription: '4 globules', tips: '', days: 14 },
    ] as OpdVisit['prescriptions'],
  });

  it('counts every part the history window shows', () => {
    const result = beforeCaseTaking([full, base('v2', 'A', 2, '2026-10-01')], 'A', base('v2', 'A', 2, '2026-10-01'));
    expect(counts(result)).toEqual({
      chiefComplaints: 1,
      associatedComplaints: 1,
      audioTranscript: 1,
      caseSynthesis: 1,
      prescriptions: 1,
    });
    expect(result.availability.map(part => part.label)).toEqual([
      'Chief complaints',
      'Associated complaints',
      'Voice transcript',
      'Case synthesis',
      'Prescriptions',
    ]);
  });

  it('reports what is missing instead of pretending it is there', () => {
    const sparse = base('v1', 'A', 1, '2026-09-01', {
      caseHistory: { chiefComplaints: ' - ', associatedComplaints: '   ' } as OpdVisit['caseHistory'],
    });
    const result = beforeCaseTaking([sparse, base('v2', 'A', 2, '2026-10-01')], 'A', base('v2', 'A', 2, '2026-10-01'));
    expect(counts(result)).toEqual({
      chiefComplaints: 0,
      associatedComplaints: 0,
      audioTranscript: 0,
      caseSynthesis: 0,
      prescriptions: 0,
    });
  });

  it('counts across several earlier visits', () => {
    const second = base('v2', 'A', 2, '2026-10-01', {
      caseHistory: { chiefComplaints: 'Better this month', summaryOfTheCase: 'Improving' } as OpdVisit['caseHistory'],
    });
    const today = base('v3', 'A', 3, '2026-11-01');
    const result = beforeCaseTaking([full, second, today], 'A', today);
    expect(counts(result).chiefComplaints).toBe(2);
    expect(counts(result).caseSynthesis).toBe(2);
    expect(counts(result).prescriptions).toBe(1);
  });

  it('accepts a transcript saved in either place', () => {
    expect(hasCaseTakingSection(full, 'audioTranscript')).toBe(true);
    const older = base('v0', 'A', 1, '2026-08-01', { audioTranscript: 'Old transcript' });
    expect(hasCaseTakingSection(older, 'audioTranscript')).toBe(true);
  });

  it('treats a dash as nothing written', () => {
    const dash = base('v1', 'A', 1, '2026-09-01', {
      caseHistory: { chiefComplaints: '-', summaryOfTheCase: ' - ' } as OpdVisit['caseHistory'],
    });
    expect(hasCaseTakingSection(dash, 'chiefComplaints')).toBe(false);
    expect(hasCaseTakingSection(dash, 'caseSynthesis')).toBe(false);
  });
});

describe('before case taking: the saved link', () => {
  const earlier = base('v1', 'A', 1, '2026-09-01');
  const today = base('v2', 'A', 2, '2026-10-01');

  it('records the patient, the current visit and the exact earlier visit ids', () => {
    const link = caseTakingLink(beforeCaseTaking([earlier, today], 'A', today), '2026-10-01T09:30:00.000Z');
    expect(link).toEqual({
      patientId: 'A',
      currentVisitId: 'v2',
      previousVisitIds: ['v1'],
      fetchedAt: '2026-10-01T09:30:00.000Z',
    });
  });

  it('keeps an honest empty link for a first visit instead of inventing a previous visit', () => {
    const link = caseTakingLink(beforeCaseTaking([today], 'A', today), '2026-10-01T09:30:00.000Z');
    expect(link.previousVisitIds).toEqual([]);
    expect(link.currentVisitId).toBe('v2');
  });
});
