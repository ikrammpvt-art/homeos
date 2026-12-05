import { describe, expect, it } from 'vitest';
import type { OpdVisit } from '../types';
import { caseBeforeTreatment, caseBeforeTreatmentFields } from './caseBeforeTreatment';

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
    ...extra,
  }) as OpdVisit;

const labels = (visit: OpdVisit) => caseBeforeTreatmentFields(visit).map(f => f.label);
const valueOf = (visit: OpdVisit, label: string) =>
  caseBeforeTreatmentFields(visit).find(f => f.label === label)?.value;

describe('case before treatment: which visit', () => {
  const all = [
    base('a1', 'A', 1, '2026-09-01', { caseHistory: { chiefComplaints: 'Migraine since 2019' } as OpdVisit['caseHistory'] }),
    base('a2', 'A', 2, '2026-10-01', { caseHistory: { chiefComplaints: 'Better, less attacks' } as OpdVisit['caseHistory'] }),
    base('a3', 'A', 3, '2026-11-03', { caseHistory: { chiefComplaints: 'Mild headache' } as OpdVisit['caseHistory'] }),
    base('b1', 'B', 1, '2026-10-02', { caseHistory: { chiefComplaints: 'Other patient' } as OpdVisit['caseHistory'] }),
  ];

  it('takes visit 1, not the last visit or another patient', () => {
    const result = caseBeforeTreatment(all, 'A', all[2]);
    expect(result?.visit.id).toBe('a1');
    expect(valueOf(result!.visit, 'Chief Complaints')).toBe('Migraine since 2019');
  });

  it('has nothing to show on visit 1 itself', () => {
    expect(caseBeforeTreatment(all, 'A', all[0])).toBeNull();
  });

  it('has nothing to show for a patient with no saved visits', () => {
    expect(caseBeforeTreatment(all, 'C', null)).toBeNull();
  });

  it('falls back to the earliest saved visit when visit 1 is missing', () => {
    const noFirst = [all[1], all[2]];
    const result = caseBeforeTreatment(noFirst, 'A', all[2]);
    expect(result?.visit.id).toBe('a2');
  });

  it('never changes the visits it is given', () => {
    const copy = JSON.stringify(all);
    caseBeforeTreatment(all, 'A', all[2]);
    caseBeforeTreatmentFields(all[0]);
    expect(JSON.stringify(all)).toBe(copy);
  });

  it('reads the same visit again, so an edit shows up', () => {
    const edited = { ...all[0], caseHistory: { ...all[0].caseHistory, chiefComplaints: 'Migraine, now with nausea' } };
    expect(valueOf(edited as OpdVisit, 'Chief Complaints')).toBe('Migraine, now with nausea');
  });
});

describe('case before treatment: what it shows', () => {
  const full = base('v1', 'A', 1, '2026-09-01', {
    caseHistory: {
      chiefComplaints: 'Throbbing headache',
      associatedComplaints: 'Nausea with light sensitivity',
      diseaseHistoryAndPattern: 'Every monsoon since 2018',
      familyHistory: 'Mother has migraine',
      sexualAndSurgicalHistory: 'Appendectomy 2015',
      turningAndTriggeringPoints: 'Starts after skipped meals',
      ongoingMedicine: 'Paracetamol when severe',
      investigationDietAdvised: 'MRI normal',
      dietAdvice: 'Avoid cold drinks and late meals',
      medicinePrescribedNotes: 'Belladonna chosen for throbbing pain',
      remediesAndReviewCase: 'Natrum mur differential',
      rubricAndGesture: 'Holds temples, wants dark room',
      summaryOfTheCase: 'Chilly patient, reserved, worse consolation',
    } as OpdVisit['caseHistory'],
    physicalGenerals: { appetite: 'Ravenous', thirst: 'Thirstless', sleep: 'Disturbed after 4 AM' } as OpdVisit['physicalGenerals'],
    mindLanguages: { feeling: 'Grief held silently', analysis: 'Fastidious' } as OpdVisit['mindLanguages'],
  });

  it('keeps the case-paper order and puts the synthesis last', () => {
    expect(labels(full)).toEqual([
      'Chief Complaints',
      'Associated Complaints & Physical Observations',
      'Physical Generals',
      'Mind & Emotional Dispositions',
      'Disease Patterns & Relapses',
      'Family Medical History',
      'Surgical & Past History',
      'Emotional Triggers & Stress Factors',
      'Ongoing Regular Medications',
      'Investigations',
      'Diet Advice',
      'Rubrics & Clinical Gestures',
      'Case Synthesis & Miasmatic Totality',
    ]);
  });

  it('shows investigations and diet advice as separate fields', () => {
    expect(valueOf(full, 'Investigations')).toBe('MRI normal');
    expect(valueOf(full, 'Diet Advice')).toBe('Avoid cold drinks and late meals');
  });

  it('keeps an older combined investigations and diet note under one honest label', () => {
    const legacy = base('v1', 'A', 1, '2026-09-01', {
      caseHistory: { investigationDietAdvised: 'MRI normal, avoid fasting' } as OpdVisit['caseHistory'],
    });
    expect(labels(legacy)).toContain('Investigations & Diet Advised');
    expect(labels(legacy)).not.toContain('Diet Advice');
    expect(valueOf(legacy, 'Investigations & Diet Advised')).toBe('MRI normal, avoid fasting');
  });

  it('joins only the filled physical generals and mind lines', () => {
    expect(valueOf(full, 'Physical Generals')).toBe(
      'Appetite: Ravenous\nThirst: Thirstless\nSleep: Disturbed after 4 AM'
    );
    expect(valueOf(full, 'Mind & Emotional Dispositions')).toBe('Analysis: Fastidious\nFeeling: Grief held silently');
  });

  it('shows Sex, Thermals and Addictions as separate lines', () => {
    const visit = base('g1', 'A', 1, '2026-09-01', {
      physicalGenerals: {
        sex: 'Excessive desire',
        thermals: 'Chilly (wants warmth & covers)',
        addictions: {
          smoking: { onset: '2018', duration: '8 years', progress: 'increasing', frequency: 'daily' },
        },
      } as OpdVisit['physicalGenerals'],
    });
    expect(valueOf(visit, 'Physical Generals')).toBe([
      'Sex: Excessive desire',
      'Thermals: Chilly (wants warmth & covers)',
      'Smoking (O - Onset: 2018; D - Duration: 8 years; P - Progress: increasing; F - Frequency: daily)',
    ].join('\n'));
  });

  it('shows No addiction when that option is ticked', () => {
    const visit = base('g2', 'A', 1, '2026-09-01', {
      physicalGenerals: {
        sex: '',
        thermals: '',
        addictions: { noAddiction: true, smoking: { onset: '2018' } },
      } as OpdVisit['physicalGenerals'],
    });
    expect(valueOf(visit, 'Physical Generals')).toBe('No addiction');
  });

  it('splits a legacy combined Sex / Thermals value for display', () => {
    const visit = base('g3', 'A', 1, '2026-09-01', {
      physicalGenerals: {
        sex: 'Chilly (wants warmth & covers); Decreased libido / Exhaustion',
      } as OpdVisit['physicalGenerals'],
    });
    expect(valueOf(visit, 'Physical Generals')).toBe([
      'Sex: Decreased libido / Exhaustion',
      'Thermals: Chilly (wants warmth & covers)',
    ].join('\n'));
  });

  it('does not move a new Sex value into Thermals', () => {
    const visit = base('g4', 'A', 1, '2026-09-01', {
      physicalGenerals: { sex: 'Chilly (wants warmth & covers)', thermals: '' } as OpdVisit['physicalGenerals'],
    });
    expect(valueOf(visit, 'Physical Generals')).toBe('Sex: Chilly (wants warmth & covers)');
  });

  it('leaves out prescription-only boxes', () => {
    expect(labels(full)).not.toContain('Prescription Rationale');
    expect(labels(full)).not.toContain('Differential Diagnosis & Remedies');
  });

  it('marks the two long boxes as full width', () => {
    const fields = caseBeforeTreatmentFields(full);
    expect(fields.find(f => f.label === 'Chief Complaints')?.wide).toBe(true);
    expect(fields.find(f => f.label === 'Case Synthesis & Miasmatic Totality')?.wide).toBe(true);
    expect(fields.find(f => f.label === 'Family Medical History')?.wide).toBeUndefined();
  });

  it('skips empty boxes, a lone dash and missing objects', () => {
    const sparse = base('v1', 'A', 1, '2026-09-01', {
      caseHistory: { chiefComplaints: ' - ', familyHistory: '  ' } as OpdVisit['caseHistory'],
      physicalGenerals: undefined as unknown as OpdVisit['physicalGenerals'],
      mindLanguages: undefined as unknown as OpdVisit['mindLanguages'],
    });
    expect(caseBeforeTreatmentFields(sparse)).toEqual([]);
  });

  it('reports a visit with no case text as no fields, so the screen can say so', () => {
    const empty = base('v1', 'A', 1, '2026-09-01');
    const result = caseBeforeTreatment([empty, base('v2', 'A', 2, '2026-10-01')], 'A', base('v2', 'A', 2, '2026-10-01'));
    expect(result?.fields).toEqual([]);
  });
});
