import { supabase } from './supabaseClient';
import {
  ClinicProfileData,
  DoctorProfileData,
  EMPTY_CLINIC_PROFILE,
  EMPTY_DOCTOR_PROFILE,
  PracticeProfileValues,
  cleanMultiline,
  cleanProfileText,
} from '../utils/practiceProfile';

/**
 * Reading and saving the doctor / clinic details that print on prescriptions (migration 0023).
 * The browser talks to Supabase directly; row-level security decides who may read and write.
 * A database without migration 0023 is reported as "not installed" instead of throwing.
 */

export const PROFILE_UPDATE_MISSING_MESSAGE =
  'The profile database update is not installed yet. Ask the administrator to apply migration 0023.';

export interface LoadedPracticeProfile {
  doctor: DoctorProfileData;
  clinic: ClinicProfileData;
  tablesReady: boolean;
  error: string;
}

/** PostgREST says the table is missing in more than one way, and the code differs by version. */
export function isMissingTableError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const message = String(error.message || '');
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    /could not find the table|schema cache|does not exist|undefined table/i.test(message)
  );
}

function friendlyError(error: any, fallback: string): string {
  if (isMissingTableError(error)) return PROFILE_UPDATE_MISSING_MESSAGE;
  const message = String(error?.message || '').trim();
  return message || fallback;
}

export async function loadPracticeProfile(
  userId: string,
  clinicId: string,
  fallbackClinicName: string
): Promise<LoadedPracticeProfile> {
  if (!supabase || !userId || !clinicId) {
    return { doctor: EMPTY_DOCTOR_PROFILE, clinic: EMPTY_CLINIC_PROFILE, tablesReady: false, error: '' };
  }

  const [doctorResult, clinicResult, nameResult] = await Promise.all([
    supabase
      .from('doctor_profiles')
      .select('full_name, qualification, registration_no')
      .eq('user_id', userId)
      .maybeSingle(),
    supabase
      .from('clinic_profiles')
      .select('clinic_id, address, phone, email, website')
      .eq('clinic_id', clinicId)
      .maybeSingle(),
    supabase.from('clinics').select('name').eq('id', clinicId).maybeSingle(),
  ]);

  if (isMissingTableError(doctorResult.error) || isMissingTableError(clinicResult.error)) {
    return {
      doctor: EMPTY_DOCTOR_PROFILE,
      clinic: { ...EMPTY_CLINIC_PROFILE, clinicId, name: fallbackClinicName },
      tablesReady: false,
      error: '',
    };
  }

  const loadError = doctorResult.error || clinicResult.error;
  const doctorRow: any = doctorResult.data || null;
  const clinicRow: any = clinicResult.data || null;
  const clinicName: string =
    cleanProfileText((nameResult.data as any)?.name) || cleanProfileText(fallbackClinicName);

  return {
    doctor: {
      fullName: cleanProfileText(doctorRow?.full_name),
      qualification: cleanProfileText(doctorRow?.qualification),
      registrationNo: cleanProfileText(doctorRow?.registration_no),
    },
    clinic: {
      clinicId,
      name: clinicName,
      address: cleanMultiline(clinicRow?.address),
      phone: cleanProfileText(clinicRow?.phone),
      email: cleanProfileText(clinicRow?.email),
      website: cleanProfileText(clinicRow?.website),
    },
    tablesReady: true,
    error: loadError ? friendlyError(loadError, 'Could not load the doctor and clinic details.') : '',
  };
}

/** Update first, insert only when the row does not exist yet. PostgREST upsert would set the key. */
async function updateThenInsert(
  table: 'doctor_profiles' | 'clinic_profiles',
  keyColumn: 'user_id' | 'clinic_id',
  keyValue: string,
  values: Record<string, string>
): Promise<void> {
  if (!supabase) throw new Error('Sign-in is not set up on this server.');
  const update = await supabase.from(table).update(values).eq(keyColumn, keyValue).select(keyColumn);
  if (update.error) throw new Error(friendlyError(update.error, 'Could not save these details.'));
  if (update.data && update.data.length > 0) return;

  const insert = await supabase
    .from(table)
    .insert({ [keyColumn]: keyValue, ...values } as any)
    .select(keyColumn);
  if (!insert.error) return;

  // Another tab may have inserted the same row between the two calls.
  if (String(insert.error.code || '') === '23505') {
    const retry = await supabase.from(table).update(values).eq(keyColumn, keyValue).select(keyColumn);
    if (!retry.error) return;
    throw new Error(friendlyError(retry.error, 'Could not save these details.'));
  }
  throw new Error(friendlyError(insert.error, 'Could not save these details.'));
}

export async function saveDoctorProfile(userId: string, values: PracticeProfileValues): Promise<void> {
  await updateThenInsert('doctor_profiles', 'user_id', userId, {
    full_name: cleanProfileText(values.doctorName),
    qualification: cleanProfileText(values.qualification),
    registration_no: cleanProfileText(values.registrationNo),
  });
}

export async function saveClinicProfile(clinicId: string, values: PracticeProfileValues): Promise<void> {
  await updateThenInsert('clinic_profiles', 'clinic_id', clinicId, {
    address: cleanMultiline(values.clinicAddress),
    phone: cleanProfileText(values.clinicPhone),
    email: cleanProfileText(values.clinicEmail),
    website: cleanProfileText(values.clinicWebsite),
  });
}

export async function saveClinicName(clinicId: string, clinicName: string): Promise<void> {
  if (!supabase) throw new Error('Sign-in is not set up on this server.');
  const { error } = await supabase.from('clinics').update({ name: cleanProfileText(clinicName) }).eq('id', clinicId);
  if (error) throw new Error(friendlyError(error, 'Could not save the clinic name.'));
}
