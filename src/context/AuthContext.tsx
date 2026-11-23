import React, { useRef, createContext, useContext, useState, useEffect, useMemo, useCallback, ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { UserRole, AuthUser } from '../types';
import { apiUrl } from '../services/apiClient';
import { supabase, isSupabaseConfigured, setActiveClinicCode, setIsPlatformAdmin, setActiveUserName } from '../services/supabaseClient';
import { clearAllRubricClipboards } from '../utils/rubricClipboard';
import { clearAllVoiceRecordings } from '../services/voiceRecordingStore';
import { clearPatientPhotoCache } from '../services/photoStorageService';

type MembershipRole = 'owner' | 'doctor' | 'receptionist';

interface Membership {
  clinicId: string;
  clinicCode: string;
  clinicName: string;
  role: MembershipRole;
}

interface Profile {
  membership: Membership | null;
  isPlatformAdmin: boolean;
  /** Has entered the one-time activation PIN (platform admins never need one). */
  activated: boolean;
  /** An administrator suspended this account. Nothing is deleted; the database refuses their data. */
  suspended?: boolean;
}

export interface ActivationResult {
  success: boolean;
  message: string;
  locked?: boolean;
  attemptsLeft?: number;
}

export interface AuthResult {
  success: boolean;
  message: string;
  needsEmailConfirmation?: boolean;
}

export interface AuthContextType {
  user: AuthUser | null;
  isAuthenticated: boolean;
  /** True until the saved session (if any) and the clinic membership have been checked. */
  isLoading: boolean;
  /** Signed in, but not yet part of any clinic and not a platform admin: show clinic setup. */
  needsClinicSetup: boolean;
  /** Signed in, but has not entered the activation PIN an administrator gave them. */
  needsActivation: boolean;
  /** Signed in, but an administrator has suspended this account. */
  isSuspended: boolean;
  /** A message to show on the sign-in screen (for example after a blocked Google sign-in). */
  authNotice: string;
  /** Name typed at sign-up, used to prefill clinic setup after email confirmation. */
  pendingClinicName: string;
  sessionEmail: string;
  pendingDoctorName: string;
  role: UserRole | null;
  isDoctor: boolean;
  isReceptionist: boolean;
  isOwner: boolean;
  isPlatformAdmin: boolean;
  isStaffModalOpen: boolean;
  isAdminPanelOpen: boolean;
  setIsAdminPanelOpen: (open: boolean) => void;
  setIsStaffModalOpen: (open: boolean) => void;
  signInWithPassword: (email: string, password: string) => Promise<AuthResult>;
  signUpDoctor: (details: {
    email: string;
    password: string;
    doctorName: string;
    clinicName: string;
    phone?: string;
    registrationNo?: string;
  }) => Promise<AuthResult>;
  signInWithGoogle: () => Promise<AuthResult>;
  activateWithPin: (pin: string) => Promise<ActivationResult>;
  createClinicForCurrentUser: (details: { clinicName: string; doctorName?: string }) => Promise<AuthResult>;
  sendPasswordReset: (email: string) => Promise<AuthResult>;
  /** Re-read the clinic membership after the owner changes the clinic name. */
  refreshProfile: () => Promise<void>;
  logout: () => void;
}

export function generateClinicCode(clinicName: string): string {
  const clean = (clinicName || '').replace(/[^a-zA-Z0-9\s]/g, '').trim();
  const skip = ['CLINICAL', 'CLINIC', 'HOMEOPATHY', 'HOMEOPATHIC', 'HOMOEO', 'AND', 'CENTER', 'RESEARCH', 'HOSPITAL', 'HEALTHCARE', 'DR', 'DOCTOR'];
  const words = clean.split(/\s+/).filter(w => w && !skip.includes(w.toUpperCase()));
  const base = (words[0] || '').toUpperCase().slice(0, 10);
  return base.length >= 3 ? base : `CLN${Math.floor(100 + Math.random() * 900)}`;
}

const NOT_CONFIGURED: AuthResult = {
  success: false,
  message: 'Sign-in is not set up on this server yet. Ask the administrator to add the Supabase settings.',
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

async function loadProfile(session: Session): Promise<Profile> {
  if (!supabase) return { membership: null, isPlatformAdmin: false, activated: true };

  // The database is the real gate (it hides everything until the PIN is entered). This question only
  // decides which screen to show. If it cannot be asked, carry on: the server and database still refuse.
  const sus = await supabase.rpc('is_suspended');
  if (!sus.error && sus.data === true) return { membership: null, isPlatformAdmin: false, activated: false, suspended: true };

  const act = await supabase.rpc('is_activated');
  if (!act.error && act.data === false) return { membership: null, isPlatformAdmin: false, activated: false };

  const { data } = await supabase
    .from('clinic_members')
    .select('role, clinic_id, clinics(code, name)')
    .eq('user_id', session.user.id)
    .order('created_at', { ascending: true });

  const row: any = (data || []).find((r: any) => r.clinics?.code);
  const membership: Membership | null = row
    ? {
        clinicId: row.clinic_id,
        clinicCode: String(row.clinics.code).toUpperCase(),
        clinicName: row.clinics.name || '',
        role: row.role,
      }
    : null;

  // The server decides who is a platform admin. We only ask it; we never store or trust a flag.
  let isPlatformAdmin = false;
  try {
    const res = await fetch(apiUrl('/api/admin/me'), { headers: { Authorization: `Bearer ${session.access_token}` } });
    // Only the server's own answer counts. A static host with no server behind it can answer any
    // address with the home page and a 200, so "the request worked" is not proof of anything.
    const body = res.ok ? await res.json().catch(() => null) : null;
    isPlatformAdmin = body?.success === true && body?.admin === true;
  } catch {
    isPlatformAdmin = false;
  }

  return { membership, isPlatformAdmin, activated: true };
}

function friendlyAuthError(message: string): string {
  const m = (message || '').toLowerCase();
  if (m.includes('invalid login credentials')) return 'Email or password is not correct.';
  if (m.includes('banned') || m.includes('suspended')) return 'Your account is suspended. Please contact your administrator.';
  if (m.includes('email not confirmed')) return 'Confirm your email first. Check your inbox for the link.';
  if (m.includes('already registered') || m.includes('already been registered')) return 'This email already has an account. Sign in instead.';
  if (m.includes('already_owns_clinic')) return 'This account already owns a clinic. Ask the administrator to add you to another clinic.';
  if (m.includes('bad_code')) return 'Use a clinic code of 3 to 32 letters, numbers, - or _.';
  if (m.includes('bad_name')) return 'Enter a clinic name of 1 to 120 characters.';
  if (m.includes('password') && m.includes('characters')) return 'Password must be at least 8 characters.';
  if (m.includes('rate limit') || m.includes('too many')) return 'Too many attempts. Wait a few minutes and try again.';
  return message || 'Something went wrong. Please try again.';
}

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(isSupabaseConfigured);
  const [isStaffModalOpen, setIsStaffModalOpen] = useState(false);
  const [isAdminPanelOpen, setIsAdminPanelOpen] = useState(false);
  const [authNotice, setAuthNotice] = useState('');

  // A blocked Google sign-in comes back to the site with the reason in the address. Show it plainly.
  useEffect(() => {
    const raw = window.location.hash.replace(/^#/, '') || window.location.search.replace(/^\?/, '');
    const reason = new URLSearchParams(raw).get('error_description') || '';
    if (!reason) return;
    if (/banned|suspend/i.test(reason)) setAuthNotice('Your account is suspended. Please contact your administrator.');
    window.history.replaceState(null, '', window.location.pathname);
  }, []);

  // Follow the Supabase session (saved sign-in, refresh, sign-out in another tab).
  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      if (!data.session) setIsLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      if (!next) {
        setProfile(null);
        setIsLoading(false);
        clearAllRubricClipboards(); // signed out, expired or banned: leave nothing of the last patient behind
        void clearAllVoiceRecordings();
        clearPatientPhotoCache();
      }
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const userId = session?.user.id || '';
  const refreshProfile = useCallback(async () => {
    if (!session) return;
    const next = await loadProfile(session);
    setActiveClinicCode(next.membership?.clinicCode || '');
    setIsPlatformAdmin(next.isPlatformAdmin);
    setProfile(next);
    // Platform admins land on the admin panel first; the header takes them to their own clinic.
    if (next.isPlatformAdmin) setIsAdminPanelOpen(true);
    setIsLoading(false);
  }, [session]);

  // Load the clinic membership once per signed-in user (not on every token refresh).
  useEffect(() => {
    if (!userId) return;
    refreshProfile();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const user: AuthUser | null = useMemo(() => {
    if (!session || !profile) return null;
    if (!profile.membership && !profile.isPlatformAdmin) return null;
    const meta: any = session.user.user_metadata || {};
    const fullName: string = meta.full_name || meta.name || '';
    const email = session.user.email || '';
    const m = profile.membership;
    return {
      id: session.user.id,
      name: fullName || email,
      doctorName: fullName || undefined,
      role: m?.role === 'receptionist' ? 'receptionist' : 'doctor',
      email,
      clinicId: m?.clinicId,
      clinicName: m?.clinicName,
      clinicCode: m?.clinicCode,
      registrationNo: meta.registration_no,
      phone: meta.phone,
      avatar: meta.avatar_url || meta.picture,
      token: session.access_token,
      loginMethod: session.user.app_metadata?.provider === 'google' ? 'google' : 'password',
      loginTime: session.user.last_sign_in_at || new Date().toISOString(),
      isOwner: m?.role === 'owner',
      isPlatformAdmin: profile.isPlatformAdmin,
    };
  }, [session, profile]);

  useEffect(() => {
    setActiveUserName(user?.name || '');
  }, [user?.name]);

  const isSuspended = Boolean(session && profile && profile.suspended);
  const needsActivation = Boolean(session && profile && !profile.activated && !profile.suspended);
  const needsClinicSetup = Boolean(session && profile && profile.activated && !profile.membership && !profile.isPlatformAdmin);

  const activateWithPin = useCallback(async (pin: string): Promise<ActivationResult> => {
    if (!session) return { success: false, message: 'Please sign in again.' };
    try {
      const res = await fetch(apiUrl('/api/access/activate'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin }),
      });
      let data: any = null;
      try { data = await res.json(); } catch { /* not json */ }
      if (res.ok && data?.success) {
        await refreshProfile();
        return { success: true, message: '' };
      }
      return {
        success: false,
        message: data?.message || 'Could not check the PIN. Try again.',
        locked: res.status === 423,
        attemptsLeft: typeof data?.attemptsLeft === 'number' ? data.attemptsLeft : undefined,
      };
    } catch {
      return { success: false, message: 'Could not reach the server. Check your connection and try again.' };
    }
  }, [session, refreshProfile]);

  const signInWithPassword = useCallback(async (email: string, password: string): Promise<AuthResult> => {
    if (!supabase) return NOT_CONFIGURED;
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    if (error) return { success: false, message: friendlyAuthError(error.message) };
    return { success: true, message: 'Signed in.' };
  }, []);

  // Only one clinic creation runs at a time. Sign-up creates the clinic while the "Set up your
  // clinic" screen can already be showing, and a second press used to make a second clinic.
  const creatingRef = useRef<Promise<AuthResult> | null>(null);

  const createClinic = useCallback((clinicName: string): Promise<AuthResult> => {
    if (creatingRef.current) return creatingRef.current;
    const run = (async (): Promise<AuthResult> => {
      if (!supabase) return NOT_CONFIGURED;
      const name = clinicName.trim();
      if (!name) return { success: false, message: 'Enter your clinic name.' };
      // Already in a clinic (for example sign-up just finished creating it): nothing more to do.
      const { data: existing } = await supabase.from('clinic_members').select('clinic_id').limit(1);
      if (existing && existing.length > 0) return { success: true, message: 'Clinic created.' };
      let code = generateClinicCode(name);
      for (let attempt = 0; attempt < 6; attempt++) {
        const { error } = await supabase.rpc('create_clinic', { p_code: code, p_name: name });
        if (!error) return { success: true, message: 'Clinic created.' };
        if (error.code === '23505') {
          code = `${generateClinicCode(name).replace(/\d+$/, '').slice(0, 7)}${Math.floor(100 + Math.random() * 900)}`;
          continue;
        }
        return { success: false, message: friendlyAuthError(error.message) };
      }
      return { success: false, message: 'Could not find a free clinic code. Try a different clinic name.' };
    })().finally(() => {
      creatingRef.current = null;
    });
    creatingRef.current = run;
    return run;
  }, []);

  const createClinicForCurrentUser = useCallback(
    async ({ clinicName, doctorName }: { clinicName: string; doctorName?: string }): Promise<AuthResult> => {
      if (!supabase || !session) return NOT_CONFIGURED;
      if (doctorName && doctorName.trim()) {
        await supabase.auth.updateUser({ data: { full_name: doctorName.trim() } });
      }
      const result = await createClinic(clinicName);
      if (result.success) await refreshProfile();
      return result;
    },
    [session, createClinic, refreshProfile]
  );

  const signUpDoctor = useCallback(
    async (details: {
      email: string;
      password: string;
      doctorName: string;
      clinicName: string;
      phone?: string;
      registrationNo?: string;
    }): Promise<AuthResult> => {
      if (!supabase) return NOT_CONFIGURED;
      if (details.password.length < 8) return { success: false, message: 'Password must be at least 8 characters.' };
      const { data, error } = await supabase.auth.signUp({
        email: details.email.trim().toLowerCase(),
        password: details.password,
        options: {
          data: {
            full_name: details.doctorName.trim(),
            clinic_name: details.clinicName.trim(),
            phone: details.phone?.trim() || undefined,
            registration_no: details.registrationNo?.trim() || undefined,
          },
        },
      });
      if (error) return { success: false, message: friendlyAuthError(error.message) };
      // No session means the project requires email confirmation first.
      if (!data.session) {
        return {
          success: true,
          needsEmailConfirmation: true,
          message: 'Check your email for a confirmation link, then sign in. Your clinic is created at first sign-in.',
        };
      }
      const created = await createClinic(details.clinicName);
      if (!created.success) return created;
      return { success: true, message: 'Your clinic is ready.' };
    },
    [createClinic]
  );

  const signInWithGoogle = useCallback(async (): Promise<AuthResult> => {
    if (!supabase) return NOT_CONFIGURED;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    });
    if (error) return { success: false, message: friendlyAuthError(error.message) };
    return { success: true, message: 'Opening Google.' };
  }, []);

  const sendPasswordReset = useCallback(async (email: string): Promise<AuthResult> => {
    if (!supabase) return NOT_CONFIGURED;
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: window.location.origin,
    });
    if (error) return { success: false, message: friendlyAuthError(error.message) };
    return { success: true, message: 'If this email has an account, a reset link is on its way.' };
  }, []);

  const logout = useCallback(() => {
    setIsStaffModalOpen(false);
    setIsAdminPanelOpen(false);
    setProfile(null);
    setActiveClinicCode('');
    setIsPlatformAdmin(false);
    clearAllRubricClipboards();
    void clearAllVoiceRecordings();
    clearPatientPhotoCache();
    supabase?.auth.signOut();
  }, []);

  const role: UserRole | null = user ? user.role : null;

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: Boolean(user),
        isLoading,
        needsClinicSetup,
        needsActivation,
        isSuspended,
        authNotice,
        sessionEmail: session?.user.email || '',
        pendingClinicName: String(session?.user.user_metadata?.clinic_name || ''),
        pendingDoctorName: String(session?.user.user_metadata?.full_name || session?.user.user_metadata?.name || ''),
        role,
        isDoctor: role === 'doctor',
        isReceptionist: role === 'receptionist',
        isOwner: Boolean(user?.isOwner),
        isPlatformAdmin: Boolean(user?.isPlatformAdmin),
        isStaffModalOpen,
        isAdminPanelOpen,
        setIsAdminPanelOpen,
        setIsStaffModalOpen,
        signInWithPassword,
        signUpDoctor,
        signInWithGoogle,
        activateWithPin,
        createClinicForCurrentUser,
        sendPasswordReset,
        refreshProfile,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
