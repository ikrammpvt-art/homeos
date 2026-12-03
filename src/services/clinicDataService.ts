import { supabase } from './supabaseClient';
import type { Patient, OpdVisit, CertificateRecord } from '../types';
import { newestUpdate } from '../utils/clinicMerge';
import {
  patientToRow, rowToPatient, visitToRow, rowToVisit, certToRow, rowToCert, formatOpdNo, isUuid, newId,
  type PatientRow, type VisitRow, type CertificateRow,
} from './clinicMapping';

export { patientToRow, rowToPatient, visitToRow, rowToVisit, certToRow, rowToCert, formatOpdNo, isUuid, newId };
export type { PatientRow, VisitRow, CertificateRow };

/**
 * Reads and writes the clinic's patients, visits and certificates in Supabase.
 * The signed-in session decides what a user can touch (row level security), so every
 * function here only needs the clinic id to fill in the row. Nothing is kept in the browser.
 */

function db() {
  if (!supabase) throw new Error('Supabase is not configured');
  return supabase;
}

// ---------- reading ----------

const PAGE = 1000;

async function fetchAll<T>(table: string, clinicId: string): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db()
      .from(table)
      .select('*')
      .eq('clinic_id', clinicId)
      .order('created_at', { ascending: false })
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...((data || []) as T[]));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

export async function loadClinicData(clinicId: string, clinicCode: string) {
  const [patientRows, visitRows, certRows] = await Promise.all([
    fetchAll<PatientRow>('patients', clinicId),
    fetchAll<VisitRow>('visits', clinicId),
    fetchAll<CertificateRow>('certificates', clinicId), // front desk users get none: the database hides them
  ]);
  const patients = patientRows.map(r => rowToPatient(r, clinicCode));
  const prnById = new Map(patients.map(p => [p.id, p.prn]));
  const visits = visitRows.map(r => rowToVisit(r, prnById.get(r.patient_id) || '', clinicCode));
  const certificates = certRows.map(rowToCert);
  // Where the live check starts: the newest change the database has already shown us.
  const cursor = newestUpdate(newestUpdate('', patientRows), visitRows);
  return { patients, visits, certificates, cursor };
}

/**
 * The saved copy of one visit and its patient, for the A4 print preview. RLS decides whether the
 * caller may see the rows, so this only needs the visit id. Null means the visit is not saved.
 */
export async function loadVisitForPrint(
  visitId: string,
  clinicCode: string,
): Promise<{ visit: OpdVisit; patient: Patient } | null> {
  if (!isUuid(visitId)) return null;

  const { data: visitData, error: visitError } = await db()
    .from('visits')
    .select('*')
    .eq('id', visitId)
    .maybeSingle();
  if (visitError) throw new Error(`visit: ${visitError.message}`);
  if (!visitData) return null;
  const visitRow = visitData as VisitRow;

  const { data: patientData, error: patientError } = await db()
    .from('patients')
    .select('*')
    .eq('id', visitRow.patient_id)
    .maybeSingle();
  if (patientError) throw new Error(`patient: ${patientError.message}`);
  if (!patientData) throw new Error('The patient record for this visit could not be found.');

  const patient = rowToPatient(patientData as PatientRow, clinicCode);
  return { visit: rowToVisit(visitRow, patient.prn, clinicCode), patient };
}

/**
 * Patients and visits another device added or changed since `sinceIso` (empty = everything), oldest
 * change first. Visits whose patient is neither in `knownPatientIds` nor in this batch bring that
 * patient along, so a new queue entry never arrives without its patient. Certificates are not checked.
 */
export async function loadClinicChanges(clinicId: string, clinicCode: string, sinceIso: string, knownPatientIds: ReadonlySet<string>) {
  const changed = async <T,>(table: string): Promise<T[]> => {
    const out: T[] = [];
    for (let from = 0; ; from += PAGE) {
      let q = db().from(table).select('*').eq('clinic_id', clinicId);
      if (sinceIso) q = q.gte('updated_at', sinceIso);
      const { data, error } = await q.order('updated_at', { ascending: true }).order('id').range(from, from + PAGE - 1);
      if (error) throw new Error(`${table}: ${error.message}`);
      out.push(...((data || []) as T[]));
      if (!data || data.length < PAGE) break;
    }
    return out;
  };
  const [patientRows, visitRows] = await Promise.all([changed<PatientRow>('patients'), changed<VisitRow>('visits')]);

  const have = new Set([...knownPatientIds, ...patientRows.map(p => p.id)]);
  const missing = [...new Set(visitRows.map(v => v.patient_id).filter(id => !have.has(id)))];
  for (let i = 0; i < missing.length; i += 100) {
    const { data, error } = await db().from('patients').select('*').eq('clinic_id', clinicId).in('id', missing.slice(i, i + 100));
    if (error) throw new Error(`patients: ${error.message}`);
    patientRows.push(...((data || []) as PatientRow[]));
  }

  const patients = patientRows.map(r => rowToPatient(r, clinicCode));
  const prnById = new Map(patients.map(p => [p.id, p.prn]));
  return {
    patients,
    visitRows,
    prnById,
    cursor: newestUpdate(newestUpdate('', patientRows), visitRows),
  };
}

// ---------- writing ----------

const isUniqueClash = (err: { code?: string } | null) => err?.code === '23505';

// Older databases (before migration 0021) have no hp_id column. If the first save says so, remember it and
// save without asking for the Patient ID, so a website update can never break patient saving.
let databaseHasHpId = true;
const patientColumns = () => (databaseHasHpId ? 'prn, hp_id' : 'prn');

async function insertPatientOnce(row: PatientRow): Promise<{ prn: string; hpId: string }> {
  const cols = patientColumns();
  const out = (d: { prn?: unknown; hp_id?: unknown }) => ({ prn: String(d.prn), hpId: String(d.hp_id || '') });
  let res = await db().from('patients').insert(row).select(cols).single();
  if (isUniqueClash(res.error)) {
    // The previous attempt may have reached the database before the reply was lost. If this row
    // is already there, keep it and take the PRN the database gave it instead of inserting again.
    const existing = await db().from('patients').select(cols).eq('id', row.id).maybeSingle();
    if (existing.data) return out(existing.data as never);
    // Otherwise another device took the PRN: let the database pick the next one.
    res = await db().from('patients').insert({ ...row, prn: null }).select(cols).single();
    if (isUniqueClash(res.error)) {
      const again = await db().from('patients').select(cols).eq('id', row.id).maybeSingle();
      if (again.data) return out(again.data as never);
    }
  }
  if (res.error) throw new Error(`patients: ${res.error.message}`);
  return out(res.data as never);
}

/** Inserts a new patient. The database gives the PRN (the next free one if ours was taken) and the HomeOS Patient ID. */
export async function insertPatient(row: PatientRow): Promise<{ prn: string; hpId: string }> {
  try {
    return await insertPatientOnce(row);
  } catch (err) {
    if (databaseHasHpId && /hp_id/.test(String((err as Error)?.message))) {
      databaseHasHpId = false;
      return insertPatientOnce(row);
    }
    throw err;
  }
}

export async function updatePatientRow(row: PatientRow): Promise<void> {
  const { error } = await db().from('patients').update({ prn: row.prn, data: row.data }).eq('id', row.id);
  if (error) throw new Error(`patients: ${error.message}`);
}

/** Inserts a new visit. The OPD number is always given by the database (one count per clinic per day). */
export async function insertVisit(row: VisitRow): Promise<{ visit_no: number; opd_no: number }> {
  const base = { ...row, opd_no: null };
  let res = await db().from('visits').insert(base).select('visit_no, opd_no').single();
  if (isUniqueClash(res.error)) {
    // Same as patients: if this visit id is already stored, adopt its database numbers.
    const existing = await db().from('visits').select('visit_no, opd_no').eq('id', row.id).maybeSingle();
    if (existing.data) return existing.data as { visit_no: number; opd_no: number };
    // The visit number was taken by another device; the database will pick the next one.
    res = await db().from('visits').insert({ ...base, visit_no: null }).select('visit_no, opd_no').single();
    if (isUniqueClash(res.error)) {
      const again = await db().from('visits').select('visit_no, opd_no').eq('id', row.id).maybeSingle();
      if (again.data) return again.data as { visit_no: number; opd_no: number };
    }
  }
  if (res.error) throw new Error(`visits: ${res.error.message}`);
  return res.data as { visit_no: number; opd_no: number };
}

export async function updateVisitRow(row: VisitRow): Promise<void> {
  const { error } = await db()
    .from('visits')
    .update({
      date: row.date,
      status: row.status,
      vitals: row.vitals,
      case_history: row.case_history,
      prescriptions: row.prescriptions,
      notes: row.notes,
    })
    .eq('id', row.id);
  if (error) throw new Error(`visits: ${error.message}`);
}

/**
 * Permanently deletes one visit through the database function `delete_visit` (migration 0016).
 * Only an owner or doctor of the clinic is allowed; asking again for a visit that is gone is fine.
 */
export async function deleteVisitRow(id: string): Promise<void> {
  const { error } = await db().rpc('delete_visit', { p_visit_id: id });
  if (!error) return;
  if (error.code === '42501') throw new Error('Only the clinic owner or a doctor can delete a visit.');
  if (error.code === 'PGRST202') throw new Error('Deleting visits is not switched on for this clinic yet.');
  if (error.code === '54000') throw new Error('Too many visits deleted in the last hour. Wait a while and try again.');
  throw new Error(`visits: ${error.message}`);
}

export async function insertCertificate(row: CertificateRow): Promise<void> {
  const { error } = await db().from('certificates').insert(row);
  if (!error) return;
  if (isUniqueClash(error)) {
    // The reply may have been lost after the insert reached the database.
    const existing = await db().from('certificates').select('id').eq('id', row.id).maybeSingle();
    if (existing.data) return;
  }
  throw new Error(`certificates: ${error.message}`);
}

export async function updateCertificateRow(row: CertificateRow): Promise<void> {
  const { error } = await db().from('certificates').update({ patient_id: row.patient_id, data: row.data }).eq('id', row.id);
  if (error) throw new Error(`certificates: ${error.message}`);
}
