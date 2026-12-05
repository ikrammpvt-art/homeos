import type { OpdVisit, PhysicalGenerals } from '../types';
import { addictionSummary } from './addictions';
import { menstrualSummary } from './menstrual';
import { legacySexThermalsFor } from './sexThermals';
import { NOT_RECORDED, pastVisitVitals, recordedText } from './visitHistory';

/**
 * The optional blocks of the A4 prescription, in the order the doctor picks them. The letterhead,
 * doctor, clinic and patient blocks are deliberately not here: they always print.
 */
export const PRINT_SECTIONS = [
  { key: 'chiefComplaints', label: 'Chief Complaints' },
  { key: 'associatedComplaints', label: 'Associated Complaints' },
  { key: 'vitals', label: 'Vital Parameters' },
  { key: 'ongoingTreatment', label: 'Ongoing Treatment' },
  { key: 'physicalGenerals', label: 'Physical Generals' },
  { key: 'familyHistory', label: 'Family History' },
  { key: 'surgicalHistory', label: 'Surgical History' },
  { key: 'investigations', label: 'Investigations' },
  { key: 'dietAdvice', label: 'Diet Advice' },
  { key: 'prescription', label: 'Prescription' },
  { key: 'doctorSignature', label: "Doctor's Signature" },
  { key: 'clinicStamp', label: 'Clinic Stamp' },
  { key: 'nextFollowUp', label: 'Next Follow-up Date' },
] as const;

export type PrintSectionKey = (typeof PRINT_SECTIONS)[number]['key'];
export type PrintSelection = Record<PrintSectionKey, boolean>;

/** Every new preview starts with all optional sections ticked. */
export function defaultPrintSelection(): PrintSelection {
  return Object.fromEntries(PRINT_SECTIONS.map(({ key }) => [key, true])) as PrintSelection;
}

export function selectedCount(selection: PrintSelection): number {
  return PRINT_SECTIONS.reduce((count, { key }) => count + (selection[key] ? 1 : 0), 0);
}

export function allSelected(selection: PrintSelection): boolean {
  return selectedCount(selection) === PRINT_SECTIONS.length;
}

export function noneSelected(selection: PrintSelection): boolean {
  return selectedCount(selection) === 0;
}

/**
 * Only the vitals that were actually saved. The shared past-visit helper supplies the labels, units
 * and the "?" for a one-sided blood pressure; the "Not recorded" rows are dropped here.
 */
export function recordedVitals(vitals: OpdVisit['vitals'] | null | undefined): { label: string; value: string }[] {
  return pastVisitVitals(vitals).filter(vital => vital.value !== NOT_RECORDED);
}

const GENERAL_FIELDS: { key: Exclude<keyof PhysicalGenerals, 'addictions' | 'menstrual'>; label: string }[] = [
  { key: 'appetite', label: 'Appetite' },
  { key: 'thirst', label: 'Thirst' },
  { key: 'craving', label: 'Craving' },
  { key: 'aversion', label: 'Aversion' },
  { key: 'urine', label: 'Urine' },
  { key: 'stool', label: 'Stool' },
  { key: 'perspiration', label: 'Perspiration' },
  { key: 'sleep', label: 'Sleep' },
  { key: 'dream', label: 'Dream' },
  { key: 'sex', label: 'Sex' },
  { key: 'thermals', label: 'Thermals' },
];

/** The filled Physical Generals boxes, with an older combined Sex / Thermals value split for display. */
export function physicalGeneralsPrintFields(
  generals: PhysicalGenerals | null | undefined,
): { label: string; value: string }[] {
  const source = generals || ({} as PhysicalGenerals);
  const legacy = legacySexThermalsFor(source);
  const values = legacy ? { ...source, sex: legacy.sex, thermals: legacy.thermals } : source;
  return GENERAL_FIELDS.map(({ key, label }) => ({ label, value: recordedText(values[key]) })).filter(
    field => field.value,
  );
}

/** The two longer Physical Generals notes: addictions and menstrual history. */
export function physicalGeneralsPrintExtras(
  generals: PhysicalGenerals | null | undefined,
): { label: string; value: string }[] {
  if (!generals) return [];
  const extras: { label: string; value: string }[] = [];

  const addictions = addictionSummary(generals.addictions);
  if (addictions) extras.push({ label: 'Addictions', value: addictions });

  const menstrual = menstrualSummary(generals.menstrual);
  if (menstrual) {
    extras.push({
      label: 'Menstrual history',
      value: menstrual.notApplicable
        ? 'Not applicable'
        : menstrual.items.map(item => `${item.label}: ${item.value}`).join('\n'),
    });
  }

  return extras;
}

/**
 * The investigations heading. Older visits stored investigations and diet advice in one field, so the
 * heading keeps both names for them. A visit with the separate diet field prints the plain heading.
 */
export function investigationsSectionTitle(visit: OpdVisit): string {
  return typeof visit.caseHistory?.dietAdvice === 'string' ? 'Investigations' : 'Investigations & diet advised';
}

/** Does this optional section have anything real to print for this saved visit? */
export function printSectionHasData(visit: OpdVisit, key: PrintSectionKey): boolean {
  const history = visit.caseHistory || ({} as OpdVisit['caseHistory']);

  switch (key) {
    case 'chiefComplaints':
      return Boolean(recordedText(history.chiefComplaints));
    case 'associatedComplaints':
      return Boolean(recordedText(history.associatedComplaints));
    case 'vitals':
      return recordedVitals(visit.vitals).length > 0;
    case 'ongoingTreatment':
      return Boolean(recordedText(history.ongoingMedicine));
    case 'physicalGenerals':
      return (
        physicalGeneralsPrintFields(visit.physicalGenerals).length > 0 ||
        physicalGeneralsPrintExtras(visit.physicalGenerals).length > 0
      );
    case 'familyHistory':
      return Boolean(recordedText(history.familyHistory));
    case 'surgicalHistory':
      return Boolean(recordedText(history.sexualAndSurgicalHistory));
    case 'investigations':
      return Boolean(recordedText(history.investigationDietAdvised));
    case 'dietAdvice':
      return Boolean(recordedText(history.dietAdvice));
    case 'prescription':
      return (visit.prescriptions || []).length > 0;
    case 'doctorSignature':
    case 'clinicStamp':
    case 'nextFollowUp':
      return true;
    default:
      return false;
  }
}
