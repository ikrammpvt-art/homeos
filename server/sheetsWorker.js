import { sbRequest } from './supabaseAdmin.js';
import { createSheetsClient, buildRow, indexRows, rowKey, isRateLimit } from './sheetsMirror.js';
import { accessTokenForClinic, GoogleAccessRemoved } from './googleDrive.js';

/**
 * Copies changed visits from the database into each clinic's Google Sheet, one row per visit.
 *
 *  1. claim a batch of visits that changed since they were last written (the database hands the
 *     same visit to only one worker at a time);
 *  2. for each clinic: read the tab, find each visit's row by PRN + visit number, rewrite that
 *     row in place or add a new one;
 *  3. mark each visit written, using the updated_at value it had when we read it, so an edit made
 *     while we were writing is picked up on the next run.
 *
 * It never deletes rows. If Google refuses (rate limit, no access), the clinic waits a while and
 * nothing is lost: the visits stay marked as not yet written.
 */

const BACKOFF_RATE_LIMIT_MS = 2 * 60 * 1000;
const BACKOFF_OTHER_ERROR_MS = 10 * 60 * 1000;

let running = false;

const inList = ids => `in.(${ids.join(',')})`;

async function releaseClaims(visitIds) {
  if (!visitIds.length) return;
  await sbRequest(`/rest/v1/visits?id=${inList(visitIds)}`, {
    method: 'PATCH',
    body: { sheet_claimed_until: null },
    headers: { Prefer: 'return=minimal' },
  });
}

async function syncOneClinic({ client, sheet, clinicCode, visits, patientsById }) {
  await client.ensureTab(sheet.spreadsheet_id, sheet.tab_name);
  const existing = indexRows(await client.readRows(sheet.spreadsheet_id, sheet.tab_name));

  const updates = [];
  const appends = [];
  const seen = new Set();
  for (const visit of visits) {
    const patient = patientsById.get(visit.patient_id);
    if (!patient) continue; // cannot happen (foreign key), but never write a half row
    const key = rowKey(patient.prn, visit.visit_no);
    if (seen.has(key)) continue;
    seen.add(key);
    const found = existing.get(key);
    const values = buildRow({ patient, visit, clinicCode, existing: found?.cells || null });
    if (found) updates.push({ rowIndex: found.rowIndex, values });
    else appends.push(values);
  }

  await client.updateRows(sheet.spreadsheet_id, sheet.tab_name, updates);
  await client.appendRows(sheet.spreadsheet_id, sheet.tab_name, appends);
  return { updated: updates.length, appended: appends.length };
}

/**
 * The Google client for one clinic's sheet: our robot account, or the owner's own Google access
 * (Google Drive mode, see googleDrive.js).
 */
export function clientForSheet(sheet, robot = createSheetsClient()) {
  if (sheet.mode !== 'google') return robot;
  return createSheetsClient({ getToken: () => accessTokenForClinic(sheet.clinic_id, sheet.refresh_token_enc) });
}

/**
 * One pass. Safe to call from a scheduler every minute. Returns counts only (no patient details).
 * `client` (one client for every clinic) or `clientFor` (sheet -> client) can be replaced in tests.
 */
export async function runSheetsSyncOnce({ limit = 100, client = null, clientFor = null } = {}) {
  const robot = client || createSheetsClient();
  const pick = clientFor || (client ? () => client : sheet => clientForSheet(sheet, robot));
  if (running) return { skipped: true, reason: 'already running' };
  running = true;
  const result = { claimed: 0, updated: 0, appended: 0, clinics: 0, failedClinics: 0 };
  try {
    const claimed = await sbRequest('/rest/v1/rpc/claim_sheet_visits', { method: 'POST', body: { p_limit: limit } });
    if (!claimed.ok) throw new Error(`claim failed (${claimed.status})`);
    const visits = claimed.json || [];
    result.claimed = visits.length;
    if (!visits.length) return result;

    const clinicIds = [...new Set(visits.map(v => v.clinic_id))];
    const sheetsRes = await sbRequest(`/rest/v1/clinic_sheets?clinic_id=${inList(clinicIds)}&select=*`);
    const clinicsRes = await sbRequest(`/rest/v1/clinics?id=${inList(clinicIds)}&select=id,code`);
    const patientIds = [...new Set(visits.map(v => v.patient_id))];
    const patientsRes = await sbRequest(`/rest/v1/patients?id=${inList(patientIds)}&select=id,prn,data`);
    if (!sheetsRes.ok || !clinicsRes.ok || !patientsRes.ok) {
      await releaseClaims(visits.map(v => v.id));
      throw new Error('lookup failed');
    }
    const sheetByClinic = new Map(sheetsRes.json.map(s => [s.clinic_id, s]));
    const codeByClinic = new Map(clinicsRes.json.map(c => [c.id, c.code]));
    const patientsById = new Map(patientsRes.json.map(p => [p.id, p]));

    for (const clinicId of clinicIds) {
      const mine = visits.filter(v => v.clinic_id === clinicId);
      const sheet = sheetByClinic.get(clinicId);
      if (!sheet) { await releaseClaims(mine.map(v => v.id)); continue; }
      result.clinics++;
      try {
        const done = await syncOneClinic({
          client: pick(sheet),
          sheet,
          clinicCode: codeByClinic.get(clinicId) || '',
          visits: mine,
          patientsById,
        });
        result.updated += done.updated;
        result.appended += done.appended;

        // Mark written. The value is the updated_at we READ, not "now".
        await Promise.all(mine.map(v =>
          sbRequest(`/rest/v1/visits?id=eq.${v.id}`, {
            method: 'PATCH',
            body: { sheet_synced_at: v.updated_at, sheet_claimed_until: null },
            headers: { Prefer: 'return=minimal' },
          })
        ));
        await sbRequest(`/rest/v1/clinic_sheets?clinic_id=eq.${clinicId}`, {
          method: 'PATCH',
          body: { last_sync_at: new Date().toISOString(), last_error: null, next_try_at: null },
          headers: { Prefer: 'return=minimal' },
        });
      } catch (err) {
        result.failedClinics++;
        await releaseClaims(mine.map(v => v.id));
        if (err instanceof GoogleAccessRemoved) {
          // The owner removed HomeoOS from their Google account. Stop until they reconnect; nothing is lost.
          await sbRequest(`/rest/v1/clinic_sheets?clinic_id=eq.${clinicId}`, {
            method: 'PATCH',
            body: { needs_reconnect: true, last_error: err.message },
            headers: { Prefer: 'return=minimal' },
          });
          continue;
        }
        const wait = isRateLimit(err) ? BACKOFF_RATE_LIMIT_MS : BACKOFF_OTHER_ERROR_MS;
        await sbRequest(`/rest/v1/clinic_sheets?clinic_id=eq.${clinicId}`, {
          method: 'PATCH',
          body: { last_error: String(err.message || err).slice(0, 300), next_try_at: new Date(Date.now() + wait).toISOString() },
          headers: { Prefer: 'return=minimal' },
        });
      }
    }
    return result;
  } finally {
    running = false;
  }
}

/** Starts a timer inside this process. Used only when SHEETS_WORKER_INTERVAL_MS is set (otherwise a scheduler calls the cron route). */
export function startSheetsWorkerTimer(intervalMs) {
  if (!intervalMs || intervalMs < 15000) return null;
  const t = setInterval(() => {
    runSheetsSyncOnce().then(r => {
      if (r.claimed) console.log(`[Sheets worker] claimed ${r.claimed}, updated ${r.updated}, added ${r.appended}, failed clinics ${r.failedClinics}`);
    }).catch(err => console.warn('[Sheets worker] run failed:', err.message));
  }, intervalMs);
  t.unref?.();
  return t;
}
