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

export function getSavedSpreadsheetId(clinicCode?: string, email?: string): string | null {
  let code = (clinicCode || '').toUpperCase();
  let mail = (email || '').toLowerCase();

  if (!code && !mail) {
    try {
      const savedUser = localStorage.getItem('homoeo_auth_user');
      if (savedUser) {
        const u = JSON.parse(savedUser);
        code = (u.clinicCode || '').toUpperCase();
        mail = (u.email || '').toLowerCase();
      }
    } catch {}
  }

  const OWNER_EMAILS = [
    'ikrammpvt@gmail.com',
    'ekramqureshi@gmail.com',
    'ekramqureshi2001@gmail.com'
  ];
  const isOwner = code === 'PEACE' && OWNER_EMAILS.includes(mail.trim().toLowerCase());

  // Check clinic-specific saved ID first
  const clinicSpecific = code ? localStorage.getItem(`homoeo_sheet_id_${code}`) : null;
  if (clinicSpecific) return clinicSpecific;

  const legacy = localStorage.getItem(STORAGE_KEY);
  if (legacy) {
    if (legacy === DEFAULT_SPREADSHEET_ID && !isOwner) {
      // Never give owner's master sheet to an external clinic
      return null;
    }
    return legacy;
  }

  // Only the owner defaults to the master spreadsheet
  if (isOwner) {
    return DEFAULT_SPREADSHEET_ID;
  }

  return null;
}

export function saveSpreadsheetId(id: string, clinicCode?: string): void {
  const cleanId = extractSpreadsheetId(id);
  if (clinicCode) {
    localStorage.setItem(`homoeo_sheet_id_${clinicCode.toUpperCase()}`, cleanId);
  }
  localStorage.setItem(STORAGE_KEY, cleanId);
}

/**
 * Verifies connection to Google Sheet by creating/checking required tabs
 */
export async function verifyGoogleSheet(sheetIdOrUrl: string, clinicCode?: string, email?: string, doctorName?: string): Promise<{ success: boolean; sheetTitle?: string; error?: string; directUrl?: string }> {
  const spreadsheetId = extractSpreadsheetId(sheetIdOrUrl);
  if (!spreadsheetId) {
    return { success: false, error: 'Please enter a valid Google Spreadsheet ID or URL.' };
  }

  try {
    const res = await fetch('/api/sheets/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ spreadsheetId, clinicCode, email, doctorName })
    });
    const data = await res.json();
    if (data.success) {
      saveSpreadsheetId(spreadsheetId, clinicCode);
      const directUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
      return { success: true, sheetTitle: data.sheetTitle, directUrl };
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
  payload: any,
  clinicCode?: string,
  email?: string
): void {
  const spreadsheetId = getSavedSpreadsheetId(clinicCode, email);
  if (!spreadsheetId) return; // Non-owner without a private connected sheet: silently skip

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

    // Track which patients have associated visits
    const patientsWithVisits = new Set<string>();

    // 1. Sync Consultations with complete patient totality
    for (const v of visits) {
      let patient = patients.find(p => p.id === v.patientId);
      if (!patient && v.prn) {
        patient = patients.find(p => p.prn.trim().toLowerCase() === v.prn.trim().toLowerCase());
      }
      if (patient) {
        patientsWithVisits.add(patient.id);
      }

      const rxSummary = (v.prescriptions || []).map(r => `${r.medicineName} ${r.potency || ''}`.trim()).filter(Boolean).join(', ');
      const dosageSummary = (v.prescriptions || []).map(r => `${r.medicineName}: ${r.dosage || r.prescription || ''}`.trim()).filter(Boolean).join(' | ');
      const patientAddress = patient 
        ? [patient.houseNo, patient.streetBuilding, patient.villageArea, patient.city, patient.state].filter(Boolean).map(s => String(s).trim()).filter(Boolean).join(', ') || patient.address || '-' 
        : '-';

      const cleanFullName = patient 
        ? [patient.title, patient.firstName, patient.middleName, patient.surname].filter(Boolean).map(s => String(s).trim()).filter(Boolean).join(' ')
        : (v.prn || 'Patient');

      const visitNum = v.visitNo || 1;
      const isNew = visitNum <= 1 || v.isNewPatient === true;
      const visitTypeStr = isNew ? 'New Client' : `Follow-up (Visit #${visitNum})`;

      await fetch('/api/sheets/sync-event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          spreadsheetId,
          eventType: 'consultation',
          payload: {
            doctorName: activeDoc,
            dateTime: `${v.date} ${v.time}`,
            visitType: visitTypeStr,
            isNewClient: isNew,
            visitNo: visitNum,
            opdNo: v.opdNo || '',
            prn: v.prn || patient?.prn || '',
            fullName: cleanFullName,
            patientName: cleanFullName,
            age: patient?.age || '-',
            gender: patient?.gender || '-',
            phone: patient?.phone || '-',
            city: patient?.city || '-',
            address: patientAddress,
            bloodGroup: patient?.bloodGroup || '-',
            occupation: patient?.occupation || '-',
            maritalStatus: patient?.maritalStatus || '-',
            refBy: patient?.refByDoctor || 'SELF',
            chiefComplaints: v.caseHistory?.chiefComplaints || '-',
            associatedComplaints: v.caseHistory?.associatedComplaints || '-',
            familyHistory: v.caseHistory?.familyHistory || '-',
            diseaseHistoryAndPattern: v.caseHistory?.diseaseHistoryAndPattern || '-',
            ongoingMedicine: v.caseHistory?.ongoingMedicine || '-',
            sexualAndSurgicalHistory: v.caseHistory?.sexualAndSurgicalHistory || '-',
            turningAndTriggeringPoints: v.caseHistory?.turningAndTriggeringPoints || '-',
            physicalGenerals: v.physicalGenerals,
            mindLanguages: v.mindLanguages,
            prescriptions: rxSummary || '-',
            dosageInstructions: dosageSummary || v.caseHistory?.feesSpecialInstructionSos || '-',
            vitals: v.vitals,
            investigationDietAdvised: v.caseHistory?.investigationDietAdvised || '-',
            doctorNotes: v.doctorNotes || v.caseHistory?.remediesAndReviewCase || '-',
            summaryOfTheCase: v.caseHistory?.summaryOfTheCase || (v.symptoms || []).map(s => s.rubricName || s.symptom).join(', ') || '-',
            feesCharged: v.feesCharged !== undefined ? v.feesCharged : 600,
            audioTranscript: v.audioTranscript || (v as any).voiceTranscript || v.caseHistory?.audioTranscript || '-',
            caseBeforeTaking: (v.vitals as any)?.caseBeforeTaking || (v as any).caseBeforeTaking || (v.vitals as any)?.patientBehavior || '-',
            afterCaseTaking: v.caseHistory?.afterCaseTaking || (v as any).afterCaseTaking || '-',
            instructionsToFollow: v.caseHistory?.instructionsToFollow || (v as any).instructionsToFollow || '-'
          }
        })
      });
      synced++;
    }

    // 2. Sync any patients who have NO visits yet (e.g. front-desk registration only)
    for (const p of patients) {
      if (!patientsWithVisits.has(p.id)) {
        const address = [p.houseNo, p.streetBuilding, p.villageArea, p.city, p.state]
          .filter(Boolean).map(s => String(s).trim()).filter(Boolean).join(', ') || p.address || '-';
        const cleanFullName = [p.title, p.firstName, p.middleName, p.surname]
          .filter(Boolean).map(s => String(s).trim()).filter(Boolean).join(' ');

        await fetch('/api/sheets/sync-event', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            spreadsheetId,
            eventType: 'patient',
            payload: {
              doctorName: activeDoc,
              registeredDate: `${p.registeredDate} ${p.registeredTime || ''}`.trim(),
              visitType: 'New Client',
              isNewClient: true,
              visitNo: 1,
              prn: p.prn,
              fullName: cleanFullName,
              patientName: cleanFullName,
              age: p.age || '-',
              gender: p.gender || '-',
              phone: p.phone || '-',
              city: p.city || '-',
              address,
              bloodGroup: p.bloodGroup || '-',
              occupation: p.occupation || '-',
              maritalStatus: p.maritalStatus || '-',
              refBy: p.refByDoctor || 'Self Registration'
            }
          })
        });
        synced++;
      }
    }

    return { success: true, count: synced };
  } catch (err: any) {
    return { success: false, count: 0, error: err.message };
  }
}
