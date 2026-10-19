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

export interface AdminPinRow {
  email: string;
  status: 'activated' | 'pending' | 'locked' | 'none';
  failedAttempts: number;
  createdAt: string;
  activatedAt: string | null;
  issuedByOwner: boolean;
}
export interface AdminPersonRow {
  clinicCode: string;
  clinicName: string;
  role: string;
  email: string;
  name: string;
  activation: 'activated' | 'pending' | 'locked' | 'none';
  joinedAt: string;
  lastSignInAt: string | null;
}

export const fetchAdminPins = async () => (await get<{ pins: AdminPinRow[] }>('/api/admin/pins')).pins;
export const fetchAdminPeople = async (q: string) =>
  (await get<{ people: AdminPersonRow[] }>(`/api/admin/people${q ? `?q=${encodeURIComponent(q)}` : ''}`)).people;

/** Sets or replaces the activation PIN for an email. Leave pin empty to let the server make one (returned once). */
export async function issueAdminPin(email: string, pin?: string): Promise<string | undefined> {
  const res = await apiFetch('/api/admin/pins', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, pin: pin || undefined }),
  });
  let data: any = null;
  try { data = await res.json(); } catch { /* not json */ }
  if (!res.ok || !data?.success) throw new Error(data?.message || 'Could not set the PIN.');
  return data.pin as string | undefined;
}
