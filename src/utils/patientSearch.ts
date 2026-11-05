import type { OpdVisit, Patient } from '../types';
import { prnIsExact, prnMatches } from './prn';
import { hpIdMatches } from './patientId';
import { buildSearchIndex, searchIndex, type SearchField, type SearchIndex } from './fuzzySearch';

/** The patient details every patient search looks at, with how much each one counts. */
export function patientSearchFields(p: Patient): SearchField[] {
  return [
    { key: 'name', text: [p.firstName, p.middleName, p.surname].filter(Boolean).join(' ') },
    { key: 'phone', text: p.phone, phone: true, weight: 0.9 },
    { key: 'city', text: p.city, weight: 0.5 },
    { key: 'occupation', text: p.occupation, weight: 0.4 },
    { key: 'email', text: p.email, weight: 0.5 },
  ];
}

// One index per patients list, reused across keystrokes until the list changes.
const cache = new WeakMap<Patient[], SearchIndex<Patient>>();
export function patientIndex(patients: Patient[]): SearchIndex<Patient> {
  let index = cache.get(patients);
  if (!index) { index = buildSearchIndex(patients, patientSearchFields); cache.set(patients, index); }
  return index;
}

export interface PatientHit { patient: Patient; score: number; /** 'name', 'phone', 'city', 'PRN', 'Patient ID', ... */ field: string; }

/**
 * Patients for a typed query, best first: an exact PRN on top, then PRN / Patient ID matches,
 * then names, phones and cities, with spelling mistakes allowed.
 */
export function findPatients(patients: Patient[], query: string, limit = 20): PatientHit[] {
  if (!String(query ?? '').trim()) return [];
  const byId = new Map<string, PatientHit>();
  for (const hit of searchIndex(patientIndex(patients), query, limit)) {
    byId.set(hit.item.id, { patient: hit.item, score: hit.score, field: hit.matchedFields[0] || 'name' });
  }
  for (const p of patients) {
    const exact = prnIsExact(p.prn, query);
    const field = exact || prnMatches(p.prn, query) ? 'PRN' : hpIdMatches(p.hpId, query) ? 'Patient ID' : '';
    if (!field) continue;
    const score = exact ? 1000 : 300;
    const prev = byId.get(p.id);
    if (!prev || prev.score < score) byId.set(p.id, { patient: p, score, field });
  }
  return [...byId.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}

/** The visit text a doctor's search looks at (complaints, remedies, rubrics, synthesis, notes). */
export function visitSearchFields(v: OpdVisit): SearchField[] {
  return [
    { key: 'complaint', text: v.caseHistory?.chiefComplaints, weight: 0.6 },
    { key: 'associated', text: v.caseHistory?.associatedComplaints, weight: 0.5 },
    { key: 'remedy', text: (v.prescriptions || []).map(r => `${r.medicineName} ${r.potency}`).join(' '), weight: 0.6 },
    { key: 'rubric', text: (v.symptoms || []).map(s => s.rubricName || s.symptom).join(' '), weight: 0.5 },
    { key: 'synthesis', text: v.caseHistory?.summaryOfTheCase, weight: 0.45 },
    { key: 'notes', text: v.doctorNotes, weight: 0.45 },
  ];
}

/** Front desk staff never see clinical text, so for them there is no visit index at all. */
export function visitSearchIndex(visits: OpdVisit[], isReceptionist: boolean): SearchIndex<OpdVisit> | null {
  return isReceptionist ? null : buildSearchIndex(visits, visitSearchFields);
}
