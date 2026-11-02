import { sbRequest } from './supabaseAdmin.js';
import {
  createSheetsClient, buildRow, buildPatientRow, buildCertificateRow,
  indexRows, indexPatientRows, indexCertificateRows, rowKey, normalizePrn,
  ensureLayout, ensureReadMe, visitLayout, patientLayout, certificateLayout, doctorNameFromTab,
  isRateLimit, DATA_START_ROW, PATIENT_TAB, CERTIFICATE_TAB,
} from './sheetsMirror.js';
import { accessTokenForClinic, GoogleAccessRemoved } from './googleDrive.js';
import { fetchPendingDeletions, applySheetDeletions } from './sheetsDeletions.js';

/**
 * Copies the clinic's patients, visits and certificates into its Google Sheet.
 *
 *  1. claim a batch of visits that changed since they were last written (the database hands the
 *     same visit to only one worker at a time);
 *  2. for each clinic: make sure the three readable tabs exist, read them, and rewrite each row in
 *     place by its key (PRN + visit number, PRN, or certificate id). A new record is appended once.
 *  3. mark each visit written, using the updated_at value it had when we read it, so an edit made
 *     while we were writing is picked up on the next run.
 *
 * Patients and certificates are chosen by their updated_at against the clinic's last_sync_at
 * watermark, so no new database columns are needed. The watermark only moves after a successful
 * write, and it is set to the run's start time (or just before the last row when a batch is full),
 * so nothing is skipped if a doctor saves during the run.
 *
 * It never deletes or clears rows, with one exception: the row of a visit a doctor deleted on purpose
 * (sheetsDeletions.js, one exact row by PRN + visit number). If Google refuses (rate limit, no access), the clinic waits a
 * while and nothing is lost: the visits stay marked as not yet written.
 */

const BACKOFF_RATE_LIMIT_MS = 2 * 60 * 1000;
const BACKOFF_OTHER_ERROR_MS = 10 * 60 * 1000;
const CLAIM_MS = 5 * 60 * 1000;
const LOCK_MS = 10 * 60 * 1000;
const MAX_CHANGED = 500;
const NUDGE_VISIT_LIMIT = 25;
const NUDGE_CHANGED = 200;
const RECENT_EDIT_MS = 10 * 60 * 1000;

let running = false;

const inList = ids => `in.(${ids.join(',')})`;
const nowIso = () => new Date().toISOString();
const enc = s => encodeURIComponent(s);
const later = ms => new Date(Date.now() + ms).toISOString();

async function releaseClaims(visitIds) {
  if (!visitIds.length) return;
  await sbRequest(`/rest/v1/visits?id=${inList(visitIds)}`, {
    method: 'PATCH',
    body: { sheet_claimed_until: null },
    headers: { Prefer: 'return=minimal' },
  });
}

/** Claims visits for the nudge path, using the same bookkeeping column as the cron claim RPC. */
async function claimVisitsNow(ids) {
  if (!ids.length) return [];
  const r = await sbRequest(
    `/rest/v1/visits?id=${inList(ids)}&or=(sheet_claimed_until.is.null,sheet_claimed_until.lt.${enc(nowIso())})`,
    {
      method: 'PATCH',
      body: { sheet_claimed_until: later(CLAIM_MS) },
      headers: { Prefer: 'return=representation' },
    },
  );
  if (!r.ok) throw new Error(`claim failed (${r.status})`);
  return Array.isArray(r.json) ? r.json : [];
}

async function markVisitsSynced(visits) {
  await Promise.all(visits.map(v =>
    sbRequest(`/rest/v1/visits?id=eq.${v.id}`, {
      method: 'PATCH',
      body: { sheet_synced_at: v.updated_at, sheet_claimed_until: null },
      headers: { Prefer: 'return=minimal' },
    })
  ));
}

/** One clinic's turn on the sheet. Only one worker at a time may hold it. */
async function acquireClinicLock(clinicId) {
  const r = await sbRequest(
    `/rest/v1/clinic_sheets?clinic_id=eq.${clinicId}&or=(next_try_at.is.null,next_try_at.lt.${enc(nowIso())})`,
    {
      method: 'PATCH',
      body: { next_try_at: later(LOCK_MS) },
      headers: { Prefer: 'return=representation' },
    },
  );
  return r.ok && Array.isArray(r.json) && r.json.length === 1;
}

async function releaseClinicLock(clinicId, patch) {
  await sbRequest(`/rest/v1/clinic_sheets?clinic_id=eq.${clinicId}`, {
    method: 'PATCH',
    body: { next_try_at: null, ...patch },
    headers: { Prefer: 'return=minimal' },
  });
}

async function failClinic(clinicId, err) {
  if (err instanceof GoogleAccessRemoved) {
    await sbRequest(`/rest/v1/clinic_sheets?clinic_id=eq.${clinicId}`, {
      method: 'PATCH',
      body: { needs_reconnect: true, last_error: err.message, next_try_at: null },
      headers: { Prefer: 'return=minimal' },
    });
    return;
  }
  const wait = isRateLimit(err) ? BACKOFF_RATE_LIMIT_MS : BACKOFF_OTHER_ERROR_MS;
  await sbRequest(`/rest/v1/clinic_sheets?clinic_id=eq.${clinicId}`, {
    method: 'PATCH',
    body: { last_error: String(err.message || err).slice(0, 300), next_try_at: later(wait) },
    headers: { Prefer: 'return=minimal' },
  });
}

/**
 * Furthest updated_at we have safely written. When a batch is full, moving the watermark back by
 * 1 ms means rows sharing the last timestamp are read again next time (a rewrite, never a skip).
 * When both batches are short, the run's start time is safe: a save made during the run is later.
 */
function nextWatermark(runStartedAt, patientBatch, certBatch) {
  if (!patientBatch.capped && !certBatch.capped) return runStartedAt;
  const maxes = [];
  for (const batch of [patientBatch, certBatch]) {
    if (!batch.rows.length) continue;
    const last = batch.rows[batch.rows.length - 1]?.updated_at;
    if (last) maxes.push(last);
  }
  if (!maxes.length) return runStartedAt;
  maxes.sort();
  const d = new Date(maxes[0]);
  return Number.isNaN(d.getTime()) ? runStartedAt : new Date(d.getTime() - 1).toISOString();
}

/** Patients or certificates changed since the watermark. `capped` means "there may be more". */
async function fetchChangedRows(table, clinicId, since, limit = MAX_CHANGED) {
  const filter = since ? `&updated_at=gt.${enc(since)}` : '';
  const r = await sbRequest(
    `/rest/v1/${table}?clinic_id=eq.${clinicId}${filter}&order=updated_at.asc,id.asc&limit=${limit + 1}&select=*`,
  );
  if (!r.ok) throw new Error(`${table} lookup failed (${r.status})`);
  const all = Array.isArray(r.json) ? r.json : [];
  return { rows: all.slice(0, limit), capped: all.length > limit };
}

/** Visits to copy right after a save. New visits plus recent edits, without relying on the watermark. */
async function fetchPendingVisits(clinicId, limit) {
  const base = `/rest/v1/visits?clinic_id=eq.${clinicId}&select=*&order=updated_at.asc&limit=${limit}`;
  const recent = new Date(Date.now() - RECENT_EDIT_MS).toISOString();
  const [newRes, editRes] = await Promise.all([
    sbRequest(`${base}&sheet_synced_at=is.null`),
    sbRequest(`${base}&updated_at=gt.${enc(recent)}`),
  ]);
  if (!newRes.ok || !editRes.ok) throw new Error('visit lookup failed');
  const map = new Map();
  for (const r of [newRes, editRes]) for (const v of r.json || []) map.set(v.id, v);
  return [...map.values()]
    .sort((a, b) => new Date(a.updated_at) - new Date(b.updated_at))
    .slice(0, limit);
}

async function fetchPatients(ids) {
  if (!ids.length) return [];
  const r = await sbRequest(`/rest/v1/patients?id=${inList(ids)}&select=id,prn,data,created_at`);
  if (!r.ok) throw new Error(`patient lookup failed (${r.status})`);
  return Array.isArray(r.json) ? r.json : [];
}

const actorNames = new Map();
async function actorName(id) {
  if (actorNames.has(id)) return actorNames.get(id);
  let name = '';
  try {
    const r = await sbRequest(`/auth/v1/admin/users/${encodeURIComponent(id)}`);
    if (r.ok) name = r.json?.user_metadata?.full_name || r.json?.user_metadata?.name || r.json?.email || '';
  } catch { /* the audit name is a nice extra, never a reason to fail a copy */ }
  actorNames.set(id, name);
  if (actorNames.size > 500) actorNames.delete(actorNames.keys().next().value);
  return name;
}

/** Who typed each visit into HomeoOS (from the insert audit row). Empty when unknown. */
async function fetchEnteredBy(visitIds) {
  if (!visitIds.length) return new Map();
  let r;
  try {
    r = await sbRequest(`/rest/v1/audit_logs?row_id=${inList(visitIds)}&table_name=eq.visits&action=eq.INSERT&select=row_id,actor`);
  } catch {
    return new Map();
  }
  if (!r.ok) return new Map();
  const out = new Map();
  for (const row of r.json || []) {
    if (!row.row_id || !row.actor || out.has(row.row_id)) continue;
    const name = await actorName(row.actor);
    if (name) out.set(row.row_id, name);
  }
  return out;
}

async function syncClinic({
  client, sheet, clinicCode, doctorName, visits, patientsById,
  changedPatients, changedCerts, enteredByByVisit,
}) {
  // A sheet never copied to yet (just connected) gets its tabs even when the clinic has no data yet.
  const firstPass = !sheet.last_sync_at;
  if (!visits.length && !changedPatients.length && !changedCerts.length && !firstPass) {
    return {
      updated: 0, appended: 0, patientsUpdated: 0, patientsAppended: 0,
      certificatesUpdated: 0, certificatesAppended: 0, skipped: 0,
    };
  }

  const id = sheet.spreadsheet_id;
  const visitSpec = visitLayout(sheet.tab_name);

  await ensureLayout(client, id, visitSpec);
  await ensureLayout(client, id, patientLayout);
  await ensureLayout(client, id, certificateLayout);
  if (firstPass) await ensureReadMe(client, id);

  const existingVisits = indexRows(
    await client.readRows(id, sheet.tab_name, { startRow: DATA_START_ROW, lastColumn: visitSpec.lastColumn }),
  );
  const visitUpdates = [];
  const visitAppends = [];
  const seen = new Set();
  let skipped = 0;
  for (const visit of visits) {
    const patient = patientsById.get(visit.patient_id);
    if (!patient) { skipped++; continue; }
    const key = rowKey(patient.prn, visit.visit_no);
    if (seen.has(key)) continue;
    seen.add(key);
    const found = existingVisits.get(key);
    const values = buildRow({
      patient, visit, clinicCode, doctorName,
      enteredBy: enteredByByVisit?.get(visit.id) || '',
      existing: found?.cells || null,
    });
    if (found) visitUpdates.push({ rowIndex: found.rowIndex, values });
    else visitAppends.push(values);
  }

  const existingPatients = indexPatientRows(
    await client.readRows(id, PATIENT_TAB, { startRow: DATA_START_ROW, lastColumn: patientLayout.lastColumn }),
  );
  const patientUpdates = [];
  const patientAppends = [];
  const seenPatients = new Set();
  for (const patient of changedPatients) {
    const prn = normalizePrn(patient.prn);
    if (!prn || seenPatients.has(prn)) continue;
    seenPatients.add(prn);
    const found = existingPatients.get(prn);
    const values = buildPatientRow({ patient, doctorName, existing: found?.cells || null });
    if (!values) { skipped++; continue; }
    if (found) patientUpdates.push({ rowIndex: found.rowIndex, values });
    else patientAppends.push(values);
  }

  const existingCerts = indexCertificateRows(
    await client.readRows(id, CERTIFICATE_TAB, { startRow: DATA_START_ROW, lastColumn: certificateLayout.lastColumn }),
  );
  const certUpdates = [];
  const certAppends = [];
  const seenCerts = new Set();
  for (const cert of changedCerts) {
    if (!cert?.id || seenCerts.has(cert.id)) continue;
    seenCerts.add(cert.id);
    const found = existingCerts.get(cert.id);
    const values = buildCertificateRow({ certificate: cert, doctorName, existing: found?.cells || null });
    if (found) certUpdates.push({ rowIndex: found.rowIndex, values });
    else certAppends.push(values);
  }

  await client.updateRows(id, sheet.tab_name, visitUpdates, visitSpec.lastColumn);
  await client.appendRows(id, sheet.tab_name, visitAppends, visitSpec.lastColumn);
  await client.updateRows(id, PATIENT_TAB, patientUpdates, patientLayout.lastColumn);
  await client.appendRows(id, PATIENT_TAB, patientAppends, patientLayout.lastColumn);
  await client.updateRows(id, CERTIFICATE_TAB, certUpdates, certificateLayout.lastColumn);
  await client.appendRows(id, CERTIFICATE_TAB, certAppends, certificateLayout.lastColumn);

  return {
    updated: visitUpdates.length,
    appended: visitAppends.length,
    patientsUpdated: patientUpdates.length,
    patientsAppended: patientAppends.length,
    certificatesUpdated: certUpdates.length,
    certificatesAppended: certAppends.length,
    skipped,
  };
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
 * One pass for one clinic, used by the post-save nudge. Claims its visits itself, so it cannot
 * append the same new visit twice alongside the once-a-minute worker.
 */
export async function syncClinicNow(clinicId, { client = null, limit = NUDGE_VISIT_LIMIT } = {}) {
  const sheetRes = await sbRequest(`/rest/v1/clinic_sheets?clinic_id=eq.${clinicId}&select=*`);
  if (!sheetRes.ok) return { success: false, connected: false, error: 'LOOKUP_FAILED' };
  const sheet = sheetRes.json?.[0];
  if (!sheet) return { success: true, connected: false, updated: 0, appended: 0 };
  if (sheet.needs_reconnect) return { success: true, connected: true, waiting: true, reason: 'reconnect' };
  if (sheet.next_try_at && new Date(sheet.next_try_at) > new Date()) {
    return { success: true, connected: true, waiting: true, retryAt: sheet.next_try_at };
  }
  if (!(await acquireClinicLock(clinicId))) {
    return { success: true, connected: true, waiting: true, reason: 'busy' };
  }

  const runStartedAt = nowIso();
  let claimed = [];
  try {
    const sheetClient = client || clientForSheet(sheet);
    const clinicRes = await sbRequest(`/rest/v1/clinics?id=eq.${clinicId}&select=code`);
    const clinicCode = clinicRes.ok ? clinicRes.json?.[0]?.code || '' : '';
    const doctorName = doctorNameFromTab(sheet.tab_name);

    const candidates = await fetchPendingVisits(clinicId, limit);
    claimed = await claimVisitsNow(candidates.map(v => v.id));
    const patientBatch = await fetchChangedRows('patients', clinicId, sheet.last_sync_at, NUDGE_CHANGED);
    const certBatch = await fetchChangedRows('certificates', clinicId, sheet.last_sync_at, NUDGE_CHANGED);
    const patientIds = [...new Set([...claimed.map(v => v.patient_id), ...patientBatch.rows.map(p => p.id)])];
    const patients = await fetchPatients(patientIds);
    const patientsById = new Map([...patientBatch.rows, ...patients].map(p => [p.id, p]));
    const enteredBy = await fetchEnteredBy(claimed.map(v => v.id));

    const counts = await syncClinic({
      client: sheetClient, sheet, clinicCode, doctorName,
      visits: claimed, patientsById,
      changedPatients: patientBatch.rows, changedCerts: certBatch.rows,
      enteredByByVisit: enteredBy,
    });
    const notes = (await fetchPendingDeletions([clinicId])).get(clinicId) || [];
    const { removed } = await applySheetDeletions({ client: sheetClient, sheet, notes });
    counts.removed = removed;
    if (claimed.length) await markVisitsSynced(claimed);
    const watermark = nextWatermark(runStartedAt, patientBatch, certBatch);
    await releaseClinicLock(clinicId, { last_sync_at: watermark, last_error: null });
    return {
      success: true, connected: true, ...counts,
      visits: claimed.length, watermark,
    };
  } catch (err) {
    if (claimed.length) await releaseClaims(claimed.map(v => v.id));
    await failClinic(clinicId, err);
    return {
      success: false, connected: true, error: 'SYNC_FAILED',
      message: String(err.message || err).slice(0, 300),
    };
  }
}

/**
 * One pass. Safe to call from a scheduler every minute. Returns counts only (no patient details).
 * `client` (one client for every clinic) or `clientFor` (sheet -> client) can be replaced in tests.
 */
// `onlyClinics` (tests): touch no other clinic. Their visits are handed straight back, their sheet rows never read.
export async function runSheetsSyncOnce({ limit = 100, client = null, clientFor = null, onlyClinics = null } = {}) {
  const robot = client || createSheetsClient();
  const pick = clientFor || (client ? () => client : sheet => clientForSheet(sheet, robot));
  if (running) return { skipped: true, reason: 'already running' };
  running = true;
  const result = {
    claimed: 0, updated: 0, appended: 0,
    patientsUpdated: 0, patientsAppended: 0,
    certificatesUpdated: 0, certificatesAppended: 0, removed: 0,
    clinics: 0, failedClinics: 0,
  };
  try {
    const claimedRes = await sbRequest('/rest/v1/rpc/claim_sheet_visits', { method: 'POST', body: { p_limit: limit } });
    if (!claimedRes.ok) throw new Error(`claim failed (${claimedRes.status})`);
    let visits = claimedRes.json || [];
    if (onlyClinics) {
      const others = visits.filter(v => !onlyClinics.includes(v.clinic_id));
      if (others.length) await releaseClaims(others.map(v => v.id));
      visits = visits.filter(v => onlyClinics.includes(v.clinic_id));
    }
    result.claimed = visits.length;

    const claimedIds = [...new Set(visits.map(v => v.clinic_id))];
    const only = onlyClinics ? `&clinic_id=${inList(onlyClinics)}` : '';
    const connectedRes = await sbRequest(
      `/rest/v1/clinic_sheets?select=*&needs_reconnect=eq.false${only}&order=last_sync_at.asc.nullsfirst&limit=50`,
    );
    if (!connectedRes.ok) {
      await releaseClaims(visits.map(v => v.id));
      throw new Error('sheet lookup failed');
    }
    const sheets = new Map((connectedRes.json || []).map(s => [s.clinic_id, s]));
    const missing = claimedIds.filter(id => !sheets.has(id));
    if (missing.length) {
      const extra = await sbRequest(`/rest/v1/clinic_sheets?clinic_id=${inList(missing)}&needs_reconnect=eq.false&select=*`);
      if (!extra.ok) {
        await releaseClaims(visits.map(v => v.id));
        throw new Error('sheet lookup failed');
      }
      for (const s of extra.json || []) sheets.set(s.clinic_id, s);
    }
    const unconnected = claimedIds.filter(id => !sheets.has(id));
    if (unconnected.length) {
      await releaseClaims(visits.filter(v => unconnected.includes(v.clinic_id)).map(v => v.id));
    }
    if (!sheets.size) return result;

    const pendingNotes = await fetchPendingDeletions([...sheets.keys()]);

    for (const [clinicId, sheet] of sheets) {
      const mine = visits.filter(v => v.clinic_id === clinicId);
      if (!mine.length && sheet.next_try_at && new Date(sheet.next_try_at) > new Date()) continue;
      if (!(await acquireClinicLock(clinicId))) {
        if (mine.length) await releaseClaims(mine.map(v => v.id));
        continue;
      }
      result.clinics++;
      const runStartedAt = nowIso();
      try {
        const clinicRes = await sbRequest(`/rest/v1/clinics?id=eq.${clinicId}&select=code`);
        const clinicCode = clinicRes.ok ? clinicRes.json?.[0]?.code || '' : '';
        const patientBatch = await fetchChangedRows('patients', clinicId, sheet.last_sync_at);
        const certBatch = await fetchChangedRows('certificates', clinicId, sheet.last_sync_at);
        const patientIds = [...new Set([...mine.map(v => v.patient_id), ...patientBatch.rows.map(p => p.id)])];
        const patients = await fetchPatients(patientIds);
        const patientsById = new Map([...patientBatch.rows, ...patients].map(p => [p.id, p]));
        const enteredBy = await fetchEnteredBy(mine.map(v => v.id));

        const sheetClient = pick(sheet);
        const counts = await syncClinic({
          client: sheetClient, sheet, clinicCode,
          doctorName: doctorNameFromTab(sheet.tab_name),
          visits: mine, patientsById,
          changedPatients: patientBatch.rows, changedCerts: certBatch.rows,
          enteredByByVisit: enteredBy,
        });
        const removedRes = await applySheetDeletions({ client: sheetClient, sheet, notes: pendingNotes.get(clinicId) || [] });
        result.removed += removedRes.removed;
        result.updated += counts.updated;
        result.appended += counts.appended;
        result.patientsUpdated += counts.patientsUpdated;
        result.patientsAppended += counts.patientsAppended;
        result.certificatesUpdated += counts.certificatesUpdated;
        result.certificatesAppended += counts.certificatesAppended;

        if (mine.length) await markVisitsSynced(mine);
        const watermark = nextWatermark(runStartedAt, patientBatch, certBatch);
        await releaseClinicLock(clinicId, { last_sync_at: watermark, last_error: null });
      } catch (err) {
        result.failedClinics++;
        if (mine.length) await releaseClaims(mine.map(v => v.id));
        await failClinic(clinicId, err);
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
      if (r.claimed || r.patientsAppended || r.certificatesAppended) {
        console.log(`[Sheets worker] visits +${r.appended}/~${r.updated}, patients +${r.patientsAppended}/~${r.patientsUpdated}, certificates +${r.certificatesAppended}/~${r.certificatesUpdated}, failed clinics ${r.failedClinics}`);
      }
    }).catch(err => console.warn('[Sheets worker] run failed:', err.message));
  }, intervalMs);
  t.unref?.();
  return t;
}
