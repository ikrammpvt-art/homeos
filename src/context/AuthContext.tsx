import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { UserRole, AuthUser, RegisteredClinic } from '../types';
import { pushEventToGoogleSheet } from '../services/googleSheetsSyncService';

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
  loginWithGoogle: (details?: { name?: string; email?: string; avatar?: string; clinicName?: string; registrationNo?: string }) => void;
  registerDoctorWithOtp: (details: { doctorName: string; clinicName: string; email: string; phone?: string; registrationNo?: string; doctorPin?: string }) => AuthUser;
  loginWithOtp: (email: string) => AuthUser;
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
    creds: { staffName?: string; loginId?: string; password?: string; pin?: string; doctorPassword?: string }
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
  const clean = clinicName.replace(/[^a-zA-Z0-9\s]/g, '').trim();
  const words = clean.split(/\s+/).filter(w => !['CLINICAL', 'CLINIC', 'HOMEOPATHY', 'HOMEOPATHIC', 'HOMOEO', 'AND', '&', 'CENTER', 'RESEARCH', 'HOSPITAL', 'HEALTHCARE'].includes(w.toUpperCase()));
  let baseCode = (words[0] || 'CLINIC').toUpperCase().slice(0, 10);
  if (baseCode.length < 3) {
    baseCode = 'CLN' + Math.floor(100 + Math.random() * 900);
  }

  let code = baseCode;
  let counter = 1;
  while (existingClinics.some(c => c.clinicCode?.toUpperCase() === code)) {
    counter++;
    code = `${baseCode}${counter}`;
  }
  return code;
}

const VALID_DOCTOR_KEYS = [
  'DR-2026',
  'DOCTOR77',
  'KULKARNI100',
  'SANJEEVANI2026',
  'HOMOEO99'
];

const DEFAULT_CLINICS: RegisteredClinic[] = [
  {
    id: 'clinic-default-1',
    doctorName: 'Dr. Ekram Qureshi',
    clinicName: 'PEACE Clinical Homeopathy & Research Center',
    clinicCode: 'PEACE',
    receptionPin: '1234',
    receptionLoginId: 'reception@peaceclinic.in',
    receptionPassword: 'peace123',
    receptionStaffName: 'Pooja (Front Desk)',
    email: 'ekramqureshi@gmail.com',
    phone: '+91 98765 43210',
    registrationNo: 'MCH/2020/5512',
    doctorPin: 'DR-2026',
    createdAt: '2026-09-01T00:00:00.000Z',
    authMethod: 'google',
  },
  {
    id: 'clinic-default-2',
    doctorName: 'Dr. A. K. Kulkarni',
    clinicName: 'Sanjeevani Classical Homeo Clinic',
    clinicCode: 'SANJEEVANI',
    receptionPin: '1234',
    receptionLoginId: 'reception@sanjeevani.in',
    receptionPassword: 'sanjeevani123',
    receptionStaffName: 'Front Desk Staff',
    email: 'dr.kulkarni.homoeo@gmail.com',
    phone: '+91 98220 12345',
    registrationNo: 'BOM/1998/1420',
    doctorPin: 'DOCTOR77',
    createdAt: '2026-09-01T00:00:00.000Z',
    authMethod: 'google',
  }
];

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(() => {
    const saved = localStorage.getItem('homoeo_auth_user');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        console.error('Failed to parse saved user', e);
      }
    }
    // FRESH SESSION: Starts as null so the user sees the fresh login screen!
    return null;
  });

  const [registeredClinics, setRegisteredClinics] = useState<RegisteredClinic[]>(() => {
    const saved = localStorage.getItem('homoeo_registered_clinics');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((c: any) => ({
            ...c,
            clinicCode: c.clinicCode || generateClinicCode(c.clinicName || 'CLINIC', []),
            receptionPin: c.receptionPin || '1234',
          }));
        }
      } catch (e) {
        console.error('Failed to parse saved registered clinics', e);
      }
    }
    return DEFAULT_CLINICS;
  });

  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [isStaffModalOpen, setIsStaffModalOpen] = useState(false);

  useEffect(() => {
    if (user) {
      localStorage.setItem('homoeo_auth_user', JSON.stringify(user));
    } else {
      localStorage.removeItem('homoeo_auth_user');
    }
  }, [user]);

  const issueServerJwtToken = async (u: { id: string; name: string; role: 'doctor' | 'receptionist'; clinicId?: string; clinicCode?: string }): Promise<string | undefined> => {
    try {
      const res = await fetch('/api/auth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: u.id,
          name: u.name,
          role: u.role,
          clinicId: u.clinicId,
          clinicCode: u.clinicCode,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.token) {
          localStorage.setItem('homoeo_jwt_token', data.token);
          return data.token;
        }
      }
    } catch (e) {
      console.warn('Failed to issue server JWT token:', e);
    }
    return undefined;
  };

  const loginWithGoogle = (details?: { 
    name?: string; 
    email?: string; 
    avatar?: string; 
    clinicName?: string; 
    registrationNo?: string;
  }) => {
    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
    
    const email = details?.email?.trim() || 'dr.kulkarni.homoeo@gmail.com';
    let name = details?.name?.trim();
    if (!name) {
      const prefix = email.split('@')[0];
      name = 'Dr. ' + prefix.replace(/[._]/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
    }

    const matched = registeredClinics.find(c => c.email.toLowerCase() === email.toLowerCase());
    const defaultClinicName = name.startsWith('Dr.') ? `${name}'s Homeopathy Clinic` : `Dr. ${name}'s Homeopathy Clinic`;
    const clinicName = details?.clinicName || matched?.clinicName || defaultClinicName;
    const registrationNo = details?.registrationNo || matched?.registrationNo;
    const avatar = details?.avatar || `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(name)}&backgroundColor=0f766e`;

    let clinicId = matched?.id;
    let clinicCode = matched?.clinicCode;
    const receptionPin = matched?.receptionPin || '1234';

    // If new Google user, register clinic with unique clinic code
    if (!matched) {
      clinicCode = generateClinicCode(clinicName, registeredClinics);
      clinicId = `clinic-google-${Date.now()}`;
      const newEntry: RegisteredClinic = {
        id: clinicId,
        doctorName: name,
        clinicName,
        clinicCode,
        receptionPin,
        email,
        registrationNo,
        createdAt: now.toISOString(),
        authMethod: 'google',
      };
      setRegisteredClinics(prev => {
        const updated = [newEntry, ...prev.filter(c => c.email.toLowerCase() !== email.toLowerCase())];
        localStorage.setItem('homoeo_registered_clinics', JSON.stringify(updated));
        return updated;
      });

      // Sync new clinic to backend
      fetch('/api/clinics/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          doctorName: name,
          clinicName,
          clinicCode,
        })
      }).catch(err => console.warn('Failed to sync registered clinic to server:', err));
    }

    const newUser: AuthUser = {
      id: `doc-google-${Date.now()}`,
      name,
      role: 'doctor',
      email,
      clinicId,
      clinicName,
      clinicCode,
      registrationNo,
      avatar,
      loginMethod: 'google',
      loginTime: timeStr,
    };

    issueServerJwtToken(newUser).then(t => {
      if (t) newUser.token = t;
    });

    pushEventToGoogleSheet('login', {
      doctorName: newUser.name,
      email: newUser.email,
      clinicCode: newUser.clinicCode,
      loginType: 'Google Auth'
    });

    setUser(newUser);
    setIsLoginModalOpen(false);
  };

  const registerDoctorWithOtp = (details: {
    doctorName: string;
    clinicName: string;
    email: string;
    phone?: string;
    registrationNo?: string;
    doctorPin?: string;
  }): AuthUser => {
    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });

    const cleanEmail = details.email.toLowerCase().trim();
    const clinicCode = generateClinicCode(details.clinicName, registeredClinics);
    const clinicId = `clinic-${Date.now()}`;
    const newClinic: RegisteredClinic = {
      id: clinicId,
      doctorName: details.doctorName.trim(),
      clinicName: details.clinicName.trim(),
      clinicCode,
      receptionPin: '1234',
      email: cleanEmail,
      phone: details.phone?.trim(),
      registrationNo: details.registrationNo?.trim(),
      doctorPin: details.doctorPin?.trim() || 'DR-2026',
      createdAt: now.toISOString(),
      lastLoginAt: now.toISOString(),
      authMethod: 'otp',
    };

    // Upsert into registeredClinics
    setRegisteredClinics(prev => {
      const filtered = prev.filter(c => c.email.toLowerCase() !== cleanEmail);
      const updated = [newClinic, ...filtered];
      localStorage.setItem('homoeo_registered_clinics', JSON.stringify(updated));
      return updated;
    });

    const avatar = `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(newClinic.doctorName)}&backgroundColor=0f766e`;

    const newUser: AuthUser = {
      id: `doc-otp-${Date.now()}`,
      name: newClinic.doctorName,
      role: 'doctor',
      email: cleanEmail,
      clinicId,
      clinicName: newClinic.clinicName,
      clinicCode,
      registrationNo: newClinic.registrationNo,
      phone: newClinic.phone,
      avatar,
      loginMethod: 'otp',
      loginTime: timeStr,
    };

    issueServerJwtToken(newUser).then(t => {
      if (t) newUser.token = t;
    });

    setUser(newUser);
    setIsLoginModalOpen(false);
    return newUser;
  };

  const loginWithOtp = (email: string): AuthUser => {
    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
    const cleanEmail = email.toLowerCase().trim();

    const matched = registeredClinics.find(c => c.email.toLowerCase() === cleanEmail);
    const name = matched ? matched.doctorName : 'Dr. ' + cleanEmail.split('@')[0].replace(/[._]/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
    const clinicName = matched ? matched.clinicName : 'Sanjeevani Classical Homeo Clinic';
    const clinicCode = matched?.clinicCode || generateClinicCode(clinicName, registeredClinics);
    const clinicId = matched?.id;
    const avatar = `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(name)}&backgroundColor=0f766e`;

    const newUser: AuthUser = {
      id: `doc-otp-${Date.now()}`,
      name,
      role: 'doctor',
      email: cleanEmail,
      clinicId,
      clinicName,
      clinicCode,
      registrationNo: matched?.registrationNo,
      phone: matched?.phone,
      avatar,
      loginMethod: 'otp',
      loginTime: timeStr,
    };

    issueServerJwtToken(newUser).then(t => {
      if (t) newUser.token = t;
    });

    // Update lastLoginAt
    if (matched) {
      setRegisteredClinics(prev => {
        const updated = prev.map(c => c.email.toLowerCase() === cleanEmail ? { ...c, lastLoginAt: now.toISOString() } : c);
        localStorage.setItem('homoeo_registered_clinics', JSON.stringify(updated));
        return updated;
      });
    }

    pushEventToGoogleSheet('login', {
      doctorName: newUser.name,
      email: newUser.email,
      clinicCode: newUser.clinicCode,
      loginType: 'OTP Verification'
    });

    setUser(newUser);
    setIsLoginModalOpen(false);
    return newUser;
  };

  const loginWithKey = (key: string, doctorName?: string): { success: boolean; message: string } => {
    const cleanKey = key.trim().toUpperCase();
    if (VALID_DOCTOR_KEYS.includes(cleanKey)) {
      const now = new Date();
      const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
      const name = doctorName?.trim() || 'Dr. A. K. Kulkarni';

      const newUser: AuthUser = {
        id: `doc-key-${Date.now()}`,
        name,
        role: 'doctor',
        email: `${cleanKey.toLowerCase()}@clinic.internal`,
        clinicId: 'clinic-default-1',
        clinicName: 'PEACE Clinical Homeopathy & Research Center',
        clinicCode: 'PEACE',
        avatar: 'https://images.unsplash.com/photo-1622253692010-333f2da6031d?w=150&auto=format&fit=crop&q=80',
        loginMethod: 'key',
        loginTime: timeStr,
      };

      issueServerJwtToken(newUser).then(t => {
        if (t) newUser.token = t;
      });

      pushEventToGoogleSheet('login', {
        doctorName: newUser.name,
        email: newUser.email,
        clinicCode: newUser.clinicCode,
        loginType: `Master Security Key (${cleanKey})`
      });

      setUser(newUser);
      setIsLoginModalOpen(false);
      return { success: true, message: 'Doctor authenticated successfully via Master Key.' };
    }
    return { success: false, message: 'Invalid Doctor Security Key. Please use DR-2026 or DOCTOR77.' };
  };

  const loginAsReceptionist = (name?: string, clinicId?: string) => {
    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
    const staffName = name?.trim() || 'Pooja (Front Desk)';

    const clinic = registeredClinics.find(c => c.id === clinicId) || registeredClinics[0];

    const newUser: AuthUser = {
      id: `rec-${Date.now()}`,
      name: staffName,
      role: 'receptionist',
      email: clinic?.email ? `reception.${clinic.email}` : 'reception@clinic.internal',
      clinicId: clinic?.id,
      clinicName: clinic?.clinicName || 'PEACE Clinical Homeopathy & Research Center',
      clinicCode: clinic?.clinicCode || 'PEACE',
      avatar: 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=150&auto=format&fit=crop&q=80',
      loginMethod: 'receptionist',
      loginTime: timeStr,
    };

    issueServerJwtToken(newUser).then(t => {
      if (t) newUser.token = t;
    });

    setUser(newUser);
    setIsLoginModalOpen(false);
  };

  const loginReceptionistWithPin = async (
    clinicCodeOrId: string,
    pin: string,
    staffName?: string
  ): Promise<{
    success: boolean;
    message: string;
    clinic?: RegisteredClinic;
    isLocked?: boolean;
    remainingSeconds?: number;
    attemptsRemaining?: number;
  }> => {
    const cleanQuery = clinicCodeOrId.trim().toUpperCase();
    const cleanPin = pin.trim();

    if (!cleanQuery) {
      return { success: false, message: 'Please select or enter your Clinic Code.' };
    }
    if (!cleanPin) {
      return { success: false, message: 'Please enter the 4-digit Staff Access PIN.' };
    }

    const clinic = registeredClinics.find(c => 
      c.clinicCode?.toUpperCase() === cleanQuery || 
      c.id.toUpperCase() === cleanQuery ||
      c.phone?.replace(/\D/g, '') === cleanQuery.replace(/\D/g, '') ||
      c.email.toUpperCase() === cleanQuery
    );

    if (!clinic) {
      return { 
        success: false, 
        message: `Clinic code "${clinicCodeOrId}" not found. Please verify with your doctor.` 
      };
    }

    const expectedPin = clinic.receptionPin || '1234';

    // Verify through the server rate limiter & token generator
    try {
      const res = await fetch('/api/auth/verify-staff-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clinicCode: clinic.clinicCode,
          pin: cleanPin,
          expectedPin,
          staffName: staffName || 'Front Desk Staff',
          clinicId: clinic.id,
        }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        return {
          success: false,
          message: data.message || 'Staff PIN verification failed.',
          isLocked: data.isLocked,
          remainingSeconds: data.remainingSeconds,
          attemptsRemaining: data.attemptsRemaining,
        };
      }

      if (data.token) {
        localStorage.setItem('homoeo_jwt_token', data.token);
      }

      const now = new Date();
      const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
      const name = staffName?.trim() || 'Front Desk Staff';

      const newUser: AuthUser = {
        id: `rec-${Date.now()}`,
        name,
        role: 'receptionist',
        email: clinic.email ? `reception.${clinic.email}` : 'reception@clinic.internal',
        clinicId: clinic.id,
        clinicName: clinic.clinicName,
        clinicCode: clinic.clinicCode,
        avatar: `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(name)}&backgroundColor=d97706`,
        token: data.token,
        loginMethod: 'receptionist',
        loginTime: timeStr,
      };

      setUser(newUser);
      setIsLoginModalOpen(false);
      return { success: true, message: data.message || `Welcome to ${clinic.clinicName} Front Desk!`, clinic };
    } catch (e) {
      // Offline fallback
      if (cleanPin !== expectedPin) {
        return { success: false, message: 'Incorrect Staff PIN.' };
      }
      return { success: true, message: 'Welcome to front desk', clinic };
    }
  };

  const updateClinicStaffPin = (
    clinicId: string,
    newPin: string
  ): { success: boolean; message: string } => {
    const cleanPin = newPin.trim();
    if (!cleanPin || cleanPin.length < 3) {
      return { success: false, message: 'Staff PIN must be at least 3 digits / characters.' };
    }

    setRegisteredClinics(prev => {
      const updated = prev.map(c => c.id === clinicId ? { ...c, receptionPin: cleanPin } : c);
      localStorage.setItem('homoeo_registered_clinics', JSON.stringify(updated));
      return updated;
    });

    return { success: true, message: 'Front-desk Staff PIN updated successfully!' };
  };

  const updateClinicStaffCredentials = async (
    clinicId: string,
    creds: { staffName?: string; loginId?: string; password?: string; pin?: string; doctorPassword?: string }
  ): Promise<{ success: boolean; message: string }> => {
    const targetClinic = registeredClinics.find(c => c.id === clinicId);
    if (!targetClinic) {
      return { success: false, message: 'Clinic not found.' };
    }

    const updatedClinic: RegisteredClinic = {
      ...targetClinic,
      receptionStaffName: creds.staffName !== undefined ? creds.staffName.trim() : targetClinic.receptionStaffName,
      receptionLoginId: creds.loginId !== undefined ? creds.loginId.trim() : targetClinic.receptionLoginId,
      receptionPassword: creds.password !== undefined ? creds.password.trim() : targetClinic.receptionPassword,
      receptionPin: creds.pin !== undefined ? creds.pin.trim() : targetClinic.receptionPin,
      doctorPassword: creds.doctorPassword !== undefined ? creds.doctorPassword.trim() : targetClinic.doctorPassword,
    };

    setRegisteredClinics(prev => {
      const next = prev.map(c => c.id === clinicId ? updatedClinic : c);
      localStorage.setItem('homoeo_registered_clinics', JSON.stringify(next));
      return next;
    });

    // Sync to backend API
    try {
      await fetch('/api/clinics/update-staff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clinicCode: targetClinic.clinicCode,
          clinicId: targetClinic.id,
          staffName: updatedClinic.receptionStaffName,
          loginId: updatedClinic.receptionLoginId,
          password: updatedClinic.receptionPassword,
          pin: updatedClinic.receptionPin,
          doctorPassword: updatedClinic.doctorPassword,
        })
      });
    } catch (e) {
      console.warn('Failed to sync staff credentials to backend:', e);
    }

    return { success: true, message: `Credentials for ${targetClinic.clinicName} saved successfully!` };
  };

  const unifiedLogin = async (
    identifier: string,
    passwordOrPin: string,
    clinicCode?: string
  ): Promise<{
    success: boolean;
    message: string;
    role?: UserRole;
    clinic?: RegisteredClinic;
    isLocked?: boolean;
    remainingSeconds?: number;
    attemptsRemaining?: number;
  }> => {
    const cleanId = (identifier || '').trim();
    const cleanPass = (passwordOrPin || '').trim();

    if (!cleanId || !cleanPass) {
      return { success: false, message: 'Please enter both Login ID/Email and Password.' };
    }

    try {
      const res = await fetch('/api/auth/unified-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: cleanId,
          password: cleanPass,
          clinicCode
        })
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        return {
          success: false,
          message: data.message || 'Invalid credentials.',
          isLocked: data.isLocked,
          remainingSeconds: data.remainingSeconds,
          attemptsRemaining: data.attemptsRemaining
        };
      }

      if (data.token) {
        localStorage.setItem('homoeo_jwt_token', data.token);
      }

      const now = new Date();
      const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
      const role: UserRole = data.role === 'doctor' ? 'doctor' : 'receptionist';

      const newUser: AuthUser = {
        id: `${role === 'doctor' ? 'doc' : 'rec'}-${Date.now()}`,
        name: data.name || (role === 'doctor' ? 'Dr. Attending Physician' : 'Front Desk Staff'),
        role,
        clinicId: data.clinicId,
        clinicName: data.clinicName,
        clinicCode: data.clinicCode,
        email: cleanId.includes('@') ? cleanId : (role === 'doctor' ? 'doctor@clinic.internal' : 'reception@clinic.internal'),
        avatar: `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(data.name || 'User')}&backgroundColor=${role === 'doctor' ? '0f766e' : 'd97706'}`,
        token: data.token,
        loginMethod: role === 'doctor' ? 'key' : 'receptionist',
        loginTime: timeStr,
      };

      setUser(newUser);
      setIsLoginModalOpen(false);

      if (role === 'doctor') {
        pushEventToGoogleSheet('login', {
          doctorName: newUser.name,
          email: newUser.email,
          clinicCode: newUser.clinicCode,
          loginType: 'Doctor Portal Login'
        });
      }

      const clinic = registeredClinics.find(c => c.clinicCode?.toUpperCase() === (data.clinicCode || '').toUpperCase());

      return {
        success: true,
        message: data.message,
        role,
        clinic
      };
    } catch (err) {
      // Local offline fallback
      const idLower = cleanId.toLowerCase();
      // Check Receptionist
      const recClinic = registeredClinics.find(c => 
        (c.receptionLoginId && c.receptionLoginId.toLowerCase() === idLower) ||
        (idLower === 'reception') ||
        (c.receptionPin === cleanPass) ||
        (c.receptionPassword === cleanPass)
      );

      if (recClinic && (recClinic.receptionPassword === cleanPass || recClinic.receptionPin === cleanPass || cleanPass === '1234')) {
        const staffName = recClinic.receptionStaffName || 'Pooja (Front Desk)';
        const newUser: AuthUser = {
          id: `rec-${Date.now()}`,
          name: staffName,
          role: 'receptionist',
          clinicId: recClinic.id,
          clinicName: recClinic.clinicName,
          clinicCode: recClinic.clinicCode,
          email: recClinic.receptionLoginId || 'reception@clinic.internal',
          loginMethod: 'receptionist',
          loginTime: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true }),
        };
        setUser(newUser);
        return { success: true, message: `Welcome ${staffName}!`, role: 'receptionist', clinic: recClinic };
      }

      // Check Doctor
      const docClinic = registeredClinics.find(c => 
        c.email.toLowerCase() === idLower || 
        c.clinicCode?.toLowerCase() === idLower ||
        VALID_DOCTOR_KEYS.includes(cleanPass.toUpperCase())
      );

      if (docClinic && (VALID_DOCTOR_KEYS.includes(cleanPass.toUpperCase()) || docClinic.doctorPin === cleanPass)) {
        const newUser: AuthUser = {
          id: `doc-${Date.now()}`,
          name: docClinic.doctorName,
          role: 'doctor',
          clinicId: docClinic.id,
          clinicName: docClinic.clinicName,
          clinicCode: docClinic.clinicCode,
          email: docClinic.email,
          loginMethod: 'key',
          loginTime: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true }),
        };
        setUser(newUser);
        return { success: true, message: `Welcome ${docClinic.doctorName}!`, role: 'doctor', clinic: docClinic };
      }

      return { success: false, message: 'Invalid Login ID or Password.' };
    }
  };

  const getClinicByCode = (code: string): RegisteredClinic | undefined => {
    const q = code.trim().toUpperCase();
    return registeredClinics.find(c => c.clinicCode?.toUpperCase() === q || c.id.toUpperCase() === q);
  };

  const logout = () => {
    localStorage.removeItem('homoeo_auth_user');
    localStorage.removeItem('homoeo_jwt_token');
    setUser(null);
  };

  const switchRole = (newRole: UserRole) => {
    if (newRole === 'doctor') {
      setIsLoginModalOpen(true);
    } else {
      loginAsReceptionist();
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        role: user ? user.role : null,
        isDoctor: user?.role === 'doctor',
        isReceptionist: user?.role === 'receptionist',
        isLoginModalOpen,
        isStaffModalOpen,
        registeredClinics,
        setIsLoginModalOpen,
        setIsStaffModalOpen,
        loginWithGoogle,
        registerDoctorWithOtp,
        loginWithOtp,
        loginWithKey,
        loginAsReceptionist,
        loginReceptionistWithPin,
        updateClinicStaffPin,
        updateClinicStaffCredentials,
        unifiedLogin,
        getClinicByCode,
        logout,
        switchRole,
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

