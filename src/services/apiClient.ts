import { getAccessToken, getActiveClinicCode } from './supabaseClient';

/**
 * Where the server lives. Empty means "the same address as this page" (local development).
 * In production the site is on Cloudflare and the server on Cloud Run, so the build sets
 * VITE_API_BASE_URL (for example https://api.homeos.in). No trailing slash.
 */
const API_BASE = String(import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

/** Full address for one of our /api routes. */
export function apiUrl(path: string): string {
  return path.startsWith('/') ? `${API_BASE}${path}` : path;
}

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
  return fetch(apiUrl(input), { ...init, headers });
}
