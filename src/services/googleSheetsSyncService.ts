import { apiFetch } from './apiClient';

/**
 * The Google Sheet is a copy of the saved visits, made by the server (server/sheetsWorker.js).
 * The browser only links a sheet to the clinic and reads how the copy is going.
 */

export interface SheetStatus {
  connected: boolean;
  serviceAccountEmail: string;
  sheetUrl?: string;
  tab?: string;
  isMaster?: boolean;
  lastSyncAt?: string | null;
  lastError?: string | null;
  waitingUntil?: string | null;
  pendingVisits?: number;
}

/** Accepts a full Google Sheets link or a bare id and returns the id. */
export function extractSpreadsheetId(input: string): string {
  const trimmed = (input || '').trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return match?.[1] || trimmed;
}

async function post(path: string, body?: unknown) {
  const res = await apiFetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
  let data: any = null;
  try { data = await res.json(); } catch { /* not json */ }
  return { ok: res.ok && data?.success !== false, data };
}

export async function fetchSheetStatus(): Promise<SheetStatus | null> {
  try {
    const res = await apiFetch('/api/sheets/status');
    if (!res.ok) return null;
    const data = await res.json();
    return data?.success ? (data as SheetStatus) : null;
  } catch {
    return null;
  }
}

export async function connectSheet(sheetIdOrUrl: string, doctorName: string): Promise<{ status?: SheetStatus; error?: string }> {
  const spreadsheetId = extractSpreadsheetId(sheetIdOrUrl);
  if (!spreadsheetId) return { error: 'Paste the Google Sheet link or its id.' };
  try {
    const { ok, data } = await post('/api/sheets/connect', { spreadsheetId, doctorName });
    if (ok) return { status: data as SheetStatus };
    return { error: data?.message || 'Could not connect the sheet.' };
  } catch {
    return { error: 'Could not reach the server. Check your connection and try again.' };
  }
}

export async function resyncSheet(): Promise<boolean> {
  try { return (await post('/api/sheets/resync')).ok; } catch { return false; }
}

export async function disconnectSheet(): Promise<boolean> {
  try { return (await post('/api/sheets/disconnect')).ok; } catch { return false; }
}
