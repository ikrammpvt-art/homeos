import { apiFetch } from './apiClient';
import { requestStepUp } from './adminMfa';
import { formatFullName } from '../utils/names';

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

export interface AdminDirectoryClinic { id: string; code: string; name: string }
export interface AdminDirectoryDoctor {
  userId: string;
  name: string;
  email: string;
  clinics: AdminDirectoryClinic[];
}
export interface AdminDoctorCursor { name: string; id: string }
export interface AdminPatientCursor { createdAt: string; id: string }
export type AdminPatientMatch = 'clinic-prn' | 'prn' | 'phone' | 'record-id' | 'name' | 'doctor-clinic' | 'clinic' | 'all' | 'hp-id';
export interface AdminDirectoryPatient extends Omit<AdminPatientRow, 'doctors'> {
  patientId: string;
  hpId?: string; // HomeOS Patient ID, unique across every clinic
  clinicId: string;
  doctors: { userId: string; name: string }[];
  matchKind: AdminPatientMatch;
}
export interface AdminDirectoryPage<T, C> { items: T[]; hasMore: boolean; nextCursor: C | null }
export interface AdminOverviewDoctor { userId: string; name: string; email: string; role: 'owner' | 'doctor' }
export interface AdminOverviewClinic {
  id: string; code: string; name: string; createdAt: string; patients: number; visits: number;
  lastVisitAt: string | null; desk: number; doctors: AdminOverviewDoctor[];
}
export interface AdminOverview {
  totals: { clinics: number; doctors: number; patients: number; visits: number };
  clinics: AdminOverviewClinic[];
  truncated: boolean;
}
export class AdminDirectoryError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

async function directoryPost<T>(path: string, body: object, signal?: AbortSignal): Promise<T> {
  const response = await apiFetch(path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal, cache: 'no-store',
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.success) {
    throw new AdminDirectoryError(data?.message || `Could not load the directory.${staleHint(response.status)}`, response.status);
  }
  return data as T;
}

export async function fetchDirectoryDoctors(input: { q: string; cursor?: AdminDoctorCursor | null }, signal?: AbortSignal): Promise<AdminDirectoryPage<AdminDirectoryDoctor, AdminDoctorCursor>> {
  const data = await directoryPost<{ doctors: AdminDirectoryDoctor[]; hasMore: boolean; nextCursor: AdminDoctorCursor | null }>('/api/admin/patient-doctors', input, signal);
  return { items: data.doctors, hasMore: data.hasMore, nextCursor: data.nextCursor };
}

export async function fetchDirectoryPatients(input: { q: string; doctorId?: string; clinicId?: string; cursor?: AdminPatientCursor | null }, signal?: AbortSignal): Promise<AdminDirectoryPage<AdminDirectoryPatient, AdminPatientCursor>> {
  type WirePatient = Omit<AdminDirectoryPatient, 'fullName'> & { nameParts: Parameters<typeof formatFullName>[0] };
  const data = await directoryPost<{ patients: WirePatient[]; hasMore: boolean; nextCursor: AdminPatientCursor | null }>('/api/admin/patient-search', input, signal);
  return { items: data.patients.map(({ nameParts, ...row }) => ({ ...row, fullName: formatFullName(nameParts) })), hasMore: data.hasMore, nextCursor: data.nextCursor };
}

export async function fetchDirectoryOverview(signal?: AbortSignal): Promise<AdminOverview> {
  const data = await directoryPost<AdminOverview & { success: boolean }>('/api/admin/directory-overview', {}, signal);
  return { totals: data.totals, clinics: data.clinics, truncated: data.truncated };
}

/** A 404 or 405 from the server usually means the server has not been updated to match the website yet. */
function staleHint(status: number): string {
  return status === 404 || status === 405 ? ' The server may not be updated yet (it answered ' + status + ').' : '';
}

async function get<T>(path: string): Promise<T> {
  const res = await apiFetch(path);
  let data: any = null;
  try { data = await res.json(); } catch { /* not json */ }
  if (!res.ok || !data?.success) throw new Error(res.status === 403 ? 'Not allowed.' : `Could not load this section.${staleHint(res.status)}`);
  return data as T;
}

export const fetchAdminClinics = async () => (await get<{ clinics: AdminClinicRow[] }>('/api/admin/clinics')).clinics;
export const fetchAdminMembers = async (code: string) => (await get<{ members: AdminMemberRow[] }>(`/api/admin/clinics/${encodeURIComponent(code)}/members`)).members;
export interface AdminSheetRow {
  code: string;
  name: string;
  state: 'reconnect' | 'error' | 'waiting' | 'ok' | 'none';
  mode?: 'robot' | 'google';
  googleEmail?: string;
  tab?: string;
  master?: boolean;
  lastSyncAt?: string | null;
  lastError?: string;
  retryAt?: string | null;
  connectedAt?: string;
}
export const fetchAdminSheets = async () => (await get<{ sheets: AdminSheetRow[] }>('/api/admin/sheets')).sheets;
export const fetchAdminAudit = async () => (await get<{ logs: AdminAuditRow[] }>('/api/admin/audit')).logs;
export const searchAdminPatients = async (q: string, clinic: string) =>
  (await get<{ patients: AdminPatientRow[] }>(
    `/api/admin/patients?q=${encodeURIComponent(q)}${clinic ? `&clinic=${encodeURIComponent(clinic)}` : ''}`
  )).patients;

export interface AdminPinRow {
  email: string;
  status: 'activated' | 'pending' | 'locked' | 'expired' | 'none';
  failedAttempts: number;
  createdAt: string;
  expiresAt: string | null;
  activatedAt: string | null;
  issuedByOwner: boolean;
  setBy: string;
}
export interface AdminPersonRow {
  userId: string;
  clinicCode: string;
  clinicName: string;
  role: string;
  email: string;
  name: string;
  activation: 'activated' | 'pending' | 'locked' | 'none';
  joinedAt: string;
  lastSignInAt: string | null;
  suspended: boolean;
  isAdmin: boolean;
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

export interface AdminAdminRow { email: string; addedAt: string; addedBy: string; isYou: boolean }

export const fetchAdminAdmins = async () => (await get<{ admins: AdminAdminRow[] }>('/api/admin/admins')).admins;

async function post(path: string, body: object, fallback: string, retried = false): Promise<any> {
  const res = await apiFetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let data: any = null;
  try { data = await res.json(); } catch { /* not json */ }
  // Risky actions need a code typed in the last few minutes: ask once, then send the same request again.
  if (res.status === 403 && data?.error === 'STEP_UP_REQUIRED' && !retried) {
    if (await requestStepUp()) return post(path, body, fallback, true);
    throw new Error('Cancelled: this action needs a code from your authenticator app.');
  }
  if (!res.ok || !data?.success) throw new Error(data?.message || `${fallback}${staleHint(res.status)}`);
  return data;
}

export const addAdmin = (email: string) => post('/api/admin/admins', { email }, 'Could not add this admin.');
export const removeAdmin = (email: string) => post('/api/admin/admins/remove', { email }, 'Could not remove this admin.');
export const revokeAdminPin = (email: string) => post('/api/admin/pins/revoke', { email }, 'Could not revoke this PIN.');
/** Deletes the person's login, PIN and clinic links. Their clinics and patients stay. The email must be typed again. */
export const removePerson = async (email: string, confirm: string): Promise<{ orphanedClinics: string[] }> => {
  const d = await post('/api/admin/people/remove', { email, confirm }, 'Could not remove this person.');
  return { orphanedClinics: Array.isArray(d.orphanedClinics) ? d.orphanedClinics : [] };
};
/** Permanently deletes a clinic and everything in it. The clinic code must be typed again. */
export const wipeClinic = async (code: string, confirm: string): Promise<{ members: number; patients: number; visits: number; photos: number }> => {
  const d = await post('/api/admin/clinics/wipe', { code, confirm }, 'Could not wipe this clinic.');
  return d.deleted;
};
export const setPersonSuspended = (email: string, suspend: boolean) =>
  post('/api/admin/people/suspend', { email, suspend }, suspend ? 'Could not suspend this person.' : 'Could not turn this person back on.');
/** Tests a PIN against the saved one. Says only match or no match; the saved PIN is never shown. */
export async function checkAdminPin(email: string, pin: string): Promise<{ match: boolean; status: string }> {
  const d = await post('/api/admin/pins/check', { email, pin }, 'Could not check the PIN.');
  return { match: Boolean(d.match), status: String(d.status || '') };
}

export interface AdminPersonDetail {
  userId: string;
  email: string;
  name: string;
  hasAccount: boolean;
  emailConfirmed: boolean;
  createdAt: string | null;
  lastSignInAt: string | null;
  suspended: boolean;
  isAdmin: boolean;
  isYou: boolean;
  pin: { status: 'activated' | 'pending' | 'locked' | 'none'; failedAttempts: number; setAt: string | null };
  clinics: { code: string; name: string; role: string; joinedAt: string }[];
}

/** One person by email or account ID: account, PIN state, suspension, admin flag and every clinic they belong to. */
export async function fetchAdminPerson(q: string): Promise<AdminPersonDetail> {
  const res = await apiFetch(`/api/admin/person?q=${encodeURIComponent(q)}`);
  let data: any = null;
  try { data = await res.json(); } catch { /* not json */ }
  if (!res.ok || !data?.success) throw new Error(data?.message || `Could not look this person up.${staleHint(res.status)}`);
  return data.person as AdminPersonDetail;
}

export interface AdminLogRow { id: number; adminEmail: string; action: string; detail: Record<string, any>; createdAt: string }

/** The admin log, newest first, 100 at a time. `before` is the last id shown, to fetch older rows. */
export async function fetchAdminLog(opts: { action?: string; q?: string; before?: number }): Promise<{ logs: AdminLogRow[]; more: boolean }> {
  const qs = new URLSearchParams();
  if (opts.action) qs.set('action', opts.action);
  if (opts.q) qs.set('q', opts.q);
  if (opts.before) qs.set('before', String(opts.before));
  const d = await get<{ logs: AdminLogRow[]; more: boolean }>(`/api/admin/log${qs.toString() ? `?${qs}` : ''}`);
  return { logs: d.logs, more: Boolean(d.more) };
}
