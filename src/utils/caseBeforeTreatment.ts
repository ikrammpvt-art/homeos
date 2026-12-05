import type { MindLanguages, OpdVisit, PhysicalGenerals } from '../types';
import { earlierVisits, recordedText } from './visitHistory';
import { addictionSummary } from './addictions';
import { legacySexThermalsFor } from './sexThermals';

/** One labelled block of the original case paper. */
export interface CaseBeforeTreatmentField {
  label: string;
  value: string;
  /** Long, important text that should use the full width of the two-column list. */
  wide?: boolean;
}

/** The patient's initial consultation and the case details saved on it. */
export interface CaseBeforeTreatment {
  visit: OpdVisit;
  fields: CaseBeforeTreatmentField[];
}

const GENERAL_FIELDS: { key: keyof PhysicalGenerals; label: string }[] = [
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

const MIND_FIELDS: { key: keyof MindLanguages; label: string }[] = [
  { key: 'howAndWhy', label: 'How and why' },
  { key: 'listening', label: 'Listening' },
  { key: 'speaking', label: 'Speaking' },
  { key: 'understanding', label: 'Understanding' },
  { key: 'watching', label: 'Watching' },
  { key: 'analysis', label: 'Analysis' },
  { key: 'smell', label: 'Smell' },
  { key: 'taste', label: 'Taste' },
  { key: 'feeling', label: 'Feeling' },
];

function detailLines(fields: { key: string; label: string }[], source: unknown): string {
  if (!source || typeof source !== 'object') return '';
  const record = source as Record<string, unknown>;
  return fields
    .map(({ key, label }) => {
      const text = recordedText(record[key]);
      return text ? `${label}: ${text}` : '';
    })
    .filter(Boolean)
    .join('\n');
}

/**
 * The case details saved on the initial consultation, in case-paper order. Empty boxes and a lone dash are
 * left out, so the card never shows an empty label. Prescription-only boxes are deliberately not here: this
 * card is the case before treatment, not the medicine given.
 */
export function caseBeforeTreatmentFields(visit: OpdVisit): CaseBeforeTreatmentField[] {
  const ch = (visit.caseHistory || {}) as unknown as Record<string, unknown>;
  const fields: CaseBeforeTreatmentField[] = [];
  const add = (label: string, value: unknown, wide = false) => {
    const text = recordedText(value);
    if (text) fields.push({ label, value: text, ...(wide ? { wide: true } : {}) });
  };

  add('Chief Complaints', ch.chiefComplaints, true);
  add('Associated Complaints & Physical Observations', ch.associatedComplaints);

  // An older visit has no thermals key and may still hold thermal text in sex. Split only the known
  // thermal tags for display; a new visit always has thermals: '', so its Sex text is left alone.
  const pg = visit.physicalGenerals || ({} as PhysicalGenerals);
  const legacySplit = legacySexThermalsFor(pg);
  const generalSource = legacySplit ? { ...pg, sex: legacySplit.sex, thermals: legacySplit.thermals } : pg;
  add('Physical Generals', [detailLines(GENERAL_FIELDS, generalSource), addictionSummary(pg.addictions)].filter(Boolean).join('\n'));

  const mind = detailLines(MIND_FIELDS, visit.mindLanguages);
  if (mind) fields.push({ label: 'Mind & Emotional Dispositions', value: mind });

  add('Disease Patterns & Relapses', ch.diseaseHistoryAndPattern);
  add('Family Medical History', ch.familyHistory);
  add('Surgical & Past History', ch.sexualAndSurgicalHistory);
  add('Emotional Triggers & Stress Factors', ch.turningAndTriggeringPoints);
  add('Ongoing Regular Medications', ch.ongoingMedicine);
  // New visits save investigations and diet advice separately. An older visit only has the combined
  // field, so its label keeps both names rather than pretending the diet note is missing.
  add(typeof ch.dietAdvice === 'string' ? 'Investigations' : 'Investigations & Diet Advised', ch.investigationDietAdvised);
  add('Diet Advice', ch.dietAdvice);
  add('Rubrics & Clinical Gestures', ch.rubricAndGesture);
  add('Case Synthesis & Miasmatic Totality', ch.summaryOfTheCase, true);

  return fields;
}

/**
 * The patient's initial consultation: visit 1 when it exists, otherwise the earliest visit before the open
 * one. Null when no earlier visit was saved. The details are read from that saved visit, so editing the
 * initial case paper later changes this card too. Matched by patient id, never by name.
 */
export function caseBeforeTreatment(
  visits: OpdVisit[],
  patientId: string,
  current?: Pick<OpdVisit, 'id' | 'visitNo' | 'date'> | null
): CaseBeforeTreatment | null {
  const history = earlierVisits(visits, patientId, current);
  if (history.length === 0) return null;
  const visit = history.find(v => v.visitNo === 1) ?? history[history.length - 1];
  return { visit, fields: caseBeforeTreatmentFields(visit) };
}
