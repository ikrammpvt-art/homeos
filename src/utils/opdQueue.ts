import type { OpdVisit } from '../types';

/** The day written on a visit when it is made (createOpdVisit uses the ISO date), so the two always match. */
export const visitDay = (now: Date = new Date()): string => now.toISOString().split('T')[0];

/** Today's visits only, in the order they were loaded (newest first). */
export function todaysQueue(visits: OpdVisit[], day: string = visitDay()): OpdVisit[] {
  return visits.filter(v => v.date === day);
}

/** The patient's visit from today that is not finished yet, so picking them again does not make a second token. */
export function openVisitToday(visits: OpdVisit[], patientId: string, day: string = visitDay()): OpdVisit | undefined {
  return visits.find(v => v.patientId === patientId && v.date === day && v.status !== 'Completed');
}
