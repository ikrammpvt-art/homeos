import React, { createContext, useCallback, useContext, useEffect, useMemo, useState, ReactNode } from 'react';
import { useAuth } from './AuthContext';
import {
  loadPracticeProfile,
  saveClinicName,
  saveClinicProfile,
  saveDoctorProfile,
} from '../services/profileService';
import {
  ClinicProfileData,
  DoctorProfileData,
  EMPTY_CLINIC_PROFILE,
  EMPTY_DOCTOR_PROFILE,
  PracticeProfileValues,
  cleanMultiline,
  cleanProfileText,
  missingRequiredProfileFields,
  optionalProfileProblem,
  profileFallbackName,
  valuesFromProfiles,
} from '../utils/practiceProfile';

/**
 * The signed-in doctor's own details and their clinic's contact details, loaded once after sign-in
 * and shared by the profile screens and the prescription print. The database is the real gate:
 * this context only decides which screen to show and what to put on paper.
 */

export interface ProfileSaveResult {
  success: boolean;
  message: string;
}

interface PracticeProfileContextType {
  doctor: DoctorProfileData;
  clinic: ClinicProfileData;
  /** True while the first read is in flight. */
  loading: boolean;
  /** False when the database has no profile tables yet (migration 0023 not applied). */
  tablesReady: boolean;
  loadError: string;
  /** A doctor must fill in missing required details once. */
  needsSetup: boolean;
  /** Only the clinic owner may edit the clinic name, address, phone, email and website. */
  canEditClinic: boolean;
  refresh: () => Promise<void>;
  saveProfile: (values: PracticeProfileValues) => Promise<ProfileSaveResult>;
  isSettingsOpen: boolean;
  openSettings: () => void;
  closeSettings: () => void;
}

const PracticeProfileContext = createContext<PracticeProfileContextType | undefined>(undefined);

export const PracticeProfileProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { user, needsActivation, refreshProfile } = useAuth();
  const [doctor, setDoctor] = useState<DoctorProfileData>(EMPTY_DOCTOR_PROFILE);
  const [clinic, setClinic] = useState<ClinicProfileData>(EMPTY_CLINIC_PROFILE);
  const [loading, setLoading] = useState(false);
  const [tablesReady, setTablesReady] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const userId = user?.id || '';
  const clinicId = user?.clinicId || '';
  const userRole = user?.role || '';
  const isOwner = Boolean(user?.isOwner);
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const authName = user?.name || '';
  const authClinicName = user?.clinicName || '';

  const load = useCallback(async () => {
    // Before the PIN is accepted the database hides every row; a read would only be misleading.
    if (!userId || !clinicId || needsActivation) {
      setDoctor(EMPTY_DOCTOR_PROFILE);
      setClinic(EMPTY_CLINIC_PROFILE);
      setTablesReady(false);
      setLoadError('');
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError('');
    try {
      const result = await loadPracticeProfile(userId, clinicId, authClinicName);
      setDoctor(result.doctor);
      setClinic(result.clinic);
      setTablesReady(result.tablesReady);
      setLoadError(result.error);
    } catch (error: any) {
      setLoadError(error?.message || 'Could not load the doctor and clinic details.');
    } finally {
      setLoading(false);
    }
    // The auth name only fills an empty own-name box; it is not a saved profile value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, clinicId, authClinicName, needsActivation]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!userId) setIsSettingsOpen(false);
  }, [userId]);

  const canEditClinic = Boolean(user && clinicId && isOwner);

  const values = useMemo(
    () => valuesFromProfiles(doctor, clinic, isPlatformAdmin ? '' : profileFallbackName(authName), authClinicName),
    [doctor, clinic, authName, authClinicName, isPlatformAdmin]
  );

  const needsSetup = useMemo(() => {
    if (!user || loading || !tablesReady || loadError || userRole === 'receptionist' || isPlatformAdmin) return false;
    const required = missingRequiredProfileFields(values);
    if (required.length === 0) return false;
    // A non-owner doctor can complete their own name, but cannot change the clinic's contact block.
    if (!isOwner) return !cleanProfileText(doctor.fullName);
    return true;
  }, [user, loading, tablesReady, loadError, userRole, isPlatformAdmin, values, isOwner, doctor.fullName]);

  const saveProfile = useCallback(
    async (nextValues: PracticeProfileValues): Promise<ProfileSaveResult> => {
      if (!userId || !clinicId) {
        return { success: false, message: 'Sign in again before saving your details.' };
      }
      if (!tablesReady) {
        return { success: false, message: 'The profile database update is not installed yet.' };
      }
      if (!cleanProfileText(nextValues.doctorName)) {
        return { success: false, message: 'Enter your full name.' };
      }
      if (canEditClinic) {
        if (!cleanProfileText(nextValues.clinicName)) {
          return { success: false, message: 'Enter the clinic name.' };
        }
        const required = missingRequiredProfileFields(nextValues);
        if (required.length > 0) {
          return { success: false, message: `Still needed: ${required.join(', ')}.` };
        }
      }
      const optionalProblem = optionalProfileProblem(nextValues);
      if (optionalProblem) return { success: false, message: optionalProblem };

      try {
        await saveDoctorProfile(userId, nextValues);
        if (canEditClinic) {
          await saveClinicProfile(clinicId, nextValues);
          const nextName = cleanProfileText(nextValues.clinicName);
          if (nextName && nextName !== cleanProfileText(clinic.name)) {
            await saveClinicName(clinicId, nextName);
            // The account menu and certificates read the clinic name from the sign-in profile.
            // A failed refresh must not turn a saved name into an error message.
            try {
              await refreshProfile();
            } catch {
              // The name is saved; the menu catches up on the next sign-in.
            }
          }
        }
      } catch (error: any) {
        return { success: false, message: error?.message || 'Could not save these details.' };
      }

      const savedDoctor: DoctorProfileData = {
        fullName: cleanProfileText(nextValues.doctorName),
        qualification: cleanProfileText(nextValues.qualification),
        registrationNo: cleanProfileText(nextValues.registrationNo),
      };
      setDoctor(savedDoctor);
      if (canEditClinic) {
        setClinic(current => ({
          ...current,
          clinicId,
          name: cleanProfileText(nextValues.clinicName),
          address: cleanMultiline(nextValues.clinicAddress),
          phone: cleanProfileText(nextValues.clinicPhone),
          email: cleanProfileText(nextValues.clinicEmail),
          website: cleanProfileText(nextValues.clinicWebsite),
        }));
      }
      void load();
      return { success: true, message: 'Saved. These details now print on every prescription.' };
    },
    [userId, clinicId, tablesReady, canEditClinic, clinic.name, load, refreshProfile]
  );

  const value: PracticeProfileContextType = {
    doctor,
    clinic,
    loading,
    tablesReady,
    loadError,
    needsSetup,
    canEditClinic,
    refresh: load,
    saveProfile,
    isSettingsOpen,
    openSettings: () => setIsSettingsOpen(true),
    closeSettings: () => setIsSettingsOpen(false),
  };

  return <PracticeProfileContext.Provider value={value}>{children}</PracticeProfileContext.Provider>;
};

export const usePracticeProfile = () => {
  const context = useContext(PracticeProfileContext);
  if (!context) throw new Error('usePracticeProfile must be used within a PracticeProfileProvider');
  return context;
};
