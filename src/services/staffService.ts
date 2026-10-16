import { apiFetch } from './apiClient';

export interface StaffMember {
  userId: string;
  email: string;
  name: string;
  role: 'owner' | 'doctor' | 'receptionist';
}

async function parse(res: Response) {
  let data: any = null;
  try { data = await res.json(); } catch { /* not json */ }
  return data;
}

export async function listStaff(): Promise<StaffMember[]> {
  const res = await apiFetch('/api/staff');
  const data = await parse(res);
  if (!res.ok || !data?.success) throw new Error(data?.error || 'Could not load staff.');
  return data.staff;
}

export async function addStaff(input: { email: string; password: string; name: string; role: 'doctor' | 'receptionist' }) {
  const res = await apiFetch('/api/staff', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await parse(res);
  if (!res.ok || !data?.success) throw new Error(data?.error || 'Could not add this person.');
  return data.staff as StaffMember;
}

export async function removeStaff(userId: string) {
  const res = await apiFetch('/api/staff/remove', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId }),
  });
  const data = await parse(res);
  if (!res.ok || !data?.success) throw new Error(data?.error || 'Could not remove this person.');
}
