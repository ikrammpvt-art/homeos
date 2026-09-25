import { createClient } from '@supabase/supabase-js';

// Helper to dynamically read Supabase environment variables
function getSupabaseConfig() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';
  return { url, key };
}

let supabaseInstance = null;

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
 * Fetches clinic patients, historical visits, and certificates from Supabase for a specific clinic.
 * @param {string} [clinicCode='PEACE']
 * @returns {Promise<{ patients: any[], visits: any[], certificates: any[], clinicCode: string } | null>}
 */
export async function fetchClinicDataFromSupabase(clinicCode = 'PEACE') {
  const client = getSupabaseClient();
  if (!client) return null;

  const cleanCode = (clinicCode || 'PEACE').trim().toUpperCase();

  try {
    const patientsRes = await client
      .from('patients')
      .select('*')
      .eq('clinic_code', cleanCode)
      .order('created_at', { ascending: true });

    if (patientsRes.error) throw patientsRes.error;

    const patientRows = patientsRes.data || [];
    const patientIds = patientRows.map(p => p.id);

    let visitRows = [];
    let certRows = [];

    if (patientIds.length > 0) {
      const [visitsRes, certsRes] = await Promise.all([
        client.from('visits').select('*').in('patient_id', patientIds).order('visit_no', { ascending: true }),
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

    const visits = visitRows.map(row => ({
      id: row.id,
      patientId: row.patient_id,
      prn: row.prn,
      opdNo: row.opd_no,
      visitNo: row.visit_no,
      date: row.date,
      time: row.time,
      status: row.status,
      isNewPatient: row.is_new_patient,
      vitals: row.vitals || {},
      symptoms: row.symptoms || [],
      caseHistory: row.case_history || {},
      physicalGenerals: row.physical_generals || {},
      mindLanguages: row.mind_languages || {},
      functionalMatrix: row.functional_matrix || {},
      prescriptions: row.prescriptions || [],
      prescriptionLanguage: row.prescription_language || 'English',
      followUpDate: row.follow_up_date,
      doctorNotes: row.doctor_notes,
      feesCharged: row.fees_charged || 0
    }));

    const certificates = certRows;

    console.log(`[Supabase Sync] Fetched ${patients.length} patients and ${visits.length} consultations for clinic: ${cleanCode}.`);
    return {
      clinicCode: cleanCode,
      patients,
      visits,
      certificates,
      version: '1.0',
      lastSavedAt: new Date().toISOString()
    };
  } catch (err) {
    console.error(`[Supabase Fetch Error for ${cleanCode}]:`, err.message);
    return null;
  }
}

/**
 * Persists clinic patients and visits to Supabase PostgreSQL using upsert with clinic_code.
 * @param {Object} data 
 * @param {string} [clinicCode='PEACE']
 * @returns {Promise<{ success: boolean, count?: number, error?: string }>}
 */
export async function saveClinicDataToSupabase(data, clinicCode = 'PEACE') {
  const client = getSupabaseClient();
  if (!client) {
    return { success: false, error: 'Supabase client not configured' };
  }

  const cleanCode = (clinicCode || data.clinicCode || 'PEACE').trim().toUpperCase();

  try {
    const { patients = [], visits = [], certificates = [] } = data;

    // 1. Upsert patients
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

    // 2. Upsert visits
    if (visits.length > 0) {
      const visitRows = visits.map(v => ({
        id: v.id,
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
        case_history: v.caseHistory || {},
        physical_generals: v.physicalGenerals || {},
        mind_languages: v.mindLanguages || {},
        functional_matrix: v.functionalMatrix || {},
        prescriptions: v.prescriptions || [],
        prescription_language: v.prescriptionLanguage || 'English',
        follow_up_date: v.followUpDate || '',
        doctor_notes: v.doctorNotes || '',
        fees_charged: v.feesCharged || 0,
        updated_at: new Date().toISOString()
      }));

      const { error: vErr } = await client
        .from('visits')
        .upsert(visitRows, { onConflict: 'id' });
      if (vErr) throw vErr;
    }

    console.log(`[Supabase Sync] ✅ Successfully upserted ${patients.length} patients and ${visits.length} visits for clinic: ${cleanCode}.`);
    return { success: true };
  } catch (err) {
    console.error(`[Supabase Save Error for ${cleanCode}]:`, err.message);
    return { success: false, error: err.message };
  }
}


/**
 * Appends an audit log entry to Supabase audit_logs table.
 * @param {Object} logEntry 
 */
export async function saveAuditLogToSupabase(logEntry) {
  const client = getSupabaseClient();
  if (!client) return;

  try {
    await client.from('audit_logs').insert([{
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
  } catch (err) {
    console.warn('[Supabase Audit Log Warning]:', err.message);
  }
}
