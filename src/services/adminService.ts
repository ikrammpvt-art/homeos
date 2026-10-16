import { apiFetch } from './apiClient';

export interface AdminClinicRow {
  code: string;
  name: string;
  createdAt: string;
  members: number;
  patients: number;
  visits: number;
}
export interface AdminMemberRow { role: string; email: string; createdAt: string }
export interface AdminAuditRow { id: number; clinicCode: string; table: string; action: string; changed: string[]; createdAt: string }

export interface AdminPatientRow {
  clinicCode: string;
  clinicName: string;
  prn: string;
  fullName: string;
  phone: string;
  doctors: string[];
  registeredAt: string;
}

async function get<T>(path: string): Promise<T> {
  const res = await apiFetch(path);
  let data: any = null;
  try { data = await res.json(); } catch { /* not json */ }
  if (!res.ok || !data?.success) throw new Error(res.status === 403 ? 'Not allowed.' : 'Could not load this section.');
  return data as T;
}

export const fetchAdminClinics = async () => (await get<{ clinics: AdminClinicRow[] }>('/api/admin/clinics')).clinics;
export const fetchAdminMembers = async (code: string) => (await get<{ members: AdminMemberRow[] }>(`/api/admin/clinics/${encodeURIComponent(code)}/members`)).members;
export const fetchAdminAudit = async () => (await get<{ logs: AdminAuditRow[] }>('/api/admin/audit')).logs;
export const searchAdminPatients = async (q: string, clinic: string) =>
  (await get<{ patients: AdminPatientRow[] }>(
    `/api/admin/patients?q=${encodeURIComponent(q)}${clinic ? `&clinic=${encodeURIComponent(clinic)}` : ''}`
  )).patients;
