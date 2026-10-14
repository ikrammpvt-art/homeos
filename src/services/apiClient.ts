import { getAccessToken, getActiveClinicCode } from './supabaseClient';

/** Headers the server's auth gate expects. The server decides role and clinic from the token. */
export function getAuthHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = { ...extra };
  const token = getAccessToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const clinic = getActiveClinicCode();
  if (clinic) headers['X-Clinic-Code'] = clinic;
  return headers;
}

/** fetch() for our own /api routes, with the signed-in user's token attached. */
export function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  for (const [k, v] of Object.entries(getAuthHeaders())) {
    if (!headers.has(k)) headers.set(k, v);
  }
  return fetch(input, { ...init, headers });
}
