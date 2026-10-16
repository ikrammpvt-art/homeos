import { sbRequest, countRows } from './supabaseAdmin.js';
import { optionalEnv } from './env.js';
import { isPlatformAdmin } from './authGate.js';
import { createSheetsClient, parseSpreadsheetId, formatTabName, serviceAccountEmail } from './sheetsMirror.js';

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
    const body = { success: true, connected: Boolean(row), serviceAccountEmail: serviceAccountEmail() };
    if (row) {
      const pending = await countRows('visits', `clinic_id=eq.${clinicId}&sheet_synced_at=is.null`);
      Object.assign(body, {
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
    const saved = await sbRequest('/rest/v1/clinic_sheets?on_conflict=clinic_id', {
      method: 'POST',
      body: { clinic_id: clinicId, spreadsheet_id: id, tab_name: tab, is_master: isMaster, last_error: null, next_try_at: null },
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
    await markAllForResync(); // write the clinic's visits into the newly linked sheet
    const out = await status();
    sendJson(out.status, out.body);
    return true;
  }

  if (pathname === '/api/sheets/resync' && req.method === 'POST') {
    await markAllForResync();
    sendJson(200, { success: true });
    return true;
  }

  if (pathname === '/api/sheets/disconnect' && req.method === 'POST') {
    await sbRequest(`/rest/v1/clinic_sheets?clinic_id=eq.${clinicId}`, { method: 'DELETE' });
    sendJson(200, { success: true, connected: false });
    return true;
  }

  return false;
}
