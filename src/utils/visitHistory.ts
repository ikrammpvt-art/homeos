import type { OpdVisit } from '../types';

/**
 * The patient's visits that came before the open one, newest first. Later visits are left out, so opening
 * visit 2 of 4 shows visit 1 as "the last visit", not visit 4. Visits are matched by patient id only.
 */
export function earlierVisits(visits: OpdVisit[], patientId: string, current?: Pick<OpdVisit, 'id' | 'visitNo' | 'date'> | null): OpdVisit[] {
  return visits
    .filter(v => v.patientId === patientId && v.id !== current?.id && isBefore(v, current))
    .sort((a, b) => {
      if (a.visitNo && b.visitNo && a.visitNo !== b.visitNo) return b.visitNo - a.visitNo;
      return String(b.date).localeCompare(String(a.date));
    });
}

function isBefore(v: OpdVisit, current?: Pick<OpdVisit, 'visitNo' | 'date'> | null): boolean {
  if (!current) return true;
  if (v.visitNo && current.visitNo && v.visitNo !== current.visitNo) return v.visitNo < current.visitNo;
  // Same number (briefly possible before the database renumbers a new visit): fall back to the date.
  if (v.date && current.date) return String(v.date) <= String(current.date);
  return true;
}

export function isCompletedVisit(v: Pick<OpdVisit, 'status'>): boolean {
  return v.status === 'Completed';
}

/** Text written in a case-history field, or '' when the field is empty or only holds a dash. */
export function recordedText(value: unknown): string {
  const text = String(value ?? '').trim();
  return text === '-' ? '' : text;
}

/**
 * Adds the previous visit's case synthesis to today's text. Empty today = take it as is; already there =
 * no change; otherwise it goes below what the doctor has typed, so nothing they wrote is lost.
 */
export function addPreviousSynthesis(today: string, previous: string): string {
  const prev = recordedText(previous);
  const now = String(today ?? '');
  if (!prev) return now;
  if (!now.trim()) return prev;
  if (now.includes(prev)) return now;
  return `${now.trimEnd()}\n\n${prev}`;
}
