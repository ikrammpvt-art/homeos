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

/**
 * Download one object from Supabase Storage as a Buffer. Never throws for HTTP failures or network
 * errors: returns { ok: false, status: 0, buffer: null } when the request itself failed.
 */
export async function sbStorageDownload(bucket, name) {
  const { url, secretKey } = config();
  const encodedName = String(name ?? '').split('/').map(encodeURIComponent).join('/');
  let res;
  try {
    res = await fetch(`${url}/storage/v1/object/${encodeURIComponent(bucket)}/${encodedName}`, {
      method: 'GET',
      headers: {
        apikey: secretKey,
        Authorization: `Bearer ${secretKey}`,
      },
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    return { ok: false, status: 0, buffer: null };
  }
  if (!res.ok) {
    try { await res.text?.(); } catch { /* ignore storage error body */ }
    return { ok: false, status: res.status, buffer: null };
  }
  try {
    const arrayBuffer = await res.arrayBuffer();
    return { ok: true, status: res.status, buffer: Buffer.from(arrayBuffer) };
  } catch {
    return { ok: false, status: 0, buffer: null };
  }
}

/** Delete one or more objects from a Supabase Storage bucket (bulk prefixes request). */
export async function sbStorageDelete(bucket, names) {
  const list = (Array.isArray(names) ? names : []).filter(n => typeof n === 'string' && n);
  if (list.length === 0) return { ok: true, status: 0, json: null, headers: null };
  return sbRequest(`/storage/v1/object/${encodeURIComponent(bucket)}`, {
    method: 'DELETE',
    body: { prefixes: list },
  });
}
