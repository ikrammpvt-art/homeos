import { sbRequest, countRows } from './supabaseAdmin.js';
import { optionalEnv } from './env.js';
import { isPlatformAdmin, allowedOrigin } from './authGate.js';
import {
  createSheetsClient, parseSpreadsheetId, formatTabName, serviceAccountEmail,
  ensureLayout, ensureReadMe, visitLayout, patientLayout, certificateLayout,
  normalizePrn, parseVisitNo, rowKey, DATA_START_ROW, LAYOUT_VERSION,
  PATIENT_TAB, CERTIFICATE_TAB,
} from './sheetsMirror.js';
import { syncClinicNow, clientForSheet } from './sheetsWorker.js';
import {
  googleDriveConfig, newState, newPkce, buildAuthUrl, sha256hex, exchangeCode, encryptToken,
  revokeRefreshToken, forgetAccessToken, DRIVE_FILE_SCOPE, GoogleAccessRemoved,
} from './googleDrive.js';

const START_TTL_MS = 10 * 60 * 1000;

/** The address Google sends the owner back to. Must be listed exactly in the Google Cloud OAuth client. */
function redirectUriFor(req) {
  const fixed = optionalEnv('GOOGLE_OAUTH_REDIRECT_URI');
  if (fixed) return fixed;
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || (req.socket?.encrypted ? 'https' : 'http');
  return `${proto}://${req.headers.host}/api/sheets/google/callback`;
}

/** Cancels the old Google token of a clinic (if it had one) and forgets its cached access token. */
async function dropGoogleToken(row) {
  if (row?.mode === 'google' && row.refresh_token_enc) await revokeRefreshToken(row.refresh_token_enc);
  if (row?.clinic_id) forgetAccessToken(row.clinic_id);
}

/**
 * /api/sheets/*  Which Google Sheet this clinic's visits are copied to.
 * The clinic always comes from the signed-in user's membership (req.auth), never from the request.
 * The sheet link is stored in clinic_sheets, a table browsers cannot touch.
 */
export async function handleSheetsApi(req, res, pathname, sendJson, readJsonBody, client = null) {
  const clinicId = req.auth.clinicId;
  const sheetClientFor = row => client || clientForSheet(row);

  async function status() {
    const r = await sbRequest(`/rest/v1/clinic_sheets?clinic_id=eq.${clinicId}&select=*`);
    if (!r.ok) return { status: 502, body: { success: false, error: 'LOOKUP_FAILED' } };
    const row = r.json[0];
    const body = { success: true, connected: Boolean(row), serviceAccountEmail: serviceAccountEmail(), googleAvailable: Boolean(googleDriveConfig()) };
    if (row) {
      const since = row.last_sync_at;
      const changedFilter = since
        ? `clinic_id=eq.${clinicId}&updated_at=gt.${encodeURIComponent(since)}`
        : `clinic_id=eq.${clinicId}`;
      const [pendingVisits, pendingPatients, pendingCertificates] = await Promise.all([
        countRows('visits', `clinic_id=eq.${clinicId}&sheet_synced_at=is.null`),
        countRows('patients', changedFilter),
        countRows('certificates', changedFilter),
      ]);
      Object.assign(body, {
        mode: row.mode || 'robot',
        googleEmail: row.mode === 'google' ? row.google_email || '' : undefined,
        needsReconnect: Boolean(row.needs_reconnect),
        sheetUrl: `https://docs.google.com/spreadsheets/d/${row.spreadsheet_id}/edit`,
        tab: row.tab_name,
        tabs: { visits: row.tab_name, patients: PATIENT_TAB, certificates: CERTIFICATE_TAB },
        isMaster: row.is_master,
        layoutVersion: LAYOUT_VERSION,
        lastSyncAt: row.last_sync_at,
        lastError: row.last_error,
        waitingUntil: row.next_try_at,
        pendingVisits,
        pendingPatients,
        pendingCertificates,
      });
    }
    return { status: 200, body };
  }

  const markAllForResync = async () => {
    await sbRequest(`/rest/v1/visits?clinic_id=eq.${clinicId}`, {
      method: 'PATCH',
      body: { sheet_synced_at: null },
      headers: { Prefer: 'return=minimal' },
    });
    // Force the Patients and Certificates tabs to be compared in full on the next run.
    await sbRequest(`/rest/v1/clinic_sheets?clinic_id=eq.${clinicId}`, {
      method: 'PATCH',
      body: { last_sync_at: null },
      headers: { Prefer: 'return=minimal' },
    });
  };

  if (pathname === '/api/sheets/status' && req.method === 'GET') {
    const out = await status();
    sendJson(out.status, out.body);
    return true;
  }

  if (pathname === '/api/sheets/connect' && req.method === 'POST') {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(err.status || 400, { success: false, error: err.code || 'BAD_REQUEST', message: 'Send the spreadsheet link as JSON.' });
      return true;
    }
    const id = parseSpreadsheetId(body.spreadsheetId);
    if (!id) {
      sendJson(400, { success: false, error: 'BAD_SHEET_ID', message: 'That does not look like a Google Sheets link or id.' });
      return true;
    }
    const master = optionalEnv('MASTER_SPREADSHEET_ID');
    const isMaster = Boolean(master) && id === master;
    if (isMaster && !isPlatformAdmin(req.auth)) {
      sendJson(403, { success: false, error: 'FORBIDDEN_MASTER_SHEET', message: 'The master sheet is reserved for the platform owner.' });
      return true;
    }
    // Check the link BEFORE touching Google. A sheet already linked to another clinic must never be
    // opened or re-formatted by this clinic, even for a moment.
    const used = await sbRequest(`/rest/v1/clinic_sheets?spreadsheet_id=eq.${encodeURIComponent(id)}&select=clinic_id,is_master`);
    if (!used.ok) {
      sendJson(502, { success: false, error: 'LOOKUP_FAILED', message: 'Could not check the sheet link. Try again in a minute.' });
      return true;
    }
    const linked = used.json?.[0];
    if (linked && linked.clinic_id !== clinicId) {
      sendJson(409, { success: false, error: 'SHEET_IN_USE', message: 'This sheet is already connected to another clinic.' });
      return true;
    }
    if (linked?.is_master && !isPlatformAdmin(req.auth)) {
      sendJson(403, { success: false, error: 'FORBIDDEN_MASTER_SHEET', message: 'The master sheet is reserved for the platform owner.' });
      return true;
    }
    const tab = formatTabName(body.doctorName || req.auth.name || req.auth.clinicName);
    if (!tab) {
      sendJson(400, { success: false, error: 'BAD_TAB', message: 'A doctor name is needed for the tab.' });
      return true;
    }
    try {
      const sheets = client || createSheetsClient();
      await ensureLayout(sheets, id, visitLayout(tab));
      await ensureLayout(sheets, id, patientLayout);
      await ensureLayout(sheets, id, certificateLayout);
      await ensureReadMe(sheets, id);
    } catch (err) {
      if (/Missing required environment variable|GOOGLE_SERVICE_ACCOUNT_JSON/.test(err.message || '')) {
        sendJson(503, { success: false, error: 'SHEETS_NOT_CONFIGURED', message: 'Google Sheets is not set up on the server yet. Ask the platform owner.' });
        return true;
      }
      const denied = err.status === 403 || err.status === 404;
      sendJson(400, {
        success: false,
        error: denied ? 'SHEET_NOT_SHARED' : 'SHEET_ERROR',
        message: denied
          ? `Share the sheet with ${serviceAccountEmail() || 'the HomeoOS service account'} as Editor, then try again.`
          : 'Google Sheets did not accept the request. Try again in a minute.',
      });
      return true;
    }
    const prev = await sbRequest(`/rest/v1/clinic_sheets?clinic_id=eq.${clinicId}&select=clinic_id,mode,refresh_token_enc`);
    const saved = await sbRequest('/rest/v1/clinic_sheets?on_conflict=clinic_id', {
      method: 'POST',
      body: {
        clinic_id: clinicId, spreadsheet_id: id, tab_name: tab, is_master: isMaster, last_error: null, next_try_at: null,
        last_sync_at: null,
        mode: 'robot', google_email: null, refresh_token_enc: null, needs_reconnect: false,
      },
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    });
    if (!saved.ok) {
      const taken = saved.status === 409 || /duplicate|unique/i.test(JSON.stringify(saved.json || ''));
      sendJson(taken ? 409 : 502, {
        success: false,
        error: taken ? 'SHEET_IN_USE' : 'SAVE_FAILED',
        message: taken ? 'This sheet is already connected to another clinic.' : 'Could not save the connection.',
      });
      return true;
    }
    if (prev.ok) await dropGoogleToken(prev.json[0]);
    await markAllForResync(); // write the clinic's visits into the newly linked sheet
    const out = await status();
    sendJson(out.status, out.body);
    return true;
  }

  // "Create my sheet": step 1 of 2. Returns the Google address the browser must open. Owner only (authGate).
  if (pathname === '/api/sheets/google/start' && req.method === 'POST') {
    const cfg = googleDriveConfig();
    if (!cfg) {
      sendJson(503, { success: false, error: 'GOOGLE_NOT_CONFIGURED', message: 'Creating a sheet in Google Drive is not set up on the server yet. Ask the platform owner.' });
      return true;
    }
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(err.status || 400, { success: false, error: err.code || 'BAD_REQUEST' });
      return true;
    }
    const redirectUri = redirectUriFor(req);
    // Where to send the owner back: one of our own websites (or the same address as this server, in development).
    const origin = String(req.headers.origin || '');
    const sameOrigin = origin && origin === new URL(redirectUri).origin;
    const returnOrigin = allowedOrigin(origin) || (sameOrigin ? origin : '');
    if (!returnOrigin) {
      sendJson(400, { success: false, error: 'BAD_ORIGIN', message: 'Open HomeoOS from its usual address and try again.' });
      return true;
    }
    // The state also names the way back (one of our own sites), so a link opened a second time can still
    // send the owner home. The random part keeps it unguessable; only its hash is stored.
    const state = `${newState().state}.${Buffer.from(returnOrigin).toString('base64url')}`;
    const hash = sha256hex(state);
    const { verifier, challenge } = newPkce();
    await sbRequest(`/rest/v1/sheet_google_starts?expires_at=lt.${new Date().toISOString()}`, { method: 'DELETE' });
    const saved = await sbRequest('/rest/v1/sheet_google_starts', {
      method: 'POST',
      body: {
        state_hash: hash,
        user_id: req.auth.userId,
        clinic_id: clinicId,
        code_verifier: verifier,
        return_origin: returnOrigin,
        doctor_name: String(body?.doctorName || req.auth.name || '').slice(0, 80),
        expires_at: new Date(Date.now() + START_TTL_MS).toISOString(),
      },
      headers: { Prefer: 'return=minimal' },
    });
    if (!saved.ok) { sendJson(502, { success: false, error: 'SAVE_FAILED' }); return true; }
    sendJson(200, { success: true, url: buildAuthUrl({ clientId: cfg.clientId, redirectUri, state, challenge }) });
    return true;
  }

  if (pathname === '/api/sheets/resync' && req.method === 'POST') {
    await markAllForResync();
    sendJson(200, { success: true });
    return true;
  }

  // A small nudge sent by the browser a few seconds after a save. It copies only this clinic,
  // and the once-a-minute worker remains the safety net.
  if (pathname === '/api/sheets/sync-now' && req.method === 'POST') {
    try {
      const out = await syncClinicNow(clinicId, client ? { client } : {});
      sendJson(out.success ? 200 : 502, out);
    } catch {
      sendJson(502, { success: false, error: 'SYNC_FAILED', message: 'Could not copy to the sheet right now. It will try again shortly.' });
    }
    return true;
  }

  if (pathname === '/api/sheets/repair' && req.method === 'POST') {
    const r = await sbRequest(`/rest/v1/clinic_sheets?clinic_id=eq.${clinicId}&select=*`);
    if (!r.ok) { sendJson(502, { success: false, error: 'LOOKUP_FAILED' }); return true; }
    const row = r.json?.[0];
    if (!row) {
      sendJson(400, { success: false, error: 'NO_SHEET', message: 'No sheet is connected yet.' });
      return true;
    }
    if (row.needs_reconnect) {
      sendJson(409, { success: false, error: 'RECONNECT_REQUIRED', message: 'Reconnect the Google account first.' });
      return true;
    }
    try {
      const sheets = sheetClientFor(row);
      const visitSpec = visitLayout(row.tab_name);
      await ensureLayout(sheets, row.spreadsheet_id, visitSpec);
      await ensureLayout(sheets, row.spreadsheet_id, patientLayout);
      await ensureLayout(sheets, row.spreadsheet_id, certificateLayout);
      await ensureReadMe(sheets, row.spreadsheet_id);
      await sbRequest(`/rest/v1/clinic_sheets?clinic_id=eq.${clinicId}`, {
        method: 'PATCH',
        body: { next_try_at: null, last_error: null, last_sync_at: null },
        headers: { Prefer: 'return=minimal' },
      });
      await sbRequest(`/rest/v1/visits?clinic_id=eq.${clinicId}`, {
        method: 'PATCH',
        body: { sheet_synced_at: null },
        headers: { Prefer: 'return=minimal' },
      });
      const out = await syncClinicNow(clinicId, { client: sheets, limit: 100 });
      sendJson(out.success ? 200 : 502, { ...out, repaired: true });
    } catch (err) {
      if (err instanceof GoogleAccessRemoved) {
        await sbRequest(`/rest/v1/clinic_sheets?clinic_id=eq.${clinicId}`, {
          method: 'PATCH',
          body: { needs_reconnect: true, last_error: err.message },
          headers: { Prefer: 'return=minimal' },
        });
        sendJson(409, { success: false, error: 'RECONNECT_REQUIRED', message: 'Reconnect the Google account first.' });
        return true;
      }
      sendJson(502, { success: false, error: 'REPAIR_FAILED', message: 'Google did not accept the repair. Try again in a minute.' });
    }
    return true;
  }

  // A read-only health report. Counts only: no patient names or notes leave the sheet.
  // The sheet's file name in Google Drive (owner only). GET reads it from Google, POST renames the file.
  // Only the title changes: the tabs, rows and the link stay the same.
  if (pathname === '/api/sheets/name' && (req.method === 'GET' || req.method === 'POST')) {
    const r = await sbRequest(`/rest/v1/clinic_sheets?clinic_id=eq.${clinicId}&select=*`);
    if (!r.ok) { sendJson(502, { success: false, error: 'LOOKUP_FAILED' }); return true; }
    const row = r.json?.[0];
    if (!row) { sendJson(400, { success: false, error: 'NO_SHEET', message: 'No sheet is connected yet.' }); return true; }
    if (row.needs_reconnect) {
      sendJson(409, { success: false, error: 'RECONNECT_REQUIRED', message: 'Reconnect the Google account first.' });
      return true;
    }
    let title = '';
    if (req.method === 'POST') {
      const body = await readJsonBody(req).catch(() => ({}));
      title = String(body?.title || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
      if (!title || title.length > 100) {
        sendJson(400, { success: false, error: 'BAD_NAME', message: 'Use a name of 1 to 100 characters.' });
        return true;
      }
    }
    try {
      const sheets = sheetClientFor(row);
      if (title) {
        await sheets.batchUpdate(row.spreadsheet_id, [
          { updateSpreadsheetProperties: { properties: { title }, fields: 'title' } },
        ]);
      }
      const meta = await sheets.info(row.spreadsheet_id);
      sendJson(200, { success: true, title: meta.title || title });
    } catch {
      sendJson(502, {
        success: false,
        error: 'GOOGLE_FAILED',
        message: 'Google did not accept the sheet change. Try again or reconnect the sheet.',
      });
    }
    return true;
  }

  if (pathname === '/api/sheets/check' && req.method === 'POST') {
    const r = await sbRequest(`/rest/v1/clinic_sheets?clinic_id=eq.${clinicId}&select=*`);
    if (!r.ok) { sendJson(502, { success: false, error: 'LOOKUP_FAILED' }); return true; }
    const row = r.json?.[0];
    if (!row) {
      sendJson(400, { success: false, error: 'NO_SHEET', message: 'No sheet is connected yet.' });
      return true;
    }
    if (row.needs_reconnect) {
      sendJson(200, { success: true, check: { needsReconnect: true } });
      return true;
    }
    try {
      const sheets = sheetClientFor(row);
      const meta = await sheets.info(row.spreadsheet_id);
      const tabs = meta.tabs || [];
      const visitSpec = visitLayout(row.tab_name);
      const read = async (tab, spec) => tabs.includes(tab)
        ? sheets.readRows(row.spreadsheet_id, tab, { startRow: DATA_START_ROW, lastColumn: spec.lastColumn })
        : [];
      const [visitRows, patientRows, certRows] = await Promise.all([
        read(row.tab_name, visitSpec),
        read(PATIENT_TAB, patientLayout),
        read(CERTIFICATE_TAB, certificateLayout),
      ]);
      const nonEmpty = rows => rows.filter(cells => Array.isArray(cells) && cells.some(v => String(v).trim()));
      const duplicateCount = (rows, keyFn) => {
        const counts = new Map();
        for (const cells of rows) {
          const key = keyFn(cells);
          if (!key) continue;
          counts.set(key, (counts.get(key) || 0) + 1);
        }
        return [...counts.values()].filter(n => n > 1).length;
      };
      const missingPrn = (rows, col) => rows.filter(cells => String(cells?.[col] ?? '').trim() === '').length;
      const vRows = nonEmpty(visitRows);
      const pRows = nonEmpty(patientRows);
      const cRows = nonEmpty(certRows);
      const layoutOk = (tab, spec) => {
        const s = (meta.sheets || []).find(x => x.title === tab);
        return Boolean(s) && Number(s.frozenRowCount || 0) === spec.freezeRows && Number(s.frozenColumnCount || 0) === spec.freezeColumns;
      };
      const check = {
        layoutVersion: LAYOUT_VERSION,
        visits: {
          rows: vRows.length,
          duplicates: duplicateCount(vRows, c => (String(c?.[2] ?? '').trim() ? rowKey(c[2], parseVisitNo(c[13])) : '')),
          missingPrn: missingPrn(vRows, 2),
          layoutOk: layoutOk(row.tab_name, visitSpec),
        },
        patients: {
          rows: pRows.length,
          duplicates: duplicateCount(pRows, c => normalizePrn(c?.[0])),
          missingPrn: missingPrn(pRows, 0),
          layoutOk: layoutOk(PATIENT_TAB, patientLayout),
        },
        certificates: {
          rows: cRows.length,
          duplicates: duplicateCount(cRows, c => String(c?.[13] ?? '').trim()),
          layoutOk: layoutOk(CERTIFICATE_TAB, certificateLayout),
        },
        tabs,
      };
      check.ok = check.visits.layoutOk && check.patients.layoutOk && check.certificates.layoutOk
        && !check.visits.duplicates && !check.patients.duplicates && !check.certificates.duplicates
        && !check.visits.missingPrn && !check.patients.missingPrn;
      sendJson(200, { success: true, check });
    } catch (err) {
      if (err instanceof GoogleAccessRemoved) {
        await sbRequest(`/rest/v1/clinic_sheets?clinic_id=eq.${clinicId}`, {
          method: 'PATCH',
          body: { needs_reconnect: true, last_error: err.message },
          headers: { Prefer: 'return=minimal' },
        });
        sendJson(200, { success: true, check: { needsReconnect: true } });
        return true;
      }
      sendJson(502, { success: false, error: 'CHECK_FAILED', message: 'Google did not answer. Try again in a minute.' });
    }
    return true;
  }

  if (pathname === '/api/sheets/disconnect' && req.method === 'POST') {
    const prev = await sbRequest(`/rest/v1/clinic_sheets?clinic_id=eq.${clinicId}&select=clinic_id,mode,refresh_token_enc`);
    await sbRequest(`/rest/v1/clinic_sheets?clinic_id=eq.${clinicId}`, { method: 'DELETE' });
    // The sheet itself stays in the owner's Drive; HomeoOS just stops writing and gives back its access.
    if (prev.ok) await dropGoogleToken(prev.json[0]);
    sendJson(200, { success: true, connected: false });
    return true;
  }

  return false;
}

// ---------- "Create my sheet": step 2 of 2 ----------

const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Is this person still allowed to connect a sheet for this clinic (owner, let in, not suspended)? */
async function stillOwner(userId, clinicId) {
  const uid = encodeURIComponent(userId);
  const [mem, sus, act, adm] = await Promise.all([
    sbRequest(`/rest/v1/clinic_members?user_id=eq.${uid}&clinic_id=eq.${clinicId}&role=eq.owner&select=user_id`),
    sbRequest(`/rest/v1/suspended_users?user_id=eq.${uid}&select=user_id`),
    sbRequest(`/rest/v1/access_pins?activated_user_id=eq.${uid}&select=email`),
    sbRequest(`/rest/v1/platform_admins?user_id=eq.${uid}&select=user_id`),
  ]);
  if (![mem, sus, act, adm].every(r => r.ok)) return false;
  return mem.json.length > 0 && sus.json.length === 0 && (act.json.length > 0 || adm.json.length > 0);
}

/**
 * GET /api/sheets/google/callback  (public: Google sends the browser here, without our login header)
 * Who it is for comes ONLY from the saved start row that matches `state`. It works once, for 10 minutes.
 * Ends by sending the browser back to HomeoOS with ?sheets=connected (or a reason it did not work).
 */
export async function handleGoogleCallback(req, res, query, client = null) {
  const page = (status, text) => {
    res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    res.end(`<!doctype html><meta charset="utf-8"><title>HomeoOS</title><p style="font-family:sans-serif;max-width:32rem;margin:3rem auto">${esc(text)}</p>`);
  };
  const state = String(query.get('state') || '');
  if (!state || state.length > 400) return page(400, 'This link is not valid. Go back to HomeoOS and press "Create my sheet" again.');

  // `why` is a fixed code naming the step that failed (never Google's own text), so the owner can say what happened.
  const sendBack = (origin, reason, why = '') => {
    const extra = why ? `&why=${encodeURIComponent(why)}` : '';
    res.writeHead(302, { Location: `${origin}/?sheets=${encodeURIComponent(reason)}${extra}`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    res.end();
  };

  // Take the start row and delete it at once, so the same answer can never be used twice.
  const taken = await sbRequest(`/rest/v1/sheet_google_starts?state_hash=eq.${sha256hex(state)}`, {
    method: 'DELETE',
    headers: { Prefer: 'return=representation' },
  });
  const start = taken.ok ? taken.json?.[0] : null;
  if (!start) {
    // Opened a second time (reload, Back, double click) or a made-up link. Nothing is done with the code; the
    // owner is only sent home, and only to one of our own sites, where the Sheet window shows the real status.
    let origin = '';
    try { origin = Buffer.from(state.split('.')[1] || '', 'base64url').toString('utf8'); } catch { origin = ''; }
    const home = allowedOrigin(origin) || (origin && origin === new URL(redirectUriFor(req)).origin ? origin : '');
    if (home) return sendBack(home, 'check');
    return page(400, 'This link has expired or was already used. Go back to HomeoOS and press "Create my sheet" again.');
  }
  // return_origin was checked against our own website list when it was saved.
  const back = (reason, why = '') => sendBack(start.return_origin, reason, why);
  if (new Date(start.expires_at) < new Date()) return back('expired');

  if (query.get('error')) return back('cancelled'); // the owner pressed Cancel on Google's screen
  const code = String(query.get('code') || '');
  const cfg = googleDriveConfig();
  if (!code || !cfg) return back('failed');
  if (!(await stillOwner(start.user_id, start.clinic_id))) return back('not-owner');

  let tokens;
  try {
    tokens = await exchangeCode({ cfg, code, verifier: start.code_verifier, redirectUri: redirectUriFor(req) });
  } catch (err) {
    console.warn(`[Sheets] Google connect: code exchange failed: ${err.message}`);
    return back('failed', 'exchange');
  }
  const refreshEnc = tokens.refreshToken ? encryptToken(tokens.refreshToken, cfg.key) : '';
  // Google lets people untick the Drive box on its screen. Without it we cannot create the sheet.
  if (!tokens.scopes.includes(DRIVE_FILE_SCOPE) || !refreshEnc) {
    if (refreshEnc) await revokeRefreshToken(refreshEnc, cfg);
    return back('no-permission');
  }

  const clinicId = start.clinic_id;
  const [prevRes, clinicRes] = await Promise.all([
    sbRequest(`/rest/v1/clinic_sheets?clinic_id=eq.${clinicId}&select=*`),
    sbRequest(`/rest/v1/clinics?id=eq.${clinicId}&select=name,code`),
  ]);
  const prev = prevRes.ok ? prevRes.json[0] : null;
  const clinic = clinicRes.ok ? clinicRes.json[0] : null;
  const tab = formatTabName(start.doctor_name || clinic?.name || clinic?.code || 'Doctor') || 'Dr_Doctor';
  forgetAccessToken(clinicId);
  const sheets = client || createSheetsClient({ getToken: async () => tokens.accessToken });

  // 1. Which sheet? Reconnecting with the same Google account keeps the sheet HomeoOS made before, as long
  //    as it still exists. Only a sheet Google says is gone (404/403) is replaced; any other error stops here
  //    before anything is created, so a retry can never leave a second sheet behind.
  let spreadsheetId = '';
  if (prev?.mode === 'google' && prev.google_email && prev.google_email === tokens.email) {
    try {
      await sheets.info(prev.spreadsheet_id);
      spreadsheetId = prev.spreadsheet_id;
    } catch (err) {
      console.warn(`[Sheets] Google connect: earlier sheet not reachable (${err.status || '?'}): ${err.message}`);
      // Not revoked: for the same Google account that would also cancel the connection already stored.
      if (err.status !== 404 && err.status !== 403) return back('failed', 'create');
    }
  }
  const tabName = spreadsheetId ? prev.tab_name : tab;
  if (!spreadsheetId) {
    try {
      spreadsheetId = await sheets.createSpreadsheet(`HomeOS - ${clinic?.name || clinic?.code || 'clinic'}`, tabName);
    } catch (err) {
      console.warn(`[Sheets] Google connect: Google would not create the sheet: ${err.message}`);
      await revokeRefreshToken(refreshEnc, cfg);
      return back('failed', 'create');
    }
  }

  // 2. Save the connection NOW, so it is remembered after a refresh, a new tab or another computer. The tabs
  //    are built after this, not here: the app runs Repair as soon as the owner is back (with a spinner), and
  //    the worker builds them on its first pass for this sheet (last_sync_at null) even if there is no data.
  //    Doing it here meant 20+ Google calls while the owner stared at a blank page and was tempted to reload.
  const saved = await sbRequest('/rest/v1/clinic_sheets?on_conflict=clinic_id', {
    method: 'POST',
    body: {
      clinic_id: clinicId, spreadsheet_id: spreadsheetId, tab_name: tabName, is_master: false,
      mode: 'google', google_email: tokens.email || null, refresh_token_enc: refreshEnc, needs_reconnect: false,
      last_error: null, next_try_at: null, last_sync_at: null,
    },
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
  });
  if (!saved.ok) {
    console.warn(`[Sheets] Google connect: saving the connection failed (status ${saved.status})`);
    await revokeRefreshToken(refreshEnc, cfg);
    return back('failed', 'save');
  }
  // A previous connection to a DIFFERENT Google account gets its access given back. Not for the same account:
  // Google cancels the whole permission on revoke, which would also kill the token we just saved.
  if (prev?.mode === 'google' && prev.refresh_token_enc && prev.google_email !== tokens.email) await dropGoogleToken(prev);
  forgetAccessToken(clinicId);
  await sbRequest(`/rest/v1/visits?clinic_id=eq.${clinicId}`, { method: 'PATCH', body: { sheet_synced_at: null }, headers: { Prefer: 'return=minimal' } });
  return back('connected');
}
