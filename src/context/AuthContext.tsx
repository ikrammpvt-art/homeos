import React, { createContext, useContext, useState, useEffect, useRef, ReactNode } from 'react';
import { UserRole, AuthUser, RegisteredClinic } from '../types';
import { apiFetch } from '../services/apiClient';

export interface AuthContextType {
  user: AuthUser | null;
  isAuthenticated: boolean;
  role: UserRole | null;
  isDoctor: boolean;
  isReceptionist: boolean;
  isLoginModalOpen: boolean;
  isStaffModalOpen: boolean;
  registeredClinics: RegisteredClinic[];
  setIsLoginModalOpen: (open: boolean) => void;
  setIsStaffModalOpen: (open: boolean) => void;
  loginWithGoogle: (details?: { name?: string; email?: string; avatar?: string; clinicName?: string; registrationNo?: string; credential?: string; accessToken?: string }) => Promise<void>;
  registerDoctorWithOtp: (details: { doctorName: string; clinicName: string; email: string; phone?: string; registrationNo?: string; doctorPin?: string }) => AuthUser;
  loginWithOtp: (email: string, session?: AuthUser) => AuthUser;
  loginWithKey: (key: string, doctorName?: string) => { success: boolean; message: string };
  loginAsReceptionist: (name?: string, clinicId?: string) => void;
  loginReceptionistWithPin: (
    clinicCodeOrId: string,
    pin: string,
    staffName?: string
  ) => Promise<{
    success: boolean;
    message: string;
    clinic?: RegisteredClinic;
    isLocked?: boolean;
    remainingSeconds?: number;
    attemptsRemaining?: number;
  }>;
  updateClinicStaffPin: (clinicId: string, newPin: string) => { success: boolean; message: string };
  updateClinicStaffCredentials: (
    clinicId: string,
    creds: { staffName?: string; loginId?: string; password?: string; pin?: string; doctorPassword?: string; clinicCode?: string }
  ) => Promise<{ success: boolean; message: string }>;
  unifiedLogin: (
    identifier: string,
    passwordOrPin: string,
    clinicCode?: string
  ) => Promise<{
    success: boolean;
    message: string;
    role?: UserRole;
    clinic?: RegisteredClinic;
    isLocked?: boolean;
    remainingSeconds?: number;
    attemptsRemaining?: number;
  }>;
  getClinicByCode: (code: string) => RegisteredClinic | undefined;
  logout: () => void;
  switchRole: (role: UserRole) => void;
}


export function generateClinicCode(clinicName: string, existingClinics: RegisteredClinic[] = []): string {
  const base = clinicName.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 10) || 'CLINIC';
  let code = base === 'PEACE' ? 'CLINIC' : base;
  let suffix = 1;
  while (existingClinics.some(c => c.clinicCode === code)) code = `${base}${suffix++}`;
  return code;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [registeredClinics, setRegisteredClinics] = useState<RegisteredClinic[]>([]);
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [isStaffModalOpen, setIsStaffModalOpen] = useState(false);
  const authGeneration = useRef(0);

  const acceptSession = (session: AuthUser, method: AuthUser['loginMethod']): AuthUser => {
    if (!session.token || !session.clinicCode) throw new Error('The server did not return a verified session.');
    authGeneration.current++;
    const next = { ...session, loginMethod: method,
      loginTime: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) };
    localStorage.setItem('homoeo_jwt_token', session.token);
    localStorage.setItem('homoeo_auth_user', JSON.stringify(next));
    setUser(next);
    setIsLoginModalOpen(false);
    return next;
  };

  useEffect(() => {
    let cancelled = false;
    const generation = authGeneration.current;
    const token = localStorage.getItem('homoeo_jwt_token');
    if (token) {
      apiFetch('/api/auth/session', { headers: { Authorization: `Bearer ${token}` } })
        .then(async res => {
          const data = await res.json();
          if (cancelled || generation !== authGeneration.current) return;
          if (!res.ok || !data.success) {
            localStorage.removeItem('homoeo_jwt_token');
            localStorage.removeItem('homoeo_auth_user');
            return;
          }
          acceptSession({ ...data.user, id: data.user.userId || data.user.id, token }, 'key');
        }).catch(() => {});
    }
    apiFetch('/api/clinics').then(res => res.json()).then(data => {
      if (!cancelled && data.success) setRegisteredClinics(data.clinics || []);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const loginWithGoogle: AuthContextType['loginWithGoogle'] = async details => {
    if (!details?.credential && !details?.accessToken) throw new Error('Use Google sign-in or verify your email with an OTP.');
    const res = await apiFetch('/api/auth/google', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: details.credential, accessToken: details.accessToken })
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.message || 'Google sign-in failed.');
    acceptSession(data.user, 'google');
  };

  const loginWithOtp: AuthContextType['loginWithOtp'] = (email, session) => {
    if (!session || session.email?.toLowerCase() !== email.trim().toLowerCase()) throw new Error('Verify your email before signing in.');
    return acceptSession(session, 'otp');
  };

  const registerDoctorWithOtp: AuthContextType['registerDoctorWithOtp'] = () => {
    throw new Error('Register through server-verified email OTP.');
  };
  const loginWithKey: AuthContextType['loginWithKey'] = () => ({ success: false, message: 'Shared doctor keys have been disabled. Sign in with Google, email OTP, or your clinic password.' });
  const loginAsReceptionist: AuthContextType['loginAsReceptionist'] = () => { setIsLoginModalOpen(true); };

  const unifiedLogin: AuthContextType['unifiedLogin'] = async (identifier, passwordOrPin, clinicCode) => {
    try {
      const res = await apiFetch('/api/auth/unified-login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password: passwordOrPin, clinicCode })
      });
      const data = await res.json();
      if (!res.ok || !data.success) return { ...data, success: false, message: data.message || 'Sign-in failed.' };
      const next = acceptSession(data.user, data.role === 'doctor' ? 'key' : 'receptionist');
      return { success: true, message: data.message, role: next.role,
        clinic: registeredClinics.find(c => c.id === next.clinicId) };
    } catch { return { success: false, message: 'Unable to reach the server. Please try again.' }; }
  };

  const loginReceptionistWithPin: AuthContextType['loginReceptionistWithPin'] = async (codeOrId, pin) => {
    try {
      const clinic = registeredClinics.find(c => c.id === codeOrId || c.clinicCode === codeOrId.toUpperCase());
      const res = await apiFetch('/api/auth/verify-staff-pin', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clinicCode: clinic?.clinicCode || codeOrId.toUpperCase(), pin })
      });
      const data = await res.json();
      if (!res.ok || !data.success) return { ...data, success: false, message: data.message || 'Staff verification failed.' };
      acceptSession(data.user, 'receptionist');
      return { success: true, message: data.message, clinic };
    } catch { return { success: false, message: 'Unable to reach the server. Please try again.' }; }
  };

  const updateClinicStaffCredentials: AuthContextType['updateClinicStaffCredentials'] = async (clinicId, creds) => {
    if (!user?.token || user.role !== 'doctor') return { success: false, message: 'Doctor sign-in required.' };
    const target = registeredClinics.find(c => c.id === clinicId);
    const clinicCode = target?.clinicCode || (clinicId === user.clinicId ? user.clinicCode : undefined);
    if (!clinicCode || clinicCode.toUpperCase() !== user.clinicCode?.toUpperCase()) return { success: false, message: 'Select your signed-in clinic to update staff access.' };
    try {
      const res = await apiFetch('/api/clinics/update-staff', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clinicCode, clinicId, newClinicCode: creds.clinicCode,
          staffName: creds.staffName, loginId: creds.loginId, password: creds.password,
          pin: creds.pin, doctorPassword: creds.doctorPassword })
      });
      const data = await res.json();
      if (!res.ok || !data.success) return { success: false, message: data.message || data.error || 'Credentials could not be saved.' };
      setRegisteredClinics(prev => prev.map(c => c.id === clinicId ? data.clinic : c));
      return { success: true, message: 'Credentials saved.' };
    } catch { return { success: false, message: 'Unable to save credentials. Please try again.' }; }
  };

  const updateClinicStaffPin: AuthContextType['updateClinicStaffPin'] = () => ({ success: false, message: 'Use staff settings to save the PIN on the server.' });
  const getClinicByCode = (code: string) => registeredClinics.find(c => c.clinicCode === code.toUpperCase() || c.id === code);
  const logout = () => {
    authGeneration.current++;
    localStorage.removeItem('homoeo_auth_user');
    localStorage.removeItem('homoeo_jwt_token');
    window.dispatchEvent(new Event('clinic-logout'));
    setUser(null);
  };
  const switchRole = () => setIsLoginModalOpen(true);

  return <AuthContext.Provider value={{ user, isAuthenticated: !!user, role: user?.role || null,
    isDoctor: user?.role === 'doctor', isReceptionist: user?.role === 'receptionist',
    isLoginModalOpen, isStaffModalOpen, registeredClinics, setIsLoginModalOpen, setIsStaffModalOpen,
    loginWithGoogle, registerDoctorWithOtp, loginWithOtp, loginWithKey, loginAsReceptionist,
    loginReceptionistWithPin, updateClinicStaffPin, updateClinicStaffCredentials, unifiedLogin,
    getClinicByCode, logout, switchRole }}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};
