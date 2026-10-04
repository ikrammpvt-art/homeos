import fs from 'fs';
import path from 'path';
import { 
  isSupabaseConfigured, 
  fetchClinicDataFromSupabase, 
  saveClinicDataToSupabase,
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

/**
 * Resolves a normalized clinic code from clinicCode or doctor email.
 * @param {string} [clinicCode]
 * @param {string} [userEmail]
 * @returns {string}
 */
export function resolveClinicCode(clinicCode, userEmail) {
  const OWNER_EMAILS = [
    'ikrammpvt@gmail.com',
    'ekramqureshi@gmail.com',
    'ekramqureshi2001@gmail.com'
  ];
  const cleanEmail = (userEmail || '').trim().toLowerCase();
  const rawCode = (clinicCode || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');

  // Strict: owner emails ALWAYS map directly to PEACE
  if (cleanEmail && OWNER_EMAILS.includes(cleanEmail)) {
    return 'PEACE';
  }

  // Strict check: non-owners can NEVER access PEACE clinic data
  if (rawCode === 'PEACE') {
    if (cleanEmail && !OWNER_EMAILS.includes(cleanEmail)) {
      const prefix = cleanEmail.split('@')[0].toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
      return prefix ? `DOC_${prefix}` : 'GUEST';
    }
    return 'PEACE';
  }

  if (rawCode && rawCode !== 'DEFAULT') {
    return rawCode;
  }

  if (cleanEmail) {
    const clinics = getClinics();
    const matched = clinics.find(c => c.email && c.email.toLowerCase() === cleanEmail);
    if (matched && matched.clinicCode && matched.clinicCode.toUpperCase() !== 'PEACE') {
      return matched.clinicCode.toUpperCase();
    }
    // Generate isolated code from email prefix
    const prefix = cleanEmail.split('@')[0].toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
    return prefix ? `DOC_${prefix}` : 'CLINIC';
  }

  return 'GUEST';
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
 * @returns {Promise<Object>}
 */
export async function loadClinicDataAsync(clinicCode = 'PEACE', userEmail = '') {
  const cleanCode = resolveClinicCode(clinicCode, userEmail);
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
        const localData = loadClinicDataSync(cleanCode, userEmail);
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
  return loadClinicDataSync(cleanCode, userEmail);
}

export function loadClinicData(clinicCode = 'PEACE', userEmail = '') {
  return loadClinicDataSync(clinicCode, userEmail);
}

export function loadClinicDataSync(clinicCode = 'PEACE', userEmail = '') {
  const cleanCode = resolveClinicCode(clinicCode, userEmail);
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
 * Persists clinic data into the isolated tenant partition.
 * @param {Object} data 
 * @param {string} [clinicCode]
 * @param {string} [userEmail]
 * @returns {Object}
 */
export function saveClinicData(data, clinicCode, userEmail) {
  const cleanCode = resolveClinicCode(clinicCode || data.clinicCode, userEmail || data.email);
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

    const payload = {
      clinicCode: cleanCode,
      email: userEmail || data.email || '',
      patients: incomingPatients,
      visits: incomingVisits,
      certificates: incomingCerts,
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

      // STRICT PRIVACY: Master sheet is reserved exclusively for verified owner emails. Other clinics only sync to their OWN sheet.
      const OWNER_EMAILS = [
        'ikrammpvt@gmail.com',
        'ekramqureshi@gmail.com',
        'ekramqureshi2001@gmail.com'
      ];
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
