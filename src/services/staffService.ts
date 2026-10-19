import { apiFetch } from './apiClient';

export interface StaffMember {
  userId: string;
  email: string;
  name: string;
  role: 'owner' | 'doctor' | 'receptionist';
  /** Has this person entered their one-time PIN yet? */
  activation?: 'activated' | 'pending' | 'locked' | 'none';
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

export async function addStaff(input: { email: string; password: string; name: string; role: 'doctor' | 'receptionist'; pin?: string }): Promise<{ staff: StaffMember; pin?: string }> {
  const res = await apiFetch('/api/staff', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await parse(res);
  if (!res.ok || !data?.success) throw new Error(data?.error || 'Could not add this person.');
  return { staff: data.staff as StaffMember, pin: data.pin as string | undefined };
}

/** New PIN for a person in this clinic. Leave pin empty to let the server make one (returned once). */
export async function resetStaffPin(userId: string, pin?: string): Promise<string | undefined> {
  const res = await apiFetch('/api/staff/pin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId, pin: pin || undefined }),
  });
  const data = await parse(res);
  if (!res.ok || !data?.success) throw new Error(data?.error || 'Could not set the PIN.');
  return data.pin as string | undefined;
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
