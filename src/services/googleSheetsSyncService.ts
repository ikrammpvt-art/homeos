import { Patient, OpdVisit } from '../types';

export const SERVICE_ACCOUNT_EMAIL = 'homeoos-sheets-sync@yt-3-498422.iam.gserviceaccount.com';

const STORAGE_KEY = 'homoeo_google_sheet_id';

/**
 * Extracts clean Google Spreadsheet ID from either raw ID or full URL
 */
export function extractSpreadsheetId(input: string): string {
  if (!input) return '';
  const trimmed = input.trim();
  // Matches https://docs.google.com/spreadsheets/d/SPREADSHEET_ID/...
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match && match[1]) {
    return match[1];
  }
  return trimmed;
}

export const DEFAULT_SPREADSHEET_ID = '1XUp8f_kVSGiicFnIU3l5R4US4hPIbkfD2PvfM2828Pg';

export function getSavedSpreadsheetId(): string {
  return localStorage.getItem(STORAGE_KEY) || DEFAULT_SPREADSHEET_ID;
}

export function saveSpreadsheetId(id: string): void {
  const cleanId = extractSpreadsheetId(id);
  localStorage.setItem(STORAGE_KEY, cleanId);
}

/**
 * Verifies connection to Google Sheet by creating/checking required tabs
 */
export async function verifyGoogleSheet(sheetIdOrUrl: string): Promise<{ success: boolean; sheetTitle?: string; error?: string }> {
  const spreadsheetId = extractSpreadsheetId(sheetIdOrUrl);
  if (!spreadsheetId) {
    return { success: false, error: 'Please enter a valid Google Spreadsheet ID or URL.' };
  }

  try {
    const res = await fetch('/api/sheets/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ spreadsheetId })
    });
    const data = await res.json();
    if (data.success) {
      saveSpreadsheetId(spreadsheetId);
      return { success: true, sheetTitle: data.sheetTitle };
    }
    return { success: false, error: data.error || 'Failed to connect to Google Sheet.' };
  } catch (err: any) {
    return { success: false, error: err.message || 'Connection test failed.' };
  }
}

export function getActiveDoctorName(): string {
  try {
    const raw = localStorage.getItem('homoeo_auth_user');
    if (raw) {
      const u = JSON.parse(raw);
      if (u.name) return u.name;
    }
  } catch {}
  return 'Dr. Ekram Qureshi';
}

/**
 * Background Real-Time Event Dispatcher (Fire-and-forget, non-blocking)
 */
export function pushEventToGoogleSheet(
  eventType: 'login' | 'patient' | 'consultation' | 'transcript',
  payload: any
): void {
  const spreadsheetId = getSavedSpreadsheetId();
  if (!spreadsheetId) return; // Not configured yet, silently pass

  const enrichedPayload = {
    ...payload,
    doctorName: payload.doctorName || getActiveDoctorName()
  };

  // Execute in background
  fetch('/api/sheets/sync-event', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      spreadsheetId,
      eventType,
      payload: enrichedPayload
    })
  }).catch(err => {
    console.warn('Google Sheet background sync warning:', err);
  });
}

/**
 * Syncs all existing patients and consultations to the sheet and doctor tab
 */
export async function syncAllDataToGoogleSheet(
  patients: Patient[],
  visits: OpdVisit[],
  doctorName?: string
): Promise<{ success: boolean; count: number; error?: string }> {
  const spreadsheetId = getSavedSpreadsheetId();
  if (!spreadsheetId) {
    return { success: false, count: 0, error: 'Google Sheet ID not configured.' };
  }

  const activeDoc = doctorName || getActiveDoctorName();

  try {
    let synced = 0;

    // 1. Sync Patients
    for (const p of patients) {
      await fetch('/api/sheets/sync-event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          spreadsheetId,
          eventType: 'patient',
          payload: {
            doctorName: activeDoc,
            registeredDate: `${p.registeredDate} ${p.registeredTime}`,
            prn: p.prn,
            fullName: `${p.title || ''} ${p.firstName} ${p.middleName || ''} ${p.surname}`.trim(),
            age: p.age,
            gender: p.gender,
            phone: p.phone,
            city: p.city,
            address: p.address || p.houseNo || '',
            refBy: p.refByDoctor || 'SELF'
          }
        })
      });
      synced++;
    }

    // 2. Sync Consultations
    for (const v of visits) {
      const patient = patients.find(p => p.id === v.patientId);
      const rxSummary = (v.prescriptions || []).map(r => `${r.medicineName} ${r.potency} (${r.prescription})`).join(', ');
      const vitalsSummary = v.vitals ? `BP: ${v.vitals.bpSys || '--'}/${v.vitals.bpDia || '--'} | Wt: ${v.vitals.weightKg || '--'}kg | Pulse: ${v.vitals.pulseBpm || '--'}` : '';

      await fetch('/api/sheets/sync-event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          spreadsheetId,
          eventType: 'consultation',
          payload: {
            doctorName: activeDoc,
            dateTime: `${v.date} ${v.time}`,
            visitNo: v.visitNo || 1,
            opdNo: v.opdNo || '',
            prn: v.prn,
            patientName: patient ? `${patient.firstName} ${patient.surname}` : v.prn,
            chiefComplaints: v.caseHistory?.chiefComplaints || '',
            prescriptions: rxSummary,
            vitals: vitalsSummary,
            feesCharged: v.feesCharged || 600,
            doctorNotes: v.doctorNotes || v.caseHistory?.remediesAndReviewCase || ''
          }
        })
      });
      synced++;
    }

    return { success: true, count: synced };
  } catch (err: any) {
    return { success: false, count: 0, error: err.message };
  }
}
