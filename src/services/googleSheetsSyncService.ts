import { apiFetch } from './apiClient';

/**
 * The Google Sheet is a copy of the saved visits, made by the server (server/sheetsWorker.js).
 * The browser only links a sheet to the clinic and reads how the copy is going.
 */

export interface SheetStatus {
  connected: boolean;
  serviceAccountEmail: string;
  googleAvailable?: boolean;   // the server can create a sheet in the owner's own Google Drive
  mode?: 'robot' | 'google';   // robot = shared with our service account; google = in the owner's Drive
  googleEmail?: string;        // which Google account owns the sheet (google mode)
  needsReconnect?: boolean;    // the owner removed HomeoOS from their Google account
  sheetUrl?: string;
  tab?: string;
  tabs?: { visits: string; patients: string; certificates: string };
  isMaster?: boolean;
  layoutVersion?: number;
  lastSyncAt?: string | null;
  lastError?: string | null;
  waitingUntil?: string | null;
  pendingVisits?: number;
  pendingPatients?: number;
  pendingCertificates?: number;
}

export interface SheetCheck {
  ok: boolean;
  needsReconnect?: boolean;
  layoutVersion?: number;
  tabs?: string[];
  visits?: { rows: number; duplicates: number; missingPrn: number; layoutOk: boolean };
  patients?: { rows: number; duplicates: number; missingPrn: number; layoutOk: boolean };
  certificates?: { rows: number; duplicates: number; layoutOk: boolean };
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

/**
 * "Create my sheet": asks the server for Google's address, then the browser goes there. Google shows its own
 * screen; after Allow it sends the owner back to HomeoOS with ?sheets=connected (see takeSheetReturn).
 */
export async function startGoogleSheet(doctorName: string): Promise<{ url?: string; error?: string }> {
  try {
    const { ok, data } = await post('/api/sheets/google/start', { doctorName });
    if (ok && typeof data?.url === 'string' && data.url.startsWith('https://accounts.google.com/')) return { url: data.url };
    return { error: data?.message || 'Could not start the connection to Google.' };
  } catch {
    return { error: 'Could not reach the server. Check your connection and try again.' };
  }
}

// What Google's round trip ended with (?sheets=...). Read once from the address bar, then removed from it.
let sheetReturn: string | null = null;
let sheetReturnWhy = '';
export function consumeSheetReturnFromUrl(): boolean {
  try {
    const u = new URL(window.location.href);
    const v = u.searchParams.get('sheets');
    if (!v) return false;
    sheetReturnWhy = u.searchParams.get('why') || '';
    u.searchParams.delete('sheets');
    u.searchParams.delete('why');
    window.history.replaceState(window.history.state, '', u.pathname + u.search + u.hash);
    sheetReturn = v;
    return true;
  } catch {
    return false;
  }
}

const RETURN_TEXT: Record<string, { type: 'success' | 'error'; text: string }> = {
  connected: { type: 'success', text: 'Your sheet is ready in your Google Drive. Your visits will appear in it within a minute or two.' },
  cancelled: { type: 'error', text: 'Google was closed before you pressed Allow. Nothing was changed.' },
  'no-permission': { type: 'error', text: 'Google did not give HomeoOS permission to create the sheet. Try again and leave the Google Drive box ticked.' },
  'not-owner': { type: 'error', text: 'Only the clinic owner can connect a sheet.' },
  failed: { type: 'error', text: 'Google did not finish the connection. Try again in a minute.' },
  expired: { type: 'error', text: 'The Google window was open for more than 10 minutes. Press "Create my sheet" again.' },
};

// Which step stopped a failed connection (fixed codes from the server, never Google's own text).
const FAILED_STEP: Record<string, string> = {
  exchange: 'Google did not accept the sign-in.',
  create: 'Google would not create the sheet in your Drive.',
  save: 'HomeoOS could not save the connection.',
};

export interface SheetReturn { code: string; type: 'success' | 'error'; text: string }

/**
 * The result of the last round trip to Google, once. `check` means the Google link was opened a second
 * time (reload or Back): there is no message, the window just shows the real status.
 */
export function takeSheetReturn(): SheetReturn | null {
  const v = sheetReturn;
  const why = sheetReturnWhy;
  sheetReturn = null;
  sheetReturnWhy = '';
  if (!v) return null;
  if (v === 'check') return { code: 'check', type: 'success', text: '' };
  const code = RETURN_TEXT[v] ? v : 'failed';
  const base = RETURN_TEXT[code];
  const step = code === 'failed' ? FAILED_STEP[why] : '';
  return { code, ...base, text: step ? `${step} Try again in a minute.` : base.text };
}

/** Copy this clinic now, without waiting for the once-a-minute worker. */
export async function syncSheetNow(): Promise<{ ok: boolean; waiting?: string; message?: string }> {
  try {
    const { ok, data } = await post('/api/sheets/sync-now');
    // `retryAt` = resting after Google's last error; otherwise another copy holds the clinic for a moment.
    const waiting = data?.reason === 'reconnect' ? 'reconnect' : data?.retryAt ? 'later' : data?.waiting ? 'busy' : undefined;
    return { ok, waiting, message: data?.message };
  } catch {
    return { ok: false, message: 'Could not reach the server.' };
  }
}

/** Rebuild the sheet layout and copy the clinic again (owner only). */
export async function repairSheet(): Promise<{ ok: boolean; message?: string }> {
  try {
    const { ok, data } = await post('/api/sheets/repair');
    return { ok, message: data?.message };
  } catch {
    return { ok: false, message: 'Could not reach the server.' };
  }
}

/** The sheet's file name in Google Drive (owner only). Null when it cannot be read right now. */
export async function getSheetName(): Promise<string | null> {
  try {
    const res = await apiFetch('/api/sheets/name');
    const data = await res.json().catch(() => null);
    return res.ok && data?.success ? String(data.title || '') : null;
  } catch {
    return null;
  }
}

/** Renames the sheet file in Google Drive (owner only). Tabs, rows and the link stay the same. */
export async function renameSheet(title: string): Promise<{ ok: boolean; title?: string; message?: string }> {
  try {
    const { ok, data } = await post('/api/sheets/name', { title });
    return { ok, title: data?.title, message: data?.message };
  } catch {
    return { ok: false, message: 'Could not reach the server.' };
  }
}

/** Read-only health check of the sheet (owner only). */
export async function checkSheet(): Promise<{ ok: boolean; check?: SheetCheck; message?: string }> {
  try {
    const { ok, data } = await post('/api/sheets/check');
    return { ok, check: data?.check, message: data?.message };
  } catch {
    return { ok: false, message: 'Could not reach the server.' };
  }
}

// After a save, ask the server to copy this clinic shortly. Saves within a few seconds are coalesced,
// and repeated saves cannot hammer the server: at most one nudge every 4 seconds.
let nudgeTimer: ReturnType<typeof setTimeout> | null = null;
let lastNudgeAt = 0;
export function nudgeSheetSync(): void {
  try {
    if (Date.now() - lastNudgeAt < 4000) return;
    if (nudgeTimer) clearTimeout(nudgeTimer);
    nudgeTimer = setTimeout(() => {
      nudgeTimer = null;
      lastNudgeAt = Date.now();
      post('/api/sheets/sync-now').catch(() => {});
    }, 2500);
  } catch {
    // No timers (for example during a test): the worker still copies within a minute.
  }
}
