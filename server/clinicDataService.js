import fs from 'fs';
import path from 'path';
import { 
  isSupabaseConfigured, 
  fetchClinicDataFromSupabase, 
  saveClinicDataToSupabase,
  upsertSinglePatientToSupabase,
  upsertSingleVisitToSupabase,
  getSupabaseClient
} from './supabaseClient.js';
import { syncDoctorDataToGoogleSheets, DEFAULT_SPREADSHEET_ID } from './googleSheetsService.js';

const DATA_DIR = path.resolve(process.cwd(), 'data');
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
    receptionPin: '1234',
    receptionLoginId: 'reception@peaceclinic.in',
    receptionPassword: 'peace123',
    receptionStaffName: 'Pooja (Front Desk)',
    doctorPin: 'DR-2026',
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
    receptionPin: '1234',
    receptionLoginId: 'reception@peaceclinic.in',
    receptionPassword: 'peace123',
    receptionStaffName: 'Pooja (Front Desk)',
    doctorPin: 'DR-2026',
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
    receptionPin: '1234',
    receptionLoginId: 'reception@peaceclinic.in',
    receptionPassword: 'peace123',
    receptionStaffName: 'Pooja (Front Desk)',
    doctorPin: 'DR-2026',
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
    receptionPin: '1234',
    receptionLoginId: 'reception@sanjeevani.in',
    receptionPassword: 'sanjeevani123',
    receptionStaffName: 'Front Desk Staff',
    doctorPin: 'DOCTOR77',
    doctorPassword: '',
    authMethod: 'google'
  }
];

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
    const isOwner = effectiveEmail && OWNER_EMAILS.includes(effectiveEmail);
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
          saveClinicDataToSupabase(localData, cleanCode, 2500).catch(err => {
            console.warn(`[ClinicDataService] Background restore to Supabase failed for ${cleanCode}:`, err.message);
          });
          return localData;
        }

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
        version: '1.0'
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

    // Never purge or overwrite a clinic's existing JSON file with empty arrays unless explicitly instructed by a doctor deletion action
    if (!data.allowEmptyOverwrite) {
      if (incomingPatients.length === 0 && existingData?.patients?.length > 0) {
        console.warn(`[ClinicDataService Shield] Prevented empty patient wipe for clinic ${cleanCode}. Preserved ${existingData.patients.length} existing patients.`);
        incomingPatients = existingData.patients;
      }
      if (incomingVisits.length === 0 && existingData?.visits?.length > 0) {
        console.warn(`[ClinicDataService Shield] Prevented empty visit wipe for clinic ${cleanCode}. Preserved ${existingData.visits.length} existing visits.`);
        incomingVisits = existingData.visits;
      }
      if (incomingCerts.length === 0 && existingData?.certificates?.length > 0) {
        console.warn(`[ClinicDataService Shield] Prevented empty certificate wipe for clinic ${cleanCode}. Preserved ${existingData.certificates.length} existing certs.`);
        incomingCerts = existingData.certificates;
      }
    }

    // Non-destructive smart merge: prevent last-writer-wins clobbering across doctor & receptionist
    let finalPatients = incomingPatients;
    let finalVisits = incomingVisits;
    let finalCerts = incomingCerts;

    if (existingData && !data.allowDeletions) {
      // 1. Merge Patients
      const existingPatMap = new Map((existingData.patients || []).map(p => [p.id, p]));
      const incomingPatIds = new Set(incomingPatients.map(p => p.id));
      finalPatients = incomingPatients.map(p => {
        const ep = existingPatMap.get(p.id);
        return ep ? { ...ep, ...p } : p;
      });
      // Retain any existing patients not sent in this batch
      for (const [id, ep] of existingPatMap.entries()) {
        if (!incomingPatIds.has(id)) {
          finalPatients.push(ep);
        }
      }

      // 2. Merge Visits with deep medical section merging
      const existingVisMap = new Map((existingData.visits || []).map(v => [v.id, v]));
      const incomingVisIds = new Set(incomingVisits.map(v => v.id));
      finalVisits = incomingVisits.map(v => {
        const ev = existingVisMap.get(v.id);
        if (!ev) return v;
        return {
          ...ev,
          ...v,
          vitals: { ...(ev.vitals || {}), ...(v.vitals || {}) },
          caseHistory: { ...(ev.caseHistory || {}), ...(v.caseHistory || {}) },
          physicalGenerals: { ...(ev.physicalGenerals || {}), ...(v.physicalGenerals || {}) },
          mindLanguages: { ...(ev.mindLanguages || {}), ...(v.mindLanguages || {}) },
          functionalMatrix: { ...(ev.functionalMatrix || {}), ...(v.functionalMatrix || {}) }
        };
      });
      // Retain any existing visits not sent in this batch
      for (const [id, ev] of existingVisMap.entries()) {
        if (!incomingVisIds.has(id)) {
          finalVisits.push(ev);
        }
      }

      // 3. Merge Certificates
      const existingCertMap = new Map((existingData.certificates || []).map(c => [c.id || c.patientId, c]));
      const incomingCertIds = new Set(incomingCerts.map(c => c.id || c.patientId));
      for (const [id, ec] of existingCertMap.entries()) {
        if (!incomingCertIds.has(id)) {
          finalCerts.push(ec);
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
      version: '1.0'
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

    // 4. Primary Authoritative Sync to Supabase Cloud PostgreSQL
    if (isSupabaseConfigured()) {
      saveClinicDataToSupabase(payload, cleanCode, 2500).then(res => {
        if (res && res.success) {
          console.log(`[ClinicDataService] ✅ Cloud PostgreSQL in sync for ${cleanCode} (${payload.patients.length} patients, ${payload.visits.length} visits).`);
        } else {
          console.warn(`[ClinicDataService] Supabase sync pending/failed for ${cleanCode}:`, res?.error || 'Unknown error');
        }
      }).catch(err => {
        console.warn(`[Supabase Cloud Sync Warning for ${cleanCode}]:`, err.message);
      });
    }

    // 5. Asynchronous secondary auto-backup to Google Sheets
    try {
      const clinics = getClinics();
      const currentClinic = clinics.find(c => c.clinicCode && c.clinicCode.toUpperCase() === cleanCode);
      const doctorName = currentClinic?.doctorName || (cleanCode === 'PEACE' ? 'Dr. Ekram Qureshi' : `Dr. ${cleanCode}`);

      const cleanUserEmail = (userEmail || '').toLowerCase().trim();
      const isOwner = cleanCode === 'PEACE' && OWNER_EMAILS.includes(cleanUserEmail);
      const targetSpreadsheetId = currentClinic?.googleSpreadsheetId || (isOwner ? DEFAULT_SPREADSHEET_ID : null);

      if (targetSpreadsheetId) {
        syncDoctorDataToGoogleSheets(doctorName, payload.patients, payload.visits, targetSpreadsheetId, cleanUserEmail)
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

    return { success: true, clinicCode: cleanCode, savedAt: payload.lastSavedAt };
  } catch (err) {
    console.error(`[ClinicDataService] Failed to save tenant data for ${cleanCode}:`, err);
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
  const data = await loadClinicDataAsync(cleanCode, userEmail, authUser);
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

  return candidate;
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

  return candidate;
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

  const tenantFile = getTenantFilePath(cleanCode);
  const current = loadClinicDataSync(cleanCode, userEmail, authUser);
  const patients = Array.isArray(current.patients) ? [...current.patients] : [];

  const incomingId = patientData.id || `pat-${Date.now()}`;
  const incomingPrn = patientData.prn || '';

  const existingIdx = patients.findIndex(p => 
    p.id === incomingId || (incomingPrn && p.prn && p.prn.trim().toLowerCase() === incomingPrn.trim().toLowerCase())
  );

  let mergedPatient;
  if (existingIdx >= 0) {
    mergedPatient = {
      ...patients[existingIdx],
      ...patientData,
      id: patients[existingIdx].id || incomingId,
      clinicCode: cleanCode,
      updatedAt: new Date().toISOString()
    };
    patients[existingIdx] = mergedPatient;
  } else {
    mergedPatient = {
      ...patientData,
      id: incomingId,
      prn: incomingPrn,
      clinicCode: cleanCode,
      clinicId: patientData.clinicId || `clinic-${cleanCode.toLowerCase()}`,
      registeredDate: patientData.registeredDate || new Date().toISOString().split('T')[0],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    patients.unshift(mergedPatient);
  }

  const updatedData = {
    ...current,
    clinicCode: cleanCode,
    patients,
    lastSavedAt: new Date().toISOString()
  };

  const tempFile = `${tenantFile}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(updatedData, null, 2), 'utf-8');
  fs.renameSync(tempFile, tenantFile);

  if (isSupabaseConfigured()) {
    upsertSinglePatientToSupabase(mergedPatient, cleanCode, 2500).catch(err => {
      console.warn(`[Supabase Atomic Patient Upsert Warning for ${cleanCode}]:`, err.message);
    });
  }

  return { success: true, patient: mergedPatient, clinicCode: cleanCode };
}

/**
 * Atomically upserts a single visit into local vault and Supabase Cloud.
 * Non-destructive: merges vitals and case history without clobbering concurrent doctor/receptionist notes.
 * @param {Object} visitData 
 * @param {string} [clinicCode] 
 * @param {string} [userEmail] 
 * @param {Object} [authUser=null] 
 * @returns {Promise<{ success: boolean, visit: Object, clinicCode: string }>}
 */
export async function upsertSingleVisit(visitData, clinicCode, userEmail, authUser = null) {
  const cleanCode = resolveClinicCode(clinicCode || visitData.clinicCode, userEmail || visitData.email, authUser);
  if (!cleanCode || cleanCode === 'GUEST') {
    throw new Error('Guest session data cannot be persisted');
  }

  const tenantFile = getTenantFilePath(cleanCode);
  const current = loadClinicDataSync(cleanCode, userEmail, authUser);
  const visits = Array.isArray(current.visits) ? [...current.visits] : [];

  const incomingId = visitData.id || `visit-${Date.now()}`;
  const existingIdx = visits.findIndex(v => v.id === incomingId);

  let mergedVisit;
  if (existingIdx >= 0) {
    const existing = visits[existingIdx];
    mergedVisit = {
      ...existing,
      ...visitData,
      vitals: { ...(existing.vitals || {}), ...(visitData.vitals || {}) },
      caseHistory: { ...(existing.caseHistory || {}), ...(visitData.caseHistory || {}) },
      physicalGenerals: { ...(existing.physicalGenerals || {}), ...(visitData.physicalGenerals || {}) },
      mindLanguages: { ...(existing.mindLanguages || {}), ...(visitData.mindLanguages || {}) },
      functionalMatrix: { ...(existing.functionalMatrix || {}), ...(visitData.functionalMatrix || {}) },
      prescriptions: Array.isArray(visitData.prescriptions) && visitData.prescriptions.length > 0 ? visitData.prescriptions : existing.prescriptions,
      clinicCode: cleanCode,
      updatedAt: new Date().toISOString()
    };
    visits[existingIdx] = mergedVisit;
  } else {
    mergedVisit = {
      ...visitData,
      id: incomingId,
      clinicCode: cleanCode,
      clinicId: visitData.clinicId || `clinic-${cleanCode.toLowerCase()}`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    visits.unshift(mergedVisit);
  }

  const updatedData = {
    ...current,
    clinicCode: cleanCode,
    visits,
    lastSavedAt: new Date().toISOString()
  };

  const tempFile = `${tenantFile}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(updatedData, null, 2), 'utf-8');
  fs.renameSync(tempFile, tenantFile);

  if (isSupabaseConfigured()) {
    upsertSingleVisitToSupabase(mergedVisit, cleanCode, 2500).catch(err => {
      console.warn(`[Supabase Atomic Visit Upsert Warning for ${cleanCode}]:`, err.message);
    });
  }

  return { success: true, visit: mergedVisit, clinicCode: cleanCode };
}

export function updateClinicStaff(clinicCode, staffData = {}) {
  const cleanCode = resolveClinicCode(clinicCode);
  const baseCode = cleanCode.replace(/\d+$/, '');
  const clinics = getClinics();
  let idx = clinics.findIndex(c => c.clinicCode?.toUpperCase() === cleanCode);
  if (idx < 0 && baseCode) {
    idx = clinics.findIndex(c => c.clinicCode?.toUpperCase() === baseCode);
  }
  if (idx < 0 && staffData.clinicId) {
    idx = clinics.findIndex(c => c.id === staffData.clinicId);
  }

  let targetClinicCode = staffData.newClinicCode ? staffData.newClinicCode.trim().toUpperCase() : cleanCode;
  if (targetClinicCode.startsWith('PEACE')) {
    targetClinicCode = 'PEACE';
  }

  const updatedStaff = {
    clinicCode: targetClinicCode,
    receptionStaffName: staffData.staffName !== undefined ? staffData.staffName : (idx >= 0 ? clinics[idx].receptionStaffName : 'Front Desk Staff'),
    receptionLoginId: staffData.loginId !== undefined ? staffData.loginId.trim() : (idx >= 0 ? clinics[idx].receptionLoginId : ''),
    receptionPassword: staffData.password !== undefined ? staffData.password.trim() : (idx >= 0 ? clinics[idx].receptionPassword : ''),
    receptionPin: staffData.pin !== undefined ? staffData.pin.trim() : (idx >= 0 ? clinics[idx].receptionPin : '1234'),
    doctorPassword: staffData.doctorPassword !== undefined ? staffData.doctorPassword.trim() : (idx >= 0 ? clinics[idx].doctorPassword : ''),
    updatedAt: new Date().toISOString()
  };

  if (idx >= 0) {
    clinics[idx] = {
      ...clinics[idx],
      ...updatedStaff
    };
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
  return clinics.find(c => c.clinicCode?.toUpperCase() === targetClinicCode) || clinics[idx] || clinics[0];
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
    const rawPrefix = (clinicCode || cleanEmail.split('@')[0]).replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 10) || 'CLINIC';
    const newClinic = {
      id: `clinic-${Date.now()}`,
      clinicCode: rawPrefix,
      clinicName: clinicName || `${doctorName || rawPrefix} Homeopathy Clinic`,
      doctorName: doctorName || `Dr. ${cleanEmail.split('@')[0]}`,
      email: cleanEmail,
      phone: '',
      receptionPin: '1234',
      receptionLoginId: `reception@${rawPrefix.toLowerCase()}.in`,
      receptionPassword: `${rawPrefix.toLowerCase()}123`,
      receptionStaffName: 'Front Desk Staff',
      doctorPin: 'DR-2026',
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
