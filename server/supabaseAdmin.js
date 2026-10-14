import { optionalEnv } from './env.js';

/**
 * Thin helper for calls that use the Supabase secret key (skips RLS).
 * Server only. Callers must already have checked who is asking.
 */
function config() {
  const url = optionalEnv('SUPABASE_A_URL').replace(/\/+$/, '');
  const secretKey = optionalEnv('SUPABASE_A_SECRET_KEY');
  if (!url || !secretKey) throw new Error('Supabase is not configured on the server');
  return { url, secretKey };
}

export async function sbRequest(path, { method = 'GET', body, headers = {} } = {}) {
  const { url, secretKey } = config();
  const res = await fetch(`${url}${path}`, {
    method,
    headers: {
      apikey: secretKey,
      Authorization: `Bearer ${secretKey}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10000),
  });
  let json = null;
  const text = await res.text();
  if (text) {
    try { json = JSON.parse(text); } catch { json = text; }
  }
  return { ok: res.ok, status: res.status, json, headers: res.headers };
}

/** Exact row count for a table filter, e.g. countRows('patients', 'clinic_id=eq.<uuid>'). */
export async function countRows(table, filter) {
  const r = await sbRequest(`/rest/v1/${table}?select=*${filter ? `&${filter}` : ''}`, {
    method: 'HEAD',
    headers: { Prefer: 'count=exact', Range: '0-0' },
  });
  const range = r.headers.get('content-range') || '';
  const total = parseInt(range.split('/')[1], 10);
  return Number.isFinite(total) ? total : 0;
}
