import { sbRequest, countRows } from './supabaseAdmin.js';
import { optionalEnv } from './env.js';
import { isPlatformAdmin, allowedOrigin } from './authGate.js';
import { createSheetsClient, parseSpreadsheetId, formatTabName, serviceAccountEmail } from './sheetsMirror.js';
import {
  googleDriveConfig, newState, newPkce, buildAuthUrl, sha256hex, exchangeCode, encryptToken,
  revokeRefreshToken, forgetAccessToken, DRIVE_FILE_SCOPE,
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
export async function handleSheetsApi(req, res, pathname, sendJson, readJsonBody, client = createSheetsClient()) {
  const clinicId = req.auth.clinicId;

  async function status() {
    const r = await sbRequest(`/rest/v1/clinic_sheets?clinic_id=eq.${clinicId}&select=*`);
    if (!r.ok) return { status: 502, body: { success: false, error: 'LOOKUP_FAILED' } };
    const row = r.json[0];
    const body = { success: true, connected: Boolean(row), serviceAccountEmail: serviceAccountEmail(), googleAvailable: Boolean(googleDriveConfig()) };
    if (row) {
      const pending = await countRows('visits', `clinic_id=eq.${clinicId}&sheet_synced_at=is.null`);
      Object.assign(body, {
        mode: row.mode || 'robot',
        googleEmail: row.mode === 'google' ? row.google_email || '' : undefined,
        needsReconnect: Boolean(row.needs_reconnect),
        sheetUrl: `https://docs.google.com/spreadsheets/d/${row.spreadsheet_id}/edit`,
        tab: row.tab_name,
        isMaster: row.is_master,
        lastSyncAt: row.last_sync_at,
        lastError: row.last_error,
        waitingUntil: row.next_try_at,
        pendingVisits: pending,
      });
    }
    return { status: 200, body };
  }

  const markAllForResync = () =>
    sbRequest(`/rest/v1/visits?clinic_id=eq.${clinicId}`, {
      method: 'PATCH',
      body: { sheet_synced_at: null },
      headers: { Prefer: 'return=minimal' },
    });

  if (pathname === '/api/sheets/status' && req.method === 'GET') {
    const out = await status();
    sendJson(out.status, out.body);
    return true;
  }

  if (pathname === '/api/sheets/connect' && req.method === 'POST') {
    const body = await readJsonBody(req);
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
    const tab = formatTabName(body.doctorName || req.auth.name || req.auth.clinicName);
    if (!tab) {
      sendJson(400, { success: false, error: 'BAD_TAB', message: 'A doctor name is needed for the tab.' });
      return true;
    }
    try {
      await client.ensureTab(id, tab);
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
    const body = await readJsonBody(req).catch(() => ({}));
    const redirectUri = redirectUriFor(req);
    // Where to send the owner back: one of our own websites (or the same address as this server, in development).
    const origin = String(req.headers.origin || '');
    const sameOrigin = origin && origin === new URL(redirectUri).origin;
    const returnOrigin = allowedOrigin(origin) || (sameOrigin ? origin : '');
    if (!returnOrigin) {
      sendJson(400, { success: false, error: 'BAD_ORIGIN', message: 'Open HomeoOS from its usual address and try again.' });
      return true;
    }
    const { state, hash } = newState();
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
  if (!state || state.length > 200) return page(400, 'This link is not valid. Go back to HomeoOS and press "Create my sheet" again.');

  // Take the start row and delete it at once, so the same answer can never be used twice.
  const taken = await sbRequest(`/rest/v1/sheet_google_starts?state_hash=eq.${sha256hex(state)}`, {
    method: 'DELETE',
    headers: { Prefer: 'return=representation' },
  });
  const start = taken.ok ? taken.json?.[0] : null;
  if (!start || new Date(start.expires_at) < new Date()) {
    return page(400, 'This link has expired or was already used. Go back to HomeoOS and press "Create my sheet" again.');
  }
  // return_origin was checked against our own website list when it was saved.
  const back = reason => {
    res.writeHead(302, { Location: `${start.return_origin}/?sheets=${encodeURIComponent(reason)}`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    res.end();
  };

  if (query.get('error')) return back('cancelled'); // the owner pressed Cancel on Google's screen
  const code = String(query.get('code') || '');
  const cfg = googleDriveConfig();
  if (!code || !cfg) return back('failed');
  if (!(await stillOwner(start.user_id, start.clinic_id))) return back('not-owner');

  let tokens;
  try {
    tokens = await exchangeCode({ cfg, code, verifier: start.code_verifier, redirectUri: redirectUriFor(req) });
  } catch {
    return back('failed');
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

  let spreadsheetId = '';
  // Reconnecting with the same Google account: keep writing into the sheet HomeoOS made before.
  if (prev?.mode === 'google' && prev.google_email && prev.google_email === tokens.email) {
    try { await sheets.ensureTab(prev.spreadsheet_id, prev.tab_name); spreadsheetId = prev.spreadsheet_id; } catch { /* make a new one */ }
  }
  const tabName = spreadsheetId ? prev.tab_name : tab;
  if (!spreadsheetId) {
    try {
      spreadsheetId = await sheets.createSpreadsheet(`HomeoOS visits - ${clinic?.name || clinic?.code || 'clinic'}`, tabName);
      await sheets.ensureTab(spreadsheetId, tabName); // writes the 35 column headers
    } catch {
      await revokeRefreshToken(refreshEnc, cfg);
      return back('failed');
    }
  }

  const saved = await sbRequest('/rest/v1/clinic_sheets?on_conflict=clinic_id', {
    method: 'POST',
    body: {
      clinic_id: clinicId, spreadsheet_id: spreadsheetId, tab_name: tabName, is_master: false,
      mode: 'google', google_email: tokens.email || null, refresh_token_enc: refreshEnc, needs_reconnect: false,
      last_error: null, next_try_at: null,
    },
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
  });
  if (!saved.ok) { await revokeRefreshToken(refreshEnc, cfg); return back('failed'); }
  // A previous connection to a DIFFERENT Google account gets its access given back. Not for the same account:
  // Google cancels the whole permission on revoke, which would also kill the token we just saved.
  if (prev?.mode === 'google' && prev.refresh_token_enc && prev.google_email !== tokens.email) await dropGoogleToken(prev);
  forgetAccessToken(clinicId);
  await sbRequest(`/rest/v1/visits?clinic_id=eq.${clinicId}`, { method: 'PATCH', body: { sheet_synced_at: null }, headers: { Prefer: 'return=minimal' } });
  return back('connected');
}
