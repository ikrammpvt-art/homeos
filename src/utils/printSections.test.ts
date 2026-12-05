import { describe, expect, it } from 'vitest';
import type { OpdVisit } from '../types';
import {
  PRINT_SECTIONS,
  allSelected,
  defaultPrintSelection,
  investigationsSectionTitle,
  noneSelected,
  physicalGeneralsPrintExtras,
  physicalGeneralsPrintFields,
  printSectionHasData,
  recordedVitals,
  selectedCount,
} from './printSections';

const blank = (): OpdVisit => ({
  id: 'v1',
  opdNo: 'X-OPD-001',
  patientId: 'p1',
  prn: '0001',
  visitNo: 1,
  date: '2026-12-03',
  time: '10:00',
  status: 'In Consultation',
  isNewPatient: true,
  vitals: {} as OpdVisit['vitals'],
  symptoms: [],
  caseHistory: {
    caseTakingMode: 'R',
    chiefComplaints: '',
    associatedComplaints: '',
    ongoingMedicine: '',
    familyHistory: '',
    sexualAndSurgicalHistory: '',
    diseaseHistoryAndPattern: '',
    turningAndTriggeringPoints: '',
    investigationDietAdvised: '',
    dietAdvice: '',
    medicinePrescribedNotes: '',
    rubricAndGesture: '',
    remediesAndReviewCase: '',
    summaryOfTheCase: '',
    feesSpecialInstructionSos: '',
  },
  physicalGenerals: {} as OpdVisit['physicalGenerals'],
  mindLanguages: {} as OpdVisit['mindLanguages'],
  functionalMatrix: {} as OpdVisit['functionalMatrix'],
  prescriptions: [],
  prescriptionLanguage: 'English',
  followUpDate: '',
  doctorNotes: '',
  feesCharged: 0,
});

const visit = (patch: Partial<OpdVisit> = {}, history: Record<string, string> = {}): OpdVisit => {
  const base = blank();
  return { ...base, ...patch, caseHistory: { ...base.caseHistory, ...history } as OpdVisit['caseHistory'] };
};

describe('print section list', () => {
  it('lists all 13 sections in the order the doctor asked for', () => {
    expect(PRINT_SECTIONS.map(section => section.label)).toEqual([
      'Chief Complaints',
      'Associated Complaints',
      'Vital Parameters',
      'Ongoing Treatment',
      'Physical Generals',
      'Family History',
      'Surgical History',
      'Investigations',
      'Diet Advice',
      'Prescription',
      "Doctor's Signature",
      'Clinic Stamp',
      'Next Follow-up Date',
    ]);
  });
});

describe('investigations heading', () => {
  it('uses the plain heading when the visit has the separate diet field', () => {
    expect(investigationsSectionTitle(blank())).toBe('Investigations');
  });

  it('keeps the older combined heading when the visit has no separate diet field', () => {
    const legacy = blank();
    delete legacy.caseHistory.dietAdvice;
    expect(investigationsSectionTitle(legacy)).toBe('Investigations & diet advised');
  });
});

describe('print selection', () => {
  it('starts with every section selected', () => {
    const selection = defaultPrintSelection();
    expect(selectedCount(selection)).toBe(13);
    expect(allSelected(selection)).toBe(true);
    expect(noneSelected(selection)).toBe(false);
  });

  it('counts selected sections and reports when none are selected', () => {
    const selection = { ...defaultPrintSelection(), chiefComplaints: false, prescription: false };
    expect(selectedCount(selection)).toBe(11);
    expect(allSelected(selection)).toBe(false);
    expect(noneSelected(selection)).toBe(false);

    const none = Object.fromEntries(PRINT_SECTIONS.map(({ key }) => [key, false])) as ReturnType<
      typeof defaultPrintSelection
    >;
    expect(selectedCount(none)).toBe(0);
    expect(noneSelected(none)).toBe(true);
  });

  it('gives every call its own selection object', () => {
    const first = defaultPrintSelection();
    first.chiefComplaints = false;
    expect(defaultPrintSelection().chiefComplaints).toBe(true);
  });
});

describe('recorded vitals', () => {
  it('leaves out every vital that has no saved value', () => {
    expect(recordedVitals(blank().vitals)).toEqual([]);
  });

  it('keeps only the saved values, with their units, in a stable order', () => {
    expect(
      recordedVitals({
        heightCm: 170,
        weightKg: 70,
        bmi: 24.2,
        pulseBpm: 72,
        bpSys: 120,
        bpDia: 80,
        rrBpm: 16,
        spo2Pct: 98,
        bslR: 110,
        consent: true,
        opdCasePaper: false,
        video: false,
      }),
    ).toEqual([
      { label: 'BP (mmHg)', value: '120/80 mmHg' },
      { label: 'Pulse (bpm)', value: '72 bpm' },
      { label: 'Height (cm)', value: '170 cm' },
      { label: 'Weight (kg)', value: '70 kg' },
      { label: 'BMI', value: '24.2' },
      { label: 'SpO2 (%)', value: '98%' },
      { label: 'RR (/min)', value: '16 /min' },
      { label: 'RBS (mg/dL)', value: '110 mg/dL' },
    ]);
  });

  it('shows a question mark for a one-sided blood pressure', () => {
    expect(recordedVitals({ bpSys: 120 } as OpdVisit['vitals'])).toEqual([
      { label: 'BP (mmHg)', value: '120/? mmHg' },
    ]);
    expect(recordedVitals({ bpDia: 80 } as OpdVisit['vitals'])).toEqual([
      { label: 'BP (mmHg)', value: '?/80 mmHg' },
    ]);
  });
});

describe('physical generals print fields', () => {
  it('shows only the boxes that hold a real value', () => {
    const fields = physicalGeneralsPrintFields({
      appetite: 'Ravenous',
      thirst: '-',
      sleep: ' Disturbed after 4 AM ',
      sex: 'Low',
      thermals: 'Chilly',
    } as OpdVisit['physicalGenerals']);
    expect(fields).toEqual([
      { label: 'Appetite', value: 'Ravenous' },
      { label: 'Sleep', value: 'Disturbed after 4 AM' },
      { label: 'Sex', value: 'Low' },
      { label: 'Thermals', value: 'Chilly' },
    ]);
  });

  it('splits an older combined sex / thermals value into the right boxes', () => {
    const fields = physicalGeneralsPrintFields({
      sex: 'Chilly (wants warmth & covers); Low libido',
    } as OpdVisit['physicalGenerals']);
    expect(fields).toEqual([
      { label: 'Sex', value: 'Low libido' },
      { label: 'Thermals', value: 'Chilly (wants warmth & covers)' },
    ]);
  });

  it('leaves a new visit sex text alone when the thermals box already exists', () => {
    const fields = physicalGeneralsPrintFields({
      sex: 'Chilly (wants warmth & covers)',
      thermals: '',
    } as OpdVisit['physicalGenerals']);
    expect(fields).toEqual([{ label: 'Sex', value: 'Chilly (wants warmth & covers)' }]);
  });
});

describe('physical generals print extras', () => {
  it('adds addictions only when they were saved', () => {
    expect(physicalGeneralsPrintExtras({} as OpdVisit['physicalGenerals'])).toEqual([]);
    expect(
      physicalGeneralsPrintExtras({
        addictions: { smoking: { onset: '2010' } },
      } as OpdVisit['physicalGenerals']),
    ).toEqual([{ label: 'Addictions', value: 'Smoking (O - Onset: 2010)' }]);
  });

  it('adds menstrual history only when it was saved', () => {
    expect(
      physicalGeneralsPrintExtras({
        menstrual: { lmp: '2026-10-05', flow: 'Heavy' },
      } as OpdVisit['physicalGenerals']),
    ).toEqual([{ label: 'Menstrual history', value: 'LMP: 05-10-2026\nFlow: Heavy' }]);
  });

  it('says not applicable when the doctor marked the menstrual section that way', () => {
    expect(
      physicalGeneralsPrintExtras({
        menstrual: { notApplicable: true },
      } as OpdVisit['physicalGenerals']),
    ).toEqual([{ label: 'Menstrual history', value: 'Not applicable' }]);
  });
});

describe('does a section have saved data', () => {
  it('is false for case sections on a blank visit, but keeps signature and stamp available', () => {
    const empty = blank();
    const emptySections = PRINT_SECTIONS.map(({ key }) => key).filter(key => printSectionHasData(empty, key));
    expect(emptySections).toEqual(['doctorSignature', 'clinicStamp', 'nextFollowUp']);
  });

  it('detects each saved case-history field', () => {
    expect(printSectionHasData(visit({}, { chiefComplaints: 'Headache' }), 'chiefComplaints')).toBe(true);
    expect(printSectionHasData(visit({}, { associatedComplaints: 'Nausea' }), 'associatedComplaints')).toBe(true);
    expect(printSectionHasData(visit({}, { ongoingMedicine: 'Thyroxine' }), 'ongoingTreatment')).toBe(true);
    expect(printSectionHasData(visit({}, { familyHistory: 'Diabetes' }), 'familyHistory')).toBe(true);
    expect(printSectionHasData(visit({}, { sexualAndSurgicalHistory: 'Appendectomy' }), 'surgicalHistory')).toBe(
      true,
    );
    expect(printSectionHasData(visit({}, { investigationDietAdvised: 'CBC normal' }), 'investigations')).toBe(
      true,
    );
    expect(printSectionHasData(visit({}, { dietAdvice: 'Avoid cold drinks' }), 'dietAdvice')).toBe(true);
  });

  it('does not count a lone dash or whitespace as saved data', () => {
    expect(printSectionHasData(visit({}, { chiefComplaints: '-' }), 'chiefComplaints')).toBe(false);
    expect(printSectionHasData(visit({}, { familyHistory: '   ' }), 'familyHistory')).toBe(false);
    expect(printSectionHasData(visit({}, { investigationDietAdvised: ' - ' }), 'investigations')).toBe(false);
  });

  it('detects vitals, physical generals, addictions and prescriptions', () => {
    expect(printSectionHasData(visit({ vitals: { weightKg: 70 } as OpdVisit['vitals'] }), 'vitals')).toBe(true);
    expect(
      printSectionHasData(
        visit({ physicalGenerals: { appetite: 'Ravenous' } as OpdVisit['physicalGenerals'] }),
        'physicalGenerals',
      ),
    ).toBe(true);
    expect(
      printSectionHasData(
        visit({
          physicalGenerals: { addictions: { noAddiction: true } } as OpdVisit['physicalGenerals'],
        }),
        'physicalGenerals',
      ),
    ).toBe(true);
    expect(
      printSectionHasData(
        visit({
          prescriptions: [
            { id: 'rx1', medicineName: 'Nux vomica', potency: '30C', prescription: '', tips: '', days: 7, yesGenericName: '' },
          ],
        }),
        'prescription',
      ),
    ).toBe(true);
  });
});
