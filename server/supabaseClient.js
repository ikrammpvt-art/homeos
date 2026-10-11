import { createClient } from '@supabase/supabase-js';

// Helper to dynamically read Supabase environment variables
function getSupabaseConfig() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';
  return { url, key };
}

let supabaseInstance = null;

// Lightweight in-memory health cache to prevent lagging the doctor's screen if Supabase is ever paused
let healthCache = {
  healthy: null,
  lastChecked: 0,
  error: null
};

/**
 * Checks whether Supabase environment variables are actively provisioned.
 * @returns {boolean}
 */
export function isSupabaseConfigured() {
  const { url, key } = getSupabaseConfig();
  return Boolean(url && key && url.startsWith('https://'));
}

/**
 * Returns an active Supabase client singleton instance.
 * @returns {import('@supabase/supabase-js').SupabaseClient | null}
 */
export function getSupabaseClient() {
  const { url, key } = getSupabaseConfig();
  if (!url || !key || !url.startsWith('https://')) {
    return null;
  }
  if (!supabaseInstance) {
    try {
      supabaseInstance = createClient(url, key, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      });
      console.log(`[Supabase] 🚀 Initialized Cloud PostgreSQL Client connected to: ${new URL(url).hostname}`);
    } catch (err) {
      console.error('[Supabase Init Error]:', err.message);
      return null;
    }
  }
  return supabaseInstance;
}

/**
 * Checks whether Supabase is reachable and responding within a fast timeout (2.5s maximum).
 * Caches failure state for 15s to guarantee 0ms UI lag when offline/paused.
 * @param {number} [timeoutMs=2500]
 * @returns {Promise<{ healthy: boolean, latencyMs?: number, error?: string, cached?: boolean }>}
 */
export async function checkSupabaseHealth(timeoutMs = 2500) {
  if (!isSupabaseConfigured()) {
    return { healthy: false, error: 'SUPABASE_NOT_CONFIGURED' };
  }

  const now = Date.now();
  // If failed recently (within 15s), return cached failure immediately to prevent doctor UI lag
  if (healthCache.healthy === false && (now - healthCache.lastChecked) < 15000) {
    return { healthy: false, error: healthCache.error || 'CACHED_UNREACHABLE', cached: true };
  }

  const client = getSupabaseClient();
  if (!client) {
    return { healthy: false, error: 'CLIENT_INITIALIZATION_FAILED' };
  }

  const startTime = Date.now();
  try {
    const pingPromise = client
      .from('patients')
      .select('id', { count: 'exact', head: true })
      .limit(1);

    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('SUPABASE_HEALTH_TIMEOUT')), timeoutMs)
    );

    const res = await Promise.race([pingPromise, timeoutPromise]);
    if (res.error) {
      throw res.error;
    }

    const latencyMs = Date.now() - startTime;
    healthCache = { healthy: true, lastChecked: Date.now(), error: null };
    return { healthy: true, latencyMs };
  } catch (err) {
    const errorMsg = err.message || 'Connection failed';
    healthCache = { healthy: false, lastChecked: Date.now(), error: errorMsg };
    return { healthy: false, error: errorMsg };
  }
}

/**
 * Enforces strict multi-tenant isolation assertions.
 * Throws immediately if clinicCode is missing, null, or 'GUEST'.
 * @param {string} clinicCode
 * @returns {string} cleanCode
 */
export function assertClinicCode(clinicCode) {
  const clean = (clinicCode || '').trim().toUpperCase();
  if (!clean || clean === 'GUEST') {
    throw new Error('Multi-Tenant Violation: Valid clinic_code is strictly required for all Supabase cloud database operations.');
  }
  return clean;
}

/**
 * Fetches clinic patients, historical visits, and certificates from Supabase for a specific clinic.
 * Enforces a strict 2.5s timeout. If Supabase is unreachable, returns null for immediate local fallback.
 * @param {string} clinicCode
 * @param {number} [timeoutMs=2500]
 * @returns {Promise<{ patients: any[], visits: any[], certificates: any[], clinicCode: string } | null>}
 */
export async function fetchClinicDataFromSupabase(clinicCode = 'PEACE', timeoutMs = 2500) {
  const cleanCode = assertClinicCode(clinicCode);

  // Fast pre-check
  const health = await checkSupabaseHealth(timeoutMs);
  if (!health.healthy) {
    console.warn(`[Supabase Sync] Skipping cloud fetch for ${cleanCode}: database unreachable (${health.error}).`);
    return null;
  }

  const client = getSupabaseClient();
  if (!client) return null;

  try {
    const fetchPromise = (async () => {
      const patientsRes = await client
        .from('patients')
        .select('*')
        .eq('clinic_code', cleanCode)
        .not('id', 'in', '("pat-001","pat-002","pat-003")')
        .not('prn', 'like', 'PEACE2609/%')
        .order('created_at', { ascending: true });

      if (patientsRes.error) throw patientsRes.error;

      const patientRows = (patientsRes.data || []).filter(p => {
        if (!p) return false;
        const id = String(p.id || '').toLowerCase();
        const prn = String(p.prn || '').toLowerCase();
        return !['pat-001', 'pat-002', 'pat-003'].includes(id) && !prn.startsWith('peace2609/');
      });
      const patientIds = patientRows.map(p => p.id);

      let visitRows = [];
      let certRows = [];

      if (patientIds.length > 0) {
        const [visitsRes, certsRes] = await Promise.all([
          client.from('visits').select('*').in('patient_id', patientIds).not('patient_id', 'in', '("pat-001","pat-002","pat-003")').order('visit_no', { ascending: true }),
          client.from('certificates').select('*').in('patient_id', patientIds)
        ]);
        if (!visitsRes.error) visitRows = visitsRes.data || [];
        if (!certsRes.error) certRows = certsRes.data || [];
      }

      // Map database rows back to the frontend EMR object schema
      const patients = patientRows.map(row => {
        const raw = row.raw_data || {};
        return {
          id: row.id,
          prn: row.prn,
          title: row.title,
          firstName: row.first_name,
          middleName: row.middle_name,
          surname: row.surname,
          guardianPrefix: row.guardian_prefix,
          guardianName: row.guardian_name,
          mothersName: row.mothers_name,
          gender: row.gender,
          age: row.age,
          ageUnit: row.age_unit,
          dob: row.dob,
          email: row.email,
          phone: row.phone,
          houseNo: row.house_no,
          streetBuilding: row.street_building,
          villageArea: row.village_area,
          city: row.city,
          state: row.state,
          country: row.country,
          refByDoctor: row.ref_by_doctor,
          refToDoctor: row.ref_to_doctor,
          photoUrl: row.photo_url,
          registeredDate: row.registered_date,
          registeredTime: row.registered_time,
          clinicCode: row.clinic_code,
          clinicId: row.clinic_id,
          ...raw
        };
      });

      const visits = visitRows.map(row => {
        const caseHistory = row.case_history || {};
        return {
          id: row.id,
          patientId: row.patient_id,
          prn: row.prn,
          opdNo: row.opd_no,
          visit_no: row.visit_no,
          date: row.date,
          time: row.time,
          status: row.status,
          isNewPatient: row.is_new_patient,
          vitals: row.vitals || {},
          symptoms: row.symptoms || [],
          caseHistory,
          physicalGenerals: row.physical_generals || {},
          mindLanguages: row.mind_languages || {},
          functionalMatrix: row.functional_matrix || {},
          prescriptions: row.prescriptions || [],
          prescriptionLanguage: row.prescription_language || 'English',
          followUpDate: row.follow_up_date,
          doctorNotes: row.doctor_notes,
          feesCharged: row.fees_charged || 0,
          beforeCaseTaking: row.before_case_taking || caseHistory.beforeCaseTaking || '',
          afterCaseTaking: row.after_case_taking || caseHistory.afterCaseTaking || '',
          instructionsToFollow: row.instructions_to_follow || caseHistory.instructionsToFollow || '',
          audioTranscript: row.audio_transcript || caseHistory.audioTranscript || ''
        };
      });

      console.log(`[Supabase Sync] ✅ Authoritative Cloud Fetch: ${patients.length} patients and ${visits.length} consultations loaded for clinic: ${cleanCode}.`);
      return {
        clinicCode: cleanCode,
        patients,
        visits,
        certificates: certRows,
        version: '1.0',
        lastSavedAt: new Date().toISOString()
      };
    })();

    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('SUPABASE_FETCH_TIMEOUT')), timeoutMs)
    );

    return await Promise.race([fetchPromise, timeoutPromise]);
  } catch (err) {
    console.warn(`[Supabase Fetch Warning for ${cleanCode}]:`, err.message);
    return null;
  }
}

/**
 * Persists clinic patients and visits to Supabase PostgreSQL using upsert with clinic_code.
 * Enforces a strict 2.5s timeout.
 * @param {Object} data 
 * @param {string} [clinicCode='PEACE']
 * @param {number} [timeoutMs=2500]
 * @returns {Promise<{ success: boolean, count?: number, error?: string }>}
 */
export async function saveClinicDataToSupabase(data, clinicCode = 'PEACE', timeoutMs = 2500) {
  const cleanCode = assertClinicCode(clinicCode || data.clinicCode);

  const health = await checkSupabaseHealth(timeoutMs);
  if (!health.healthy) {
    return { success: false, error: `Database unreachable (${health.error})` };
  }

  const client = getSupabaseClient();
  if (!client) {
    return { success: false, error: 'Supabase client not configured' };
  }

  try {
    const savePromise = (async () => {
      const { patients = [], visits = [], certificates = [] } = data;

      // 1. Upsert patients with full raw_data totality
      if (patients.length > 0) {
        const patientRows = patients.map(p => ({
          id: p.id,
          prn: p.prn,
          clinic_code: cleanCode,
          clinic_id: p.clinicId || `clinic-${cleanCode.toLowerCase()}`,
          title: p.title || '',
          first_name: p.firstName || '',
          middle_name: p.middleName || '',
          surname: p.surname || '',
          guardian_prefix: p.guardianPrefix || '',
          guardian_name: p.guardianName || '',
          mothers_name: p.mothersName || '',
          gender: p.gender || 'Male',
          age: p.age || null,
          age_unit: p.ageUnit || 'Years',
          dob: p.dob || null,
          email: p.email || '',
          phone: p.phone || '',
          house_no: p.houseNo || '',
          street_building: p.streetBuilding || '',
          village_area: p.villageArea || '',
          city: p.city || '',
          state: p.state || '',
          country: p.country || 'India',
          ref_by_doctor: p.refByDoctor || '',
          ref_to_doctor: p.refToDoctor || '',
          photo_url: p.photoUrl || '',
          registered_date: p.registeredDate || '',
          registered_time: p.registeredTime || '',
          raw_data: p,
          updated_at: new Date().toISOString()
        }));

        const { error: pErr } = await client
          .from('patients')
          .upsert(patientRows, { onConflict: 'id' });
        if (pErr) throw pErr;
      }

      // 2. Upsert visits with full totality
      if (visits.length > 0) {
        const visitRows = visits.map(v => {
          const caseHistory = v.caseHistory || {};
          if (v.beforeCaseTaking && !caseHistory.beforeCaseTaking) caseHistory.beforeCaseTaking = v.beforeCaseTaking;
          if (v.afterCaseTaking && !caseHistory.afterCaseTaking) caseHistory.afterCaseTaking = v.afterCaseTaking;
          if (v.instructionsToFollow && !caseHistory.instructionsToFollow) caseHistory.instructionsToFollow = v.instructionsToFollow;
          if (v.audioTranscript && !caseHistory.audioTranscript) caseHistory.audioTranscript = v.audioTranscript;

          return {
            id: v.id,
            clinic_code: cleanCode,
            patient_id: v.patientId,
            prn: v.prn,
            opd_no: v.opdNo,
            visit_no: v.visitNo || 1,
            date: v.date || new Date().toISOString().split('T')[0],
            time: v.time || '',
            status: v.status || 'Completed',
            is_new_patient: Boolean(v.isNewPatient),
            vitals: v.vitals || {},
            symptoms: v.symptoms || [],
            case_history: caseHistory,
            physical_generals: v.physicalGenerals || {},
            mind_languages: v.mindLanguages || {},
            functional_matrix: v.functionalMatrix || {},
            prescriptions: v.prescriptions || [],
            prescription_language: v.prescriptionLanguage || 'English',
            follow_up_date: v.followUpDate || '',
            doctor_notes: v.doctorNotes || '',
            fees_charged: v.feesCharged || 0,
            updated_at: new Date().toISOString()
          };
        });

        const { error: vErr } = await client
          .from('visits')
          .upsert(visitRows, { onConflict: 'id' });
        if (vErr) throw vErr;
      }

      console.log(`[Supabase Sync] ✅ Successfully upserted ${patients.length} patients and ${visits.length} visits into PostgreSQL for clinic: ${cleanCode}.`);
      return { success: true, count: patients.length + visits.length };
    })();

    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('SUPABASE_SAVE_TIMEOUT')), timeoutMs)
    );

    return await Promise.race([savePromise, timeoutPromise]);
  } catch (err) {
    console.error(`[Supabase Save Error for ${cleanCode}]:`, err.message);
    return { success: false, error: err.message };
  }
}

/**
 * Atomically upserts a single patient into Supabase PostgreSQL.
 * @param {Object} patient 
 * @param {string} [clinicCode='PEACE'] 
 * @param {number} [timeoutMs=2500] 
 * @returns {Promise<{ success: boolean, error?: string }>}
 */
export async function upsertSinglePatientToSupabase(patient, clinicCode = 'PEACE', timeoutMs = 2500) {
  if (!patient || !patient.id) return { success: false, error: 'Patient ID missing' };
  const cleanCode = assertClinicCode(clinicCode || patient.clinicCode);

  const health = await checkSupabaseHealth(timeoutMs);
  if (!health.healthy) return { success: false, error: health.error };

  const client = getSupabaseClient();
  if (!client) return { success: false, error: 'Supabase client not configured' };

  try {
    const row = {
      id: patient.id,
      prn: patient.prn || '',
      clinic_code: cleanCode,
      clinic_id: patient.clinicId || `clinic-${cleanCode.toLowerCase()}`,
      title: patient.title || '',
      first_name: patient.firstName || '',
      middle_name: patient.middleName || '',
      surname: patient.surname || '',
      guardian_prefix: patient.guardianPrefix || '',
      guardian_name: patient.guardianName || '',
      mothers_name: patient.mothersName || '',
      gender: patient.gender || 'Male',
      age: patient.age || null,
      age_unit: patient.ageUnit || 'Years',
      dob: patient.dob || null,
      email: patient.email || '',
      phone: patient.phone || '',
      house_no: patient.houseNo || '',
      street_building: patient.streetBuilding || '',
      village_area: patient.villageArea || '',
      city: patient.city || '',
      state: patient.state || '',
      country: patient.country || 'India',
      ref_by_doctor: patient.refByDoctor || '',
      ref_to_doctor: patient.refToDoctor || '',
      photo_url: patient.photoUrl || '',
      registered_date: patient.registeredDate || '',
      registered_time: patient.registeredTime || '',
      raw_data: patient,
      updated_at: new Date().toISOString()
    };

    const { error } = await client
      .from('patients')
      .upsert([row], { onConflict: 'id' });
    if (error) throw error;

    return { success: true };
  } catch (err) {
    console.warn(`[Supabase Atomic Patient Upsert Warning for ${cleanCode}]:`, err.message);
    return { success: false, error: err.message };
  }
}

/**
 * Atomically upserts a single visit into Supabase PostgreSQL.
 * @param {Object} visit 
 * @param {string} [clinicCode='PEACE'] 
 * @param {number} [timeoutMs=2500] 
 * @returns {Promise<{ success: boolean, error?: string }>}
 */
export async function upsertSingleVisitToSupabase(visit, clinicCode = 'PEACE', timeoutMs = 2500) {
  if (!visit || !visit.id) return { success: false, error: 'Visit ID missing' };
  const cleanCode = assertClinicCode(clinicCode || visit.clinicCode);

  const health = await checkSupabaseHealth(timeoutMs);
  if (!health.healthy) return { success: false, error: health.error };

  const client = getSupabaseClient();
  if (!client) return { success: false, error: 'Supabase client not configured' };

  try {
    const caseHistory = visit.caseHistory || {};
    if (visit.beforeCaseTaking && !caseHistory.beforeCaseTaking) caseHistory.beforeCaseTaking = visit.beforeCaseTaking;
    if (visit.afterCaseTaking && !caseHistory.afterCaseTaking) caseHistory.afterCaseTaking = visit.afterCaseTaking;
    if (visit.instructionsToFollow && !caseHistory.instructionsToFollow) caseHistory.instructionsToFollow = visit.instructionsToFollow;
    if (visit.audioTranscript && !caseHistory.audioTranscript) caseHistory.audioTranscript = visit.audioTranscript;

    const row = {
      id: visit.id,
      clinic_code: cleanCode,
      patient_id: visit.patientId,
      prn: visit.prn || '',
      opd_no: visit.opdNo || '',
      visit_no: visit.visitNo || 1,
      date: visit.date || new Date().toISOString().split('T')[0],
      time: visit.time || '',
      status: visit.status || 'Completed',
      is_new_patient: Boolean(visit.isNewPatient),
      vitals: visit.vitals || {},
      symptoms: visit.symptoms || [],
      case_history: caseHistory,
      physical_generals: visit.physicalGenerals || {},
      mind_languages: visit.mindLanguages || {},
      functional_matrix: visit.functionalMatrix || {},
      prescriptions: visit.prescriptions || [],
      prescription_language: visit.prescriptionLanguage || 'English',
      follow_up_date: visit.followUpDate || '',
      doctor_notes: visit.doctorNotes || '',
      fees_charged: visit.feesCharged || 0,
      updated_at: new Date().toISOString()
    };

    const { error } = await client
      .from('visits')
      .upsert([row], { onConflict: 'id' });
    if (error) throw error;

    return { success: true };
  } catch (err) {
    console.warn(`[Supabase Atomic Visit Upsert Warning for ${cleanCode}]:`, err.message);
    return { success: false, error: err.message };
  }
}

/**
 * Appends an audit log entry to Supabase audit_logs table.
 * @param {Object} logEntry 
 */
export async function saveAuditLogToSupabase(logEntry) {
  const client = getSupabaseClient();
  if (!client) return { success: false, error: 'Supabase client not configured' };

  try {
    const { error } = await client.from('audit_logs').insert([{
      id: logEntry.id || `audit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: logEntry.timestamp || new Date().toISOString(),
      actor_name: logEntry.actorName || 'System',
      role: logEntry.role || 'system',
      clinic_code: (logEntry.clinicCode || 'PEACE').toUpperCase(),
      action: logEntry.action,
      details: logEntry.details || '',
      severity: logEntry.severity || 'info',
      ip_address: logEntry.ipAddress || null
    }]);
    if (error) {
      console.warn('[Supabase Audit Log Warning]:', error.message);
      return { success: false, error: error.message };
    }
    return { success: true };
  } catch (err) {
    console.warn('[Supabase Audit Log Warning]:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * Permanently deletes dummy patients (Rajesh, Pooja, Aarav) from Supabase PostgreSQL
 */
export async function purgeDummyPatientsFromSupabase() {
  const client = getSupabaseClient();
  if (!client) return { success: false, error: 'Supabase client not configured' };

  try {
    const dummyIds = ['pat-001', 'pat-002', 'pat-003'];

    // 1. Delete dummy visits
    const { error: visitErr } = await client
      .from('visits')
      .delete()
      .in('patient_id', dummyIds);
    if (visitErr) console.warn('[Supabase Purge] Visit delete notice:', visitErr.message);

    // 2. Delete dummy certificates
    const { error: certErr } = await client
      .from('certificates')
      .delete()
      .in('patient_id', dummyIds);
    if (certErr) console.warn('[Supabase Purge] Cert delete notice:', certErr.message);

    // 3. Delete dummy patients by ID
    const { error: patErr1 } = await client
      .from('patients')
      .delete()
      .in('id', dummyIds);
    if (patErr1) console.warn('[Supabase Purge] Patient ID delete notice:', patErr1.message);

    // 4. Delete dummy patients by dummy PRN pattern
    const { error: patErr2 } = await client
      .from('patients')
      .delete()
      .like('prn', 'PEACE2609/%');
    if (patErr2) console.warn('[Supabase Purge] Patient PRN delete notice:', patErr2.message);

    console.log('[Supabase Purge] ✅ Purged dummy patient records from Supabase Cloud.');
    return { success: true };
  } catch (err) {
    console.warn('[Supabase Purge Error]:', err.message);
    return { success: false, error: err.message };
  }
}

