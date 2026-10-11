import { apiFetch } from './apiClient';
import { Patient, OpdVisit, CertificateRecord } from '../types';

export interface ClinicRecords { patients: Patient[]; visits: OpdVisit[]; certificates: CertificateRecord[] }
export const emptyRecords = (): ClinicRecords => ({ patients: [], visits: [], certificates: [] });
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function changedRecords(current: ClinicRecords, base: ClinicRecords): ClinicRecords {
  const changed = <T extends { id: string }>(list: T[], previous: T[]) => {
    const map = new Map(previous.map(item => [item.id, item]));
    return list.filter(item => !equal(item, map.get(item.id)));
  };
  return { patients: changed(current.patients, base.patients), visits: changed(current.visits, base.visits),
    certificates: changed(current.certificates, base.certificates) };
}

function preserveChanges(current: any, submitted: any, saved: any): any {
  if (equal(current, submitted)) return saved;
  if (current && submitted && saved && !Array.isArray(current) && typeof current === 'object') {
    const result = { ...saved };
    for (const key of Object.keys(current)) result[key] = preserveChanges(current[key], submitted[key], saved[key]);
    return result;
  }
  return current;
}
export function rebaseRecords(current: ClinicRecords, submitted: ClinicRecords, saved: ClinicRecords): ClinicRecords {
  const rebase = <T extends { id: string }>(list: T[], sent: T[], received: T[]): T[] => {
    const sentMap = new Map(sent.map(item => [item.id, item]));
    const currentMap = new Map(list.map(item => [item.id, item]));
    const result = received.map(item => currentMap.has(item.id) && sentMap.has(item.id)
      ? preserveChanges(currentMap.get(item.id), sentMap.get(item.id), item) : item);
    for (const item of list) if (!received.some(r => r.id === item.id)) result.push(item);
    return result;
  };
  return { patients: rebase(current.patients, submitted.patients, saved.patients),
    visits: rebase(current.visits, submitted.visits, saved.visits),
    certificates: rebase(current.certificates, submitted.certificates, saved.certificates) };
}

export async function loadClinicRecords(clinicCode: string, token: string, signal?: AbortSignal): Promise<ClinicRecords> {
  const res = await apiFetch(`/api/clinic-data?clinicCode=${encodeURIComponent(clinicCode)}`, {
    headers: { Authorization: `Bearer ${token}` }, signal
  });
  const result = await res.json();
  if (!res.ok || !result.success) throw new Error(result.error || 'Unable to load clinic records.');
  return result.data;
}
export async function saveClinicRecords(clinicCode: string, token: string, current: ClinicRecords, base: ClinicRecords): Promise<ClinicRecords> {
  const changes = changedRecords(current, base);
  const res = await apiFetch('/api/clinic-data', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ clinicCode, ...changes, baseData: base })
  });
  const result = await res.json();
  if (!res.ok || !result.success) throw new Error(result.error || 'Unable to save clinic records.');
  return result.data;
}
