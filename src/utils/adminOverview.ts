import type { AdminDirectoryDoctor, AdminOverviewClinic } from '../services/adminService';

export interface OverviewDoctor extends AdminDirectoryDoctor {
  patients: number;
  visits: number;
  lastVisitAt: string | null;
}

/**
 * One row per doctor, built from the clinic list. A doctor in several clinics adds up their patients; two
 * doctors in the same clinic each show that clinic's patients (they share one patient list).
 */
export function doctorsFromClinics(clinics: AdminOverviewClinic[]): OverviewDoctor[] {
  const byId = new Map<string, OverviewDoctor>();
  for (const clinic of clinics) {
    for (const d of clinic.doctors) {
      const row = byId.get(d.userId) ?? { userId: d.userId, name: d.name, email: d.email, clinics: [], patients: 0, visits: 0, lastVisitAt: null };
      row.clinics.push({ id: clinic.id, code: clinic.code, name: clinic.name });
      row.patients += clinic.patients;
      row.visits += clinic.visits;
      if (clinic.lastVisitAt && (!row.lastVisitAt || clinic.lastVisitAt > row.lastVisitAt)) row.lastVisitAt = clinic.lastVisitAt;
      byId.set(d.userId, row);
    }
  }
  return [...byId.values()].sort((a, b) => b.patients - a.patients || a.name.localeCompare(b.name));
}

const has = (value: string, needle: string) => value.toLowerCase().includes(needle);

export function filterClinics(clinics: AdminOverviewClinic[], query: string): AdminOverviewClinic[] {
  const q = query.trim().toLowerCase();
  if (!q) return clinics;
  return clinics.filter(c => has(c.code, q) || has(c.name, q) || c.doctors.some(d => has(d.name, q) || has(d.email, q)));
}

export function filterDoctors(doctors: OverviewDoctor[], query: string): OverviewDoctor[] {
  const q = query.trim().toLowerCase();
  if (!q) return doctors;
  return doctors.filter(d => has(d.name, q) || has(d.email, q) || d.clinics.some(c => has(c.code, q) || has(c.name, q)));
}

/** "just now", "5 min ago", "3 h ago", "2 days ago", or "No visits yet". */
export function timeAgo(iso: string | null, now = Date.now()): string {
  if (!iso) return 'No visits yet';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return 'Unknown';
  const minutes = Math.max(0, Math.round((now - t) / 60000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;

/** "Last visit 3 days ago" or "No visits yet". */
export function lastVisitText(iso: string | null, now = Date.now()): string {
  return iso ? `Last visit ${timeAgo(iso, now)}` : 'No visits yet';
}
