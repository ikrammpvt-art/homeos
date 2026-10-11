import { CLINICAL_DATA_DIR } from './dataPaths.js';
import fs from 'fs';
import path from 'path';
import crypto from 'node:crypto';
import { normalizePrn } from './googleSheetsService.js';
import { mergeRecords, conflict } from './recordMerge.js';
import { normalizeConsent, allowExternalProcessing } from './privacyService.js';
import { 
  isSupabaseConfigured, 
  fetchClinicDataFromSupabase, 
  saveClinicDataToSupabase,
  upsertSinglePatientToSupabase,
  upsertSingleVisitToSupabase,
  getSupabaseClient,
  reserveSupabasePrn
} from './supabaseClient.js';
import { syncDoctorDataToGoogleSheets, DEFAULT_SPREADSHEET_ID } from './googleSheetsService.js';

const DATA_DIR = CLINICAL_DATA_DIR;
const TENANTS_DIR = path.join(DATA_DIR, 'tenants');
const CLINIC_DATA_FILE = path.join(DATA_DIR, 'clinic_data.json');
const CLINICS_FILE = path.join(DATA_DIR, 'clinics.json');
const BACKUPS_DIR = path.join(DATA_DIR, 'backups');

const DEFAULT_CLINICS = [
  {
    id: 'clinic-default-1',
    clinicCode: 'PEACE',
    clinicName: 'PEACE Clinical Homeopathy & Research Center',
    doctorName: 'Dr. Ekram Qureshi',
    email: 'ekramqureshi@gmail.com',
    phone: '+91 98765 43210',
    receptionPin: '',
    receptionLoginId: 'reception@peaceclinic.in',
    receptionPassword: '',
    receptionStaffName: 'Pooja (Front Desk)',
    doctorPin: '',
    doctorPassword: '',
    authMethod: 'google'
  },
  {
    id: 'clinic-default-1-ekram2001',
    clinicCode: 'PEACE',
    clinicName: 'PEACE Clinical Homeopathy & Research Center',
    doctorName: 'Dr. Ekram Qureshi',
    email: 'ekramqureshi2001@gmail.com',
    phone: '+91 98765 43210',
    receptionPin: '',
    receptionLoginId: 'reception@peaceclinic.in',
    receptionPassword: '',
    receptionStaffName: 'Pooja (Front Desk)',
    doctorPin: '',
    doctorPassword: '',
    authMethod: 'google'
  },
  {
    id: 'clinic-default-1-pvt',
    clinicCode: 'PEACE',
    clinicName: 'PEACE Clinical Homeopathy & Research Center',
    doctorName: 'Dr. ikramm pvt',
    email: 'ikrammpvt@gmail.com',
    phone: '+91 98765 43210',
    receptionPin: '',
    receptionLoginId: 'reception@peaceclinic.in',
    receptionPassword: '',
    receptionStaffName: 'Pooja (Front Desk)',
    doctorPin: '',
    doctorPassword: '',
    authMethod: 'google'
  },
  {
    id: 'clinic-default-2',
    clinicCode: 'SANJEEVANI',
    clinicName: 'Sanjeevani Classical Homeo Clinic',
    doctorName: 'Dr. A. K. Kulkarni',
    email: 'dr.kulkarni.homoeo@gmail.com',
    phone: '+91 98220 12345',
    receptionPin: '',
    receptionLoginId: 'reception@sanjeevani.in',
    receptionPassword: '',
    receptionStaffName: 'Front Desk Staff',
    doctorPin: '',
    doctorPassword: '',
    authMethod: 'google'
  }
];

const cloudQueues = new Map();
function queueCloudSync(payload, clinicCode) {
  const previous = cloudQueues.get(clinicCode) || Promise.resolve();
  const job = previous.catch(() => {}).then(async () => {
    const result = await saveClinicDataToSupabase(payload, clinicCode, 15000);
    if (!result?.success) return;
    const file = getTenantFilePath(clinicCode);
    const current = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (current.lastSavedAt === payload.lastSavedAt && current.saveId === payload.saveId) {
      current.cloudPending = false;
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(current, null, 2));
      fs.renameSync(`${file}.tmp`, file);
    }
  }).catch(err => console.warn('[Cloud sync pending]', err.message));
  cloudQueues.set(clinicCode, job);
  job.finally(() => { if (cloudQueues.get(clinicCode) === job) cloudQueues.delete(clinicCode); });
}

export function getClinics() {
  try {
    if (fs.existsSync(CLINICS_FILE)) {
      const raw = fs.readFileSync(CLINICS_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map(c => {
          if (c.clinicCode && c.clinicCode.toUpperCase().startsWith('PEACE')) {
            c.clinicCode = 'PEACE';
          }
          return c;
        });
      }
    }
  } catch (err) {
    console.warn('[ClinicDataService] Failed to read clinics.json, falling back:', err.message);
  }

  // Fallback to clinic_data.json
  try {
    if (fs.existsSync(CLINIC_DATA_FILE)) {
      const raw = fs.readFileSync(CLINIC_DATA_FILE, 'utf-8');
      const data = JSON.parse(raw);
      if (Array.isArray(data.clinics) && data.clinics.length > 0) {
        return data.clinics;
      }
    }
  } catch (err) {
    // Ignore
  }

  return DEFAULT_CLINICS;
}

export function saveClinicsList(clinics) {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(CLINICS_FILE, JSON.stringify(clinics, null, 2), 'utf-8');
  } catch (err) {
    console.error('[ClinicDataService] Failed to save clinics.json:', err);
  }
}

export const OWNER_EMAILS = [
  'ikrammpvt@gmail.com',
  'ekramqureshi@gmail.com',
  'ekramqureshi2001@gmail.com'
];

export function isClinicOwner(email) {
  const cleanEmail = (email || '').trim().toLowerCase();
  return Boolean(cleanEmail && OWNER_EMAILS.includes(cleanEmail));
}

/**
 * Resolves a normalized clinic code from clinicCode, doctor email, or authenticated session user.
 * Strictly guarantees multi-tenant isolation:
 * - If authUser is provided and NOT owner, they are strictly locked to authUser.clinicCode.
 * - Non-owners cannot access PEACE.
 * @param {string} [clinicCode]
 * @param {string} [userEmail]
 * @param {Object} [authUser]
 * @returns {string}
 */
export function resolveClinicCode(clinicCode, userEmail, authUser = null) {
  const effectiveEmail = ((authUser && authUser.email) || userEmail || '').trim().toLowerCase();
  const rawCode = (clinicCode || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');

  // 1. If authenticated user token claims are present
  if (authUser) {
    const isOwner = authUser.role === 'doctor' && effectiveEmail && OWNER_EMAILS.includes(effectiveEmail);
    const authCode = (authUser.clinicCode || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    
    if (isOwner) {
      // Owner can view requested clinic or default to PEACE
      if (rawCode && rawCode !== 'DEFAULT') return rawCode;
      return 'PEACE';
    }

    // STRICT NON-OWNER: Locked to token clinic code!
    if (authCode) {
      return authCode;
    }
  }

  // 2. Strict owner emails ALWAYS map directly to PEACE
  if (effectiveEmail && OWNER_EMAILS.includes(effectiveEmail)) {
    if (rawCode && rawCode !== 'DEFAULT' && rawCode !== 'PEACE') {
      return rawCode;
    }
    return 'PEACE';
  }

  // 3. Strict check: non-owners can NEVER access PEACE clinic data
  if (rawCode === 'PEACE') {
    if (effectiveEmail && !OWNER_EMAILS.includes(effectiveEmail)) {
      const clinics = getClinics();
      const matched = clinics.find(c => c.email && c.email.toLowerCase() === effectiveEmail);
      if (matched && matched.clinicCode && matched.clinicCode.toUpperCase() !== 'PEACE') {
        return matched.clinicCode.toUpperCase();
      }
      const prefix = effectiveEmail.split('@')[0].toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
      return prefix ? `DOC_${prefix}` : 'GUEST';
    }
    return 'PEACE';
  }

  // 4. If email is provided, check matching clinic in registry
  if (effectiveEmail) {
    const clinics = getClinics();
    const matched = clinics.find(c => c.email && c.email.toLowerCase() === effectiveEmail);
    if (matched && matched.clinicCode && matched.clinicCode.toUpperCase() !== 'PEACE') {
      return matched.clinicCode.toUpperCase();
    }
  }

  if (rawCode && rawCode !== 'DEFAULT') {
    return rawCode;
  }

  if (effectiveEmail) {
    // Generate isolated code from email prefix
    const prefix = effectiveEmail.split('@')[0].toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
    return prefix ? `DOC_${prefix}` : 'CLINIC';
  }

  return 'GUEST';
}

/**
 * Asserts multi-tenant access rights.
 * Throws a security violation error if a non-owner attempts to access PEACE or another clinic.
 */
export function assertTenantAccess(requestedClinicCode, userEmail, authUser = null) {
  const cleanCode = (requestedClinicCode || '').trim().toUpperCase();
  const effectiveEmail = ((authUser && authUser.email) || userEmail || '').trim().toLowerCase();

  if (cleanCode === 'PEACE' && effectiveEmail && !OWNER_EMAILS.includes(effectiveEmail)) {
    throw new Error(`Multi-Tenant Security Alert: Access to PEACE master clinic is strictly restricted to owner accounts. (Attempted by: ${effectiveEmail})`);
  }

  if (authUser && !isClinicOwner(effectiveEmail)) {
    const authCode = (authUser.clinicCode || '').trim().toUpperCase();
    if (authCode && cleanCode && cleanCode !== authCode) {
      throw new Error(`Multi-Tenant Security Alert: User assigned to clinic ${authCode} cannot access clinic ${cleanCode}`);
    }
  }

  return true;
}

function getTenantFilePath(clinicCode) {
  const code = (clinicCode || 'PEACE').toLowerCase();
  return path.join(TENANTS_DIR, `${code}.json`);
}

/**
 * Loads clinic patients and historical visits for a specific tenant/doctor.
 * Tries Supabase cloud database first (filtered by clinic_code); falls back gracefully to tenant json file.
 * @param {string} [clinicCode='PEACE']
 * @param {string} [userEmail='']
 * @param {Object} [authUser=null]
 * @returns {Promise<Object>}
 */
export async function loadClinicDataAsync(clinicCode = 'PEACE', userEmail = '', authUser = null) {
  const cleanCode = resolveClinicCode(clinicCode, userEmail, authUser);
  if (!cleanCode || cleanCode === 'GUEST') {
    return {
      clinicCode: 'GUEST',
      patients: [],
      visits: [],
      certificates: [],
      lastSavedAt: new Date().toISOString(),
      version: '1.0'
    };
  }

  const tenantFile = getTenantFilePath(cleanCode);

  const pendingLocal = loadClinicDataSync(cleanCode, userEmail, authUser);
  if (pendingLocal.cloudPending) {
    queueCloudSync(pendingLocal, cleanCode);
    return pendingLocal;
  }

  // 1. Authoritative Primary Source of Truth: Supabase Cloud PostgreSQL
  if (isSupabaseConfigured()) {
    try {
      const cloudData = await fetchClinicDataFromSupabase(cleanCode, 2500);
      if (cloudData && Array.isArray(cloudData.patients)) {
        // Multi-Tenant Shield: Check if local tenant has data while cloud returned 0
        const localData = loadClinicDataSync(cleanCode, userEmail, authUser);
        const localPatientCount = (localData.patients || []).length;
        const cloudPatientCount = cloudData.patients.length;

        if (cloudPatientCount === 0 && localPatientCount > 0) {
          console.log(`[ClinicDataService Shield] Supabase returned 0 patients for ${cleanCode}, but local tenant has ${localPatientCount}. Preserving local and syncing to Supabase.`);
          queueCloudSync(localData, cleanCode);
          return localData;
        }

        const latestLocal = loadClinicDataSync(cleanCode, userEmail, authUser);
        if (latestLocal.saveId !== pendingLocal.saveId || latestLocal.lastSavedAt !== pendingLocal.lastSavedAt || latestLocal.cloudPending) return latestLocal;

        // Cache to local tenant file for offline resilience
        try {
          if (!fs.existsSync(TENANTS_DIR)) {
            fs.mkdirSync(TENANTS_DIR, { recursive: true });
          }
          fs.writeFileSync(tenantFile, JSON.stringify(cloudData, null, 2), 'utf-8');
        } catch (cacheErr) {
          console.warn(`[ClinicDataService] Failed to cache tenant file for ${cleanCode}:`, cacheErr.message);
        }
        return cloudData;
      }
    } catch (err) {
      console.warn(`[ClinicDataService] Supabase cloud fetch for ${cleanCode} failed (${err.message}), immediately falling back to local tenant vault.`);
    }
  }

  // 2. Immediate local offline fallback
  return loadClinicDataSync(cleanCode, userEmail, authUser);
}

export function loadClinicData(clinicCode = 'PEACE', userEmail = '', authUser = null) {
  return loadClinicDataSync(clinicCode, userEmail, authUser);
}

export function loadClinicDataSync(clinicCode = 'PEACE', userEmail = '', authUser = null) {
  const cleanCode = resolveClinicCode(clinicCode, userEmail, authUser);
  if (!cleanCode || cleanCode === 'GUEST') {
    return {
      clinicCode: 'GUEST',
      patients: [],
      visits: [],
      certificates: [],
      lastSavedAt: new Date().toISOString(),
      version: '1.0'
    };
  }

  const tenantFile = getTenantFilePath(cleanCode);

  try {
    if (!fs.existsSync(TENANTS_DIR)) {
      fs.mkdirSync(TENANTS_DIR, { recursive: true });
    }

    if (fs.existsSync(tenantFile)) {
      const raw = fs.readFileSync(tenantFile, 'utf-8');
      const data = JSON.parse(raw);

      // Clean filter to ensure dummy patients never resurface
      const sanitizedPatients = (Array.isArray(data.patients) ? data.patients : []).filter(p => {
        if (!p) return false;
        const id = String(p.id || '').toLowerCase();
        const prn = String(p.prn || '').toLowerCase();
        return !['pat-001', 'pat-002', 'pat-003'].includes(id) && !prn.startsWith('peace2609/');
      });

      const sanitizedVisits = (Array.isArray(data.visits) ? data.visits : []).filter(v => {
        if (!v) return false;
        const pid = String(v.patientId || '').toLowerCase();
        const prn = String(v.prn || '').toLowerCase();
        return !['pat-001', 'pat-002', 'pat-003'].includes(pid) && !prn.startsWith('peace2609/');
      });

      const sanitizedCerts = (Array.isArray(data.certificates) ? data.certificates : []).filter(c => {
        if (!c) return false;
        const pid = String(c.patientId || '').toLowerCase();
        return !['pat-001', 'pat-002', 'pat-003'].includes(pid);
      });

      return {
        clinicCode: cleanCode,
        patients: sanitizedPatients,
        visits: sanitizedVisits,
        certificates: sanitizedCerts,
        lastSavedAt: data.lastSavedAt || new Date().toISOString(),
        version: '1.0',
        saveId: data.saveId,
        cloudPending: Boolean(data.cloudPending)
      };
    }

    // Brand new clinic / doctor account: Initialize clean empty tenant vault (0 patients)
    const freshTenant = {
      clinicCode: cleanCode,
      email: userEmail || '',
      patients: [],
      visits: [],
      certificates: [],
      createdAt: new Date().toISOString(),
      lastSavedAt: new Date().toISOString(),
      version: '1.0'
    };
    fs.writeFileSync(tenantFile, JSON.stringify(freshTenant, null, 2), 'utf-8');
    return freshTenant;

  } catch (err) {
    console.error(`[ClinicDataService] Error reading tenant file ${tenantFile}:`, err);
    return {
      clinicCode: cleanCode,
      patients: [],
      visits: [],
      certificates: [],
      lastSavedAt: new Date().toISOString(),
      version: '1.0'
    };
  }
}

/**
 * Persists clinic data into the isolated tenant partition with non-destructive merge.
 * @param {Object} data 
 * @param {string} [clinicCode]
 * @param {string} [userEmail]
 * @param {Object} [authUser=null]
 * @returns {Object}
 */
export function saveClinicData(data, clinicCode, userEmail, authUser = null) {
  const cleanCode = resolveClinicCode(clinicCode || data.clinicCode, userEmail || data.email, authUser);
  if (!cleanCode || cleanCode === 'GUEST') {
    return { success: false, skipped: true, clinicCode: 'GUEST', message: 'Guest session data cannot be persisted' };
  }

  const tenantFile = getTenantFilePath(cleanCode);

  try {
    if (!fs.existsSync(TENANTS_DIR)) {
      fs.mkdirSync(TENANTS_DIR, { recursive: true });
    }

    // Anti-wipe shield: Read existing local tenant file if present
    let existingData = null;
    if (fs.existsSync(tenantFile)) {
      try {
        existingData = JSON.parse(fs.readFileSync(tenantFile, 'utf-8'));
      } catch (e) {}
    }

    let incomingPatients = Array.isArray(data.patients) ? data.patients : [];
    let incomingVisits = Array.isArray(data.visits) ? data.visits : [];
    let incomingCerts = Array.isArray(data.certificates) ? data.certificates : [];

    const base = data.baseData || {};
    incomingPatients = incomingPatients.map(patient => {
      const previous = existingData?.patients?.find(p => p.id === patient.id);
      if (!previous && (!patient.consent?.items?.demographics || !patient.consent?.items?.clinical_records)) {
        throw new Error('Record the patient’s permission for electronic registration and clinical records first.');
      }
      if (!patient.consent || JSON.stringify(patient.consent) === JSON.stringify(previous?.consent)) return patient;
      return { ...patient, consent: normalizeConsent(patient.consent, { ...patient, clinicCode: cleanCode }, authUser) };
    });
    if (authUser?.role === 'receptionist') {
      const fields = ['caseHistory', 'physicalGenerals', 'mindLanguages', 'functionalMatrix', 'prescriptions', 'symptoms', 'doctorNotes', 'audioTranscript'];
      incomingVisits = incomingVisits.map(visit => {
        const intake = { ...visit };
        for (const field of fields) delete intake[field];
        return intake;
      });
    }

    const finalPatients = mergeRecords(existingData?.patients || [], incomingPatients, base.patients || [], 'patient');
    const finalVisits = mergeRecords(existingData?.visits || [], incomingVisits, base.visits || [], 'visit');
    const finalCerts = mergeRecords(existingData?.certificates || [], incomingCerts, base.certificates || [], 'certificate');
    const patientIds = new Set(finalPatients.map(p => p.id));
    const prns = new Set();
    for (const patient of finalPatients) {
      const prn = normalizePrn(patient.prn);
      if (!prn || prns.has(prn)) throw conflict('PRN is already assigned to another patient. Request a new PRN.');
      prns.add(prn);
      patient.clinicCode = cleanCode;
    }
    for (const visit of finalVisits) {
      if (!patientIds.has(visit.patientId)) throw new Error('Visit patient must belong to the same clinic.');
      visit.prn = finalPatients.find(p => p.id === visit.patientId).prn;
      visit.clinicCode = cleanCode;
    }
    for (const cert of finalCerts) {
      if (!patientIds.has(cert.patientId)) throw new Error('Certificate patient must belong to the same clinic.');
      cert.clinicCode = cleanCode;
    }
    if (authUser?.role === 'receptionist') {
      if (incomingCerts.length) throw new Error('Only doctors may issue certificates.');
      const clinicalFields = ['caseHistory', 'physicalGenerals', 'mindLanguages', 'functionalMatrix', 'prescriptions', 'symptoms', 'doctorNotes', 'audioTranscript'];
      for (const visit of finalVisits) {
        const existing = existingData?.visits?.find(v => v.id === visit.id);
        for (const field of clinicalFields) {
          visit[field] = existing?.[field] ?? (['prescriptions', 'symptoms'].includes(field) ? [] : ['doctorNotes', 'audioTranscript'].includes(field) ? '' : {});
        }
      }
    }

    const payload = {
      clinicCode: cleanCode,
      email: userEmail || data.email || '',
      patients: finalPatients,
      visits: finalVisits,
      certificates: finalCerts,
      lastSavedAt: new Date().toISOString(),
      saveId: crypto.randomUUID(),
      version: '1.0',
      cloudPending: isSupabaseConfigured()
    };

    // 1. Atomic local file save for this tenant
    const tempFile = `${tenantFile}.tmp`;
    fs.writeFileSync(tempFile, JSON.stringify(payload, null, 2), 'utf-8');
    fs.renameSync(tempFile, tenantFile);

    // 2. Rolling local backups per tenant (keep last 5 backups)
    try {
      const tenantBackupDir = path.join(BACKUPS_DIR, cleanCode.toLowerCase());
      if (!fs.existsSync(tenantBackupDir)) {
        fs.mkdirSync(tenantBackupDir, { recursive: true });
      }
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const backupFile = path.join(tenantBackupDir, `clinic_data_${timestamp}.json`);
      fs.copyFileSync(tenantFile, backupFile);

      const files = fs.readdirSync(tenantBackupDir)
        .filter(f => f.startsWith('clinic_data_') && f.endsWith('.json'))
        .sort();
      if (files.length > 5) {
        for (let i = 0; i < files.length - 5; i++) {
          fs.unlinkSync(path.join(tenantBackupDir, files[i]));
        }
      }
    } catch (bErr) {
      // Ignore backup error
    }

    // 3. Keep legacy clinic_data.json updated if PEACE clinic for fallback compatibility
    if (cleanCode === 'PEACE') {
      try {
        fs.writeFileSync(`${CLINIC_DATA_FILE}.tmp`, JSON.stringify(payload, null, 2), 'utf-8');
        fs.renameSync(`${CLINIC_DATA_FILE}.tmp`, CLINIC_DATA_FILE);
      } catch (lErr) {
        // Ignore legacy sync warning
      }
    }

    if (isSupabaseConfigured()) queueCloudSync(payload, cleanCode);

    // 5. Asynchronous secondary auto-backup to Google Sheets
    try {
      const clinics = getClinics();
      const currentClinic = clinics.find(c => c.clinicCode && c.clinicCode.toUpperCase() === cleanCode);
      const doctorName = currentClinic?.doctorName || (cleanCode === 'PEACE' ? 'Dr. Ekram Qureshi' : `Dr. ${cleanCode}`);

      const cleanUserEmail = (userEmail || '').toLowerCase().trim();
      const isOwner = cleanCode === 'PEACE' && OWNER_EMAILS.includes(cleanUserEmail);
      const targetSpreadsheetId = currentClinic?.googleSpreadsheetId || (isOwner ? DEFAULT_SPREADSHEET_ID : null);

      if (targetSpreadsheetId) {
        const exportPatients = payload.patients.filter(patient => allowExternalProcessing(patient, 'google_sheet_sync', 'google'));
        const exportIds = new Set(exportPatients.map(patient => patient.id));
        syncDoctorDataToGoogleSheets(doctorName, exportPatients, payload.visits.filter(visit => exportIds.has(visit.patientId)), targetSpreadsheetId, cleanUserEmail)
          .then(res => {
            if (res?.queued) {
              console.log(`[ClinicDataService] 📬 Enqueued background Google Sheets sync for ${doctorName} (Job: ${res.jobId}).`);
            }
          })
          .catch(err => {
            console.warn(`[Google Sheets Auto-Sync Warning for ${doctorName}]:`, err.message);
          });
      }
    } catch (gErr) {
      // Non-blocking background pass
    }

    const newPatients = finalPatients.filter(patient => patient.phone && !existingData?.patients?.some(p => p.id === patient.id));
    if (newPatients.length && process.env.WHATSAPP_ACCESS_TOKEN) {
      import('./whatsappCloudService.js').then(async service => {
        for (const patient of newPatients) await service.sendNewPatientWelcome({ patient, clinicCode: cleanCode });
      }).catch(err => console.warn('[Patient welcome pending]', err.message));
    }

    return { success: true, clinicCode: cleanCode, savedAt: payload.lastSavedAt, data: payload };
  } catch (err) {
    console.error(`[ClinicDataService] Save rejected for ${cleanCode}:`, err.message);
    throw err;
  }
}

/**
 * Server-authoritative atomic PRN Sequence Generator.
 * Prevents race condition collisions when multiple receptionists register concurrently.
 * @param {string} [clinicCode='PEACE']
 * @param {string} [userEmail='']
 * @param {Object} [authUser=null]
 * @returns {Promise<string>}
 */
export async function getNextAtomicPrn(clinicCode = 'PEACE', userEmail = '', authUser = null) {
  const cleanCode = resolveClinicCode(clinicCode, userEmail, authUser);
  if (isSupabaseConfigured()) return reserveSupabasePrn(cleanCode);
  return getNextAtomicPrnSync(cleanCode, userEmail, authUser);
}

export function getNextAtomicPrnSync(clinicCode = 'PEACE', userEmail = '', authUser = null) {
  const cleanCode = resolveClinicCode(clinicCode, userEmail, authUser);
  const data = loadClinicDataSync(cleanCode, userEmail, authUser);
  const patients = Array.isArray(data?.patients) ? data.patients : [];
  const visits = Array.isArray(data?.visits) ? data.visits : [];

  let max = 0;
  const allRecords = [...patients, ...visits];
  for (const r of allRecords) {
    if (!r || !r.prn) continue;
    const match = String(r.prn).match(/(\d+)(?!.*\d)/);
    if (match) {
      const num = parseInt(match[1], 10);
      if (!isNaN(num) && num > max) {
        max = num;
      }
    }
  }

  let nextNum = max + 1;
  let candidate = String(nextNum).padStart(4, '0');
  while (patients.some(p => p.prn && String(p.prn).trim().toLowerCase() === candidate.toLowerCase())) {
    nextNum++;
    candidate = String(nextNum).padStart(4, '0');
  }

  const sequencePath = path.join(TENANTS_DIR, `${cleanCode.toLowerCase()}.sequence.json`);
  let reserved = 0;
  try { reserved = JSON.parse(fs.readFileSync(sequencePath, 'utf8')).lastPrn || 0; } catch {}
  const next = Math.max(nextNum, reserved + 1);
  fs.mkdirSync(TENANTS_DIR, { recursive: true });
  fs.writeFileSync(`${sequencePath}.tmp`, JSON.stringify({ lastPrn: next }));
  fs.renameSync(`${sequencePath}.tmp`, sequencePath);
  return String(next).padStart(4, '0');
}

/**
 * Atomically upserts a single patient into local vault and Supabase Cloud.
 * Non-destructive: updates fields without clobbering other patients or concurrent edits.
 * @param {Object} patientData 
 * @param {string} [clinicCode] 
 * @param {string} [userEmail] 
 * @param {Object} [authUser=null] 
 * @returns {Promise<{ success: boolean, patient: Object, clinicCode: string }>}
 */
export async function upsertSinglePatient(patientData, clinicCode, userEmail, authUser = null) {
  const cleanCode = resolveClinicCode(clinicCode || patientData.clinicCode, userEmail || patientData.email, authUser);
  if (!cleanCode || cleanCode === 'GUEST') {
    throw new Error('Guest session data cannot be persisted');
  }

  const patient = { ...patientData, id: patientData.id || crypto.randomUUID(), clinicCode: cleanCode };
  const result = saveClinicData({ patients: [patient], baseData: patientData.baseData || {} }, cleanCode, userEmail, authUser);
  return { ...result, patient: result.data.patients.find(p => p.id === patient.id) };
}

export async function upsertSingleVisit(visitData, clinicCode, userEmail, authUser = null) {
  const cleanCode = resolveClinicCode(clinicCode || visitData.clinicCode, userEmail, authUser);
  if (!cleanCode || cleanCode === 'GUEST') throw new Error('Guest session data cannot be persisted');
  const visit = { ...visitData, id: visitData.id || crypto.randomUUID(), clinicCode: cleanCode };
  const result = saveClinicData({ visits: [visit], baseData: visitData.baseData || {} }, cleanCode, userEmail, authUser);
  return { ...result, visit: result.data.visits.find(v => v.id === visit.id) };
}

export function updateClinicStaff(clinicCode, staffData = {}) {
  const cleanCode = resolveClinicCode(clinicCode);
  const clinics = getClinics();
  const idx = clinics.findIndex(c => c.clinicCode?.toUpperCase() === cleanCode && (!staffData.clinicId || c.id === staffData.clinicId));
  if (idx < 0) throw new Error('Clinic not found.');
  if (staffData.clinicId && staffData.clinicId !== clinics[idx].id) throw new Error('Clinic ID does not match the requested clinic.');
  const targetClinicCode = cleanCode;

  const updatedStaff = {
    clinicCode: targetClinicCode,
    receptionStaffName: staffData.staffName !== undefined ? staffData.staffName : (idx >= 0 ? clinics[idx].receptionStaffName : 'Front Desk Staff'),
    receptionLoginId: staffData.loginId !== undefined ? staffData.loginId.trim() : (idx >= 0 ? clinics[idx].receptionLoginId : ''),
    receptionPassword: staffData.password !== undefined ? staffData.password.trim() : (idx >= 0 ? clinics[idx].receptionPassword : ''),
    receptionPin: staffData.pin !== undefined ? staffData.pin.trim() : (idx >= 0 ? clinics[idx].receptionPin : ''),
    doctorPassword: staffData.doctorPassword !== undefined ? staffData.doctorPassword.trim() : (idx >= 0 ? clinics[idx].doctorPassword : ''),
    updatedAt: new Date().toISOString()
  };

  if (idx >= 0) {
    clinics[idx] = {
      ...clinics[idx],
      ...updatedStaff
    };
    for (const clinic of clinics) {
      if (clinic.clinicCode?.toUpperCase() !== cleanCode) continue;
      if (staffData.staffName !== undefined) clinic.receptionStaffName = updatedStaff.receptionStaffName;
      if (staffData.loginId !== undefined) clinic.receptionLoginId = updatedStaff.receptionLoginId;
      if (staffData.password !== undefined) clinic.receptionPassword = updatedStaff.receptionPassword;
      if (staffData.pin !== undefined) clinic.receptionPin = updatedStaff.receptionPin;
    }
  } else {
    clinics.push({
      id: staffData.clinicId || `clinic-${Date.now()}`,
      clinicCode: targetClinicCode,
      clinicName: staffData.clinicName || `${targetClinicCode} Homeopathy Clinic`,
      doctorName: staffData.doctorName || 'Attending Doctor',
      email: staffData.email || '',
      phone: '',
      ...updatedStaff
    });
  }

  saveClinicsList(clinics);
  return clinics[idx];
}

export function registerOrUpdateDoctor(email, password = '', doctorName = '', clinicName = '', clinicCode = '') {
  const cleanEmail = (email || '').trim().toLowerCase();
  const clinics = getClinics();
  const idx = clinics.findIndex(c => c.email?.toLowerCase() === cleanEmail);

  if (idx >= 0) {
    if (password && password.trim()) {
      clinics[idx].doctorPassword = password.trim();
    }
    if (doctorName && doctorName.trim()) {
      clinics[idx].doctorName = doctorName.trim();
    }
    if (clinicName && clinicName.trim()) {
      clinics[idx].clinicName = clinicName.trim();
    }
    if (clinicCode && clinicCode.trim()) {
      clinics[idx].clinicCode = clinicCode.trim().toUpperCase();
    }
    clinics[idx].updatedAt = new Date().toISOString();
    saveClinicsList(clinics);
    return clinics[idx];
  } else {
    let rawPrefix = isClinicOwner(cleanEmail) ? 'PEACE' : (clinicCode || cleanEmail.split('@')[0]).replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 10) || 'CLINIC';
    if (!isClinicOwner(cleanEmail)) {
      if (rawPrefix.startsWith('PEACE')) rawPrefix = 'CLINIC';
      const base = rawPrefix;
      let suffix = 1;
      while (clinics.some(c => c.clinicCode === rawPrefix)) rawPrefix = `${base}${suffix++}`;
    }
    const newClinic = {
      id: `clinic-${crypto.randomUUID()}`,
      clinicCode: rawPrefix,
      clinicName: clinicName || `${doctorName || rawPrefix} Homeopathy Clinic`,
      doctorName: doctorName || `Dr. ${cleanEmail.split('@')[0]}`,
      email: cleanEmail,
      phone: '',
      receptionPin: '',
      receptionLoginId: `reception@${rawPrefix.toLowerCase()}.in`,
      receptionPassword: '',
      receptionStaffName: 'Front Desk Staff',
      doctorPin: '',
      doctorPassword: password ? password.trim() : '',
      authMethod: 'google',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    clinics.push(newClinic);
    saveClinicsList(clinics);

    // Sync to Supabase if available
    if (isSupabaseConfigured()) {
      const client = getSupabaseClient();
      if (client) {
        client.from('clinics').upsert([{
          id: newClinic.id,
          clinic_code: newClinic.clinicCode,
          clinic_name: newClinic.clinicName,
          doctor_name: newClinic.doctorName,
          email: newClinic.email,
          reception_pin: newClinic.receptionPin,
          reception_login_id: newClinic.receptionLoginId,
          reception_password: newClinic.receptionPassword,
          reception_staff_name: newClinic.receptionStaffName,
          doctor_pin: newClinic.doctorPin,
          doctor_password: newClinic.doctorPassword,
          auth_method: 'google',
          updated_at: new Date().toISOString()
        }], { onConflict: 'clinic_code' }).then(({ error }) => {
          if (error) console.warn('[Supabase Clinic Upsert Warning]:', error.message);
        }).catch(() => {});
      }
    }

    return newClinic;
  }
}
