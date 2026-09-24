import fs from 'fs';
import path from 'path';
import { 
  isSupabaseConfigured, 
  fetchClinicDataFromSupabase, 
  saveClinicDataToSupabase 
} from './supabaseClient.js';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const CLINIC_DATA_FILE = path.join(DATA_DIR, 'clinic_data.json');
const BACKUPS_DIR = path.join(DATA_DIR, 'backups');

/**
 * Loads clinic patients and historical visits.
 * Tries Supabase cloud database first; falls back gracefully to local clinic_data.json.
 * @returns {Object|null}
 */
export async function loadClinicDataAsync() {
  if (isSupabaseConfigured()) {
    try {
      const cloudData = await fetchClinicDataFromSupabase();
      if (cloudData && cloudData.patients && cloudData.patients.length > 0) {
        return cloudData;
      }
    } catch (err) {
      console.warn('[ClinicDataService] Cloud fetch failed, falling back to local storage:', err.message);
    }
  }
  return loadClinicDataSync();
}

/**
 * Synchronous local reader for backwards-compatibility.
 */
export function loadClinicData() {
  return loadClinicDataSync();
}

function loadClinicDataSync() {
  try {
    if (!fs.existsSync(CLINIC_DATA_FILE)) {
      return null;
    }
    const raw = fs.readFileSync(CLINIC_DATA_FILE, 'utf-8');
    return JSON.parse(raw);
  } catch (err) {
    console.error('Error reading clinic_data.json:', err);
    return null;
  }
}

/**
 * Persists clinic data to both local disk (with rolling backups)
 * and Supabase cloud PostgreSQL (when configured).
 * @param {Object} data 
 * @returns {Object}
 */
export function saveClinicData(data) {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }

    const payload = {
      ...data,
      lastSavedAt: new Date().toISOString(),
      version: '1.0'
    };

    // 1. Atomic local file save
    const tempFile = `${CLINIC_DATA_FILE}.tmp`;
    fs.writeFileSync(tempFile, JSON.stringify(payload, null, 2), 'utf-8');
    fs.renameSync(tempFile, CLINIC_DATA_FILE);

    // 2. Rolling local backups (keep last 5 backups)
    try {
      if (!fs.existsSync(BACKUPS_DIR)) {
        fs.mkdirSync(BACKUPS_DIR, { recursive: true });
      }
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const backupFile = path.join(BACKUPS_DIR, `clinic_data_${timestamp}.json`);
      fs.copyFileSync(CLINIC_DATA_FILE, backupFile);

      const files = fs.readdirSync(BACKUPS_DIR)
        .filter(f => f.startsWith('clinic_data_') && f.endsWith('.json'))
        .sort();
      if (files.length > 5) {
        for (let i = 0; i < files.length - 5; i++) {
          fs.unlinkSync(path.join(BACKUPS_DIR, files[i]));
        }
      }
    } catch (bErr) {
      // Ignore backup error
    }

    // 3. Asynchronous sync to Supabase Cloud PostgreSQL
    if (isSupabaseConfigured()) {
      saveClinicDataToSupabase(payload).catch(err => {
        console.warn('[Supabase Cloud Sync Warning]:', err.message);
      });
    }

    return { success: true, savedAt: payload.lastSavedAt };
  } catch (err) {
    console.error('Failed to save clinic_data.json:', err);
    throw err;
  }
}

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
    doctorPassword: ''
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
    doctorPassword: ''
  }
];

export function getClinics() {
  const data = loadClinicDataSync() || {};
  if (Array.isArray(data.clinics) && data.clinics.length > 0) {
    return data.clinics;
  }
  return DEFAULT_CLINICS;
}

export function updateClinicStaff(clinicCode, staffData = {}) {
  const data = loadClinicDataSync() || { patients: [], visits: [], certificates: [] };
  const clinics = Array.isArray(data.clinics) && data.clinics.length > 0 ? [...data.clinics] : [...DEFAULT_CLINICS];

  const cleanCode = (clinicCode || '').trim().toUpperCase();
  const idx = clinics.findIndex(c => c.clinicCode?.toUpperCase() === cleanCode);

  const updatedStaff = {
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
      id: `clinic-${Date.now()}`,
      clinicCode: cleanCode,
      clinicName: `${cleanCode} Homeo Clinic`,
      doctorName: 'Attending Physician',
      email: '',
      phone: '',
      ...updatedStaff
    });
  }

  data.clinics = clinics;
  saveClinicData(data);
  return clinics.find(c => c.clinicCode?.toUpperCase() === cleanCode);
}

export function registerOrUpdateDoctor(email, password = '', doctorName = '', clinicName = '') {
  const data = loadClinicDataSync() || { patients: [], visits: [], certificates: [] };
  const clinics = Array.isArray(data.clinics) && data.clinics.length > 0 ? [...data.clinics] : [...DEFAULT_CLINICS];

  const cleanEmail = (email || '').trim().toLowerCase();
  const idx = clinics.findIndex(c => c.email?.toLowerCase() === cleanEmail);

  if (idx >= 0) {
    if (password && password.trim()) {
      clinics[idx].doctorPassword = password.trim();
    }
    if (doctorName && doctorName.trim()) {
      clinics[idx].doctorName = doctorName.trim();
    }
    clinics[idx].updatedAt = new Date().toISOString();
    data.clinics = clinics;
    saveClinicData(data);
    return clinics[idx];
  } else {
    const rawPrefix = cleanEmail.split('@')[0].replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 10) || 'CLINIC';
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
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    clinics.push(newClinic);
    data.clinics = clinics;
    saveClinicData(data);
    return newClinic;
  }
}
