import type { CaseTakingLink, OpdVisit } from '../types';
import { earlierVisits, recordedText } from './visitHistory';

/**
 * What the "Before Case Taking" step shows for one patient: the visits that came before the open one,
 * and whether each part of the case-taking record is actually there. Pure: the caller supplies the
 * visits, so the same function works for the clinic's live copy and for a fresh read from the database.
 */

/** The five parts the past-history window shows for every earlier visit, in reading order. */
export const CASE_TAKING_SECTIONS = [
  { key: 'chiefComplaints', label: 'Chief complaints' },
  { key: 'associatedComplaints', label: 'Associated complaints' },
  { key: 'audioTranscript', label: 'Voice transcript' },
  { key: 'caseSynthesis', label: 'Case synthesis' },
  { key: 'prescriptions', label: 'Prescriptions' },
] as const;

export type CaseTakingSectionKey = (typeof CASE_TAKING_SECTIONS)[number]['key'];

export interface CaseTakingAvailability {
  key: CaseTakingSectionKey;
  label: string;
  /** How many earlier visits hold something in this part. 0 means nothing was recorded there. */
  visits: number;
}

export interface BeforeCaseTaking {
  /** The patient whose record this is. */
  patientId: string;
  /** The consultation being written now; never part of its own history. */
  currentVisitId: string;
  currentVisitNo: number;
  /** Earlier visits, newest first, the same order the follow-up file uses. */
  previousVisits: OpdVisit[];
  /** Their ids, so the link from patient to each earlier visit is explicit. */
  previousVisitIds: string[];
  /** What the history window can actually show, part by part. */
  availability: CaseTakingAvailability[];
}

/** True when this visit holds something in that part of the case-taking record. */
export function hasCaseTakingSection(visit: OpdVisit, key: CaseTakingSectionKey): boolean {
  if (key === 'prescriptions') return (visit.prescriptions || []).length > 0;
  if (key === 'audioTranscript') {
    return Boolean(recordedText(visit.caseHistory?.audioTranscript) || recordedText(visit.audioTranscript));
  }
  if (key === 'caseSynthesis') return Boolean(recordedText(visit.caseHistory?.summaryOfTheCase));
  return Boolean(recordedText(visit.caseHistory?.[key]));
}

/**
 * The patient's earlier visits, plus an honest count of what each one recorded. A visit belongs to the
 * history only when its patient id matches and it comes before the open consultation, so one patient's
 * records can never appear under another patient, and today's visit is never listed as its own history.
 */
export function beforeCaseTaking(
  visits: OpdVisit[],
  patientId: string,
  current?: Pick<OpdVisit, 'id' | 'visitNo' | 'date'> | null,
): BeforeCaseTaking {
  const previousVisits = earlierVisits(visits, patientId, current);
  return {
    patientId,
    currentVisitId: current?.id || '',
    currentVisitNo: current?.visitNo || 0,
    previousVisits,
    previousVisitIds: previousVisits.map(v => v.id),
    availability: CASE_TAKING_SECTIONS.map(section => ({
      ...section,
      visits: previousVisits.filter(v => hasCaseTakingSection(v, section.key)).length,
    })),
  };
}

/**
 * The durable relationship saved on the current consultation: this patient, this visit, and the
 * exact earlier visit ids that were read from the server. It lets a later screen prove the history
 * was loaded for this consultation instead of rebuilding a guess from dates.
 */
export function caseTakingLink(result: BeforeCaseTaking, fetchedAt = new Date().toISOString()): CaseTakingLink {
  return {
    patientId: result.patientId,
    currentVisitId: result.currentVisitId,
    previousVisitIds: result.previousVisitIds,
    fetchedAt,
  };
}
