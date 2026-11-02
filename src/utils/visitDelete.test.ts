import { describe, expect, it } from 'vitest';
import { visitHasClinicalContent } from './visitDelete';
import type { OpdVisit } from '../types';

const blank = (): OpdVisit => ({
  id: 'v1', opdNo: 'X-OPD-001', patientId: 'p1', prn: '0001', visitNo: 1, date: '2026-11-03', time: '10:00',
  status: 'Waiting', isNewPatient: true,
  vitals: {} as OpdVisit['vitals'],
  symptoms: [],
  caseHistory: {
    caseTakingMode: 'R', chiefComplaints: '', associatedComplaints: '', ongoingMedicine: '', familyHistory: '',
    sexualAndSurgicalHistory: '', diseaseHistoryAndPattern: '', turningAndTriggeringPoints: '', investigationDietAdvised: '',
    medicinePrescribedNotes: '', rubricAndGesture: '', remediesAndReviewCase: '', summaryOfTheCase: '', feesSpecialInstructionSos: '',
  },
  physicalGenerals: {} as OpdVisit['physicalGenerals'],
  mindLanguages: {} as OpdVisit['mindLanguages'],
  functionalMatrix: {} as OpdVisit['functionalMatrix'],
  prescriptions: [], prescriptionLanguage: 'English', followUpDate: '', doctorNotes: '', feesCharged: 500,
});

describe('visitHasClinicalContent', () => {
  it('is false for a freshly registered visit with nothing written', () => {
    expect(visitHasClinicalContent(blank())).toBe(false);
    expect(visitHasClinicalContent({ ...blank(), status: 'In Consultation' })).toBe(false);
  });
  it('ignores whitespace-only text and the case-taking mode', () => {
    const v = blank();
    v.caseHistory.chiefComplaints = '   ';
    v.doctorNotes = '\n';
    expect(visitHasClinicalContent(v)).toBe(false);
  });
  it('is true once the visit is marked Consulted', () => {
    expect(visitHasClinicalContent({ ...blank(), status: 'Completed' })).toBe(true);
  });
  it('is true when case notes, notes, transcript, symptoms or a remedy exist', () => {
    const notes = blank();
    notes.caseHistory.chiefComplaints = 'Headache';
    expect(visitHasClinicalContent(notes)).toBe(true);
    expect(visitHasClinicalContent({ ...blank(), doctorNotes: 'follow up' })).toBe(true);
    expect(visitHasClinicalContent({ ...blank(), audioTranscript: 'hello' })).toBe(true);
    expect(visitHasClinicalContent({ ...blank(), symptoms: [{ id: 's' } as OpdVisit['symptoms'][number]] })).toBe(true);
    expect(visitHasClinicalContent({ ...blank(), prescriptions: [{ id: 'r' } as OpdVisit['prescriptions'][number]] })).toBe(true);
  });
});
