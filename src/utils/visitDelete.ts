import type { OpdVisit } from '../types';

const hasText = (value: unknown) => typeof value === 'string' && value.trim() !== '';

/**
 * True when a doctor has written something in this visit: case notes, symptoms, a remedy, a
 * transcript, or it was marked Consulted. An entry made by mistake (just registered, still
 * waiting, nothing written) is false. The delete dialog asks for a typed word only when this is true.
 */
export function visitHasClinicalContent(visit: OpdVisit): boolean {
  if (visit.status === 'Completed') return true;
  if (visit.prescriptions?.length || visit.symptoms?.length) return true;
  if (hasText(visit.doctorNotes) || hasText(visit.audioTranscript)) return true;
  const history = visit.caseHistory || ({} as OpdVisit['caseHistory']);
  return Object.entries(history).some(([key, value]) => key !== 'caseTakingMode' && hasText(value));
}
