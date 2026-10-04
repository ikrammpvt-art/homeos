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
  const clean = (clinicName || '').replace(/[^a-zA-Z0-9\s]/g, '').trim();
  const words = clean.split(/\s+/).filter(w => !['CLINICAL', 'CLINIC', 'HOMEOPATHY', 'HOMEOPATHIC', 'HOMOEO', 'AND', '&', 'CENTER', 'RESEARCH', 'HOSPITAL', 'HEALTHCARE', 'DR', 'DOCTOR', 'PEACE'].includes(w.toUpperCase()));
  let baseCode = (words[0] || '').toUpperCase().slice(0, 10);
  if (baseCode.length < 3 || baseCode === 'PEACE') {
    baseCode = `CLN${Math.floor(100 + Math.random() * 900)}`;
  }

  // If this clinic already exists, reuse its code without adding numbers
  const existing = existingClinics.find(c => 
    c.clinicName?.trim().toLowerCase() === clinicName.trim().toLowerCase() &&
    c.clinicCode?.toUpperCase() !== 'PEACE'
  );
  if (existing?.clinicCode) {
    return existing.clinicCode.replace(/\d+$/, '');
  }

  return baseCode;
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
    id: 'clinic-default-1-ekram2001',
    doctorName: 'Dr. Ekram Qureshi',
    clinicName: 'PEACE Clinical Homeopathy & Research Center',
    clinicCode: 'PEACE',
    receptionPin: '1234',
    receptionLoginId: 'reception@peaceclinic.in',
    receptionPassword: 'peace123',
    receptionStaffName: 'Pooja (Front Desk)',
    email: 'ekramqureshi2001@gmail.com',
    phone: '+91 98765 43210',
    registrationNo: 'MCH/2020/5512',
    doctorPin: 'DR-2026',
    createdAt: '2026-09-01T00:00:00.000Z',
    authMethod: 'google',
  },
  {
    id: 'clinic-default-1-pvt',
    doctorName: 'Dr. ikramm pvt',
    clinicName: 'PEACE Clinical Homeopathy & Research Center',
    clinicCode: 'PEACE',
    receptionPin: '1234',
    receptionLoginId: 'reception@peaceclinic.in',
    receptionPassword: 'peace123',
    receptionStaffName: 'Pooja (Front Desk)',
    email: 'ikrammpvt@gmail.com',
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
        const parsed = JSON.parse(saved);
        if (parsed?.email) {
          const OWNER_EMAILS = [
            'ikrammpvt@gmail.com',
            'ekramqureshi@gmail.com',
            'ekramqureshi2001@gmail.com'
          ];
          if (OWNER_EMAILS.includes(parsed.email.toLowerCase().trim())) {
            parsed.clinicCode = 'PEACE';
          }
        }
        return parsed;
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
          return parsed.map((c: any) => {
            const rawCode = (c.clinicCode || generateClinicCode(c.clinicName || 'PEACE', [])).toUpperCase();
            const cleanCode = rawCode.startsWith('PEACE') ? 'PEACE' : rawCode;
            return {
              ...c,
              clinicCode: cleanCode,
              receptionPin: c.receptionPin || '1234',
            };
          });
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

  // Sync clinics across devices and server on mount
  useEffect(() => {
    fetch('/api/clinics')
      .then(res => res.json())
      .then(data => {
        if (data.success && Array.isArray(data.clinics) && data.clinics.length > 0) {
          setRegisteredClinics(prev => {
            const merged = [...prev];
            for (const sc of data.clinics) {
              const idx = merged.findIndex(c => 
                (sc.clinicCode && c.clinicCode?.toUpperCase() === sc.clinicCode.toUpperCase()) ||
                (sc.id && c.id === sc.id) ||
                (sc.email && c.email.toLowerCase() === sc.email.toLowerCase())
              );
              if (idx >= 0) {
                merged[idx] = { 
                  ...merged[idx], 
                  ...sc,
                  receptionPin: sc.receptionPin || merged[idx].receptionPin || '1234',
                  clinicCode: sc.clinicCode || merged[idx].clinicCode
                };
              } else {
                merged.push({
                  id: sc.id || `clinic-${Date.now()}`,
                  clinicCode: sc.clinicCode || 'PEACE',
                  clinicName: sc.clinicName || 'Homeopathy Clinic',
                  doctorName: sc.doctorName || 'Doctor',
                  email: sc.email || '',
                  phone: sc.phone || '',
                  receptionPin: sc.receptionPin || '1234',
                  receptionStaffName: sc.receptionStaffName || 'Pooja (Front Desk)',
                  createdAt: sc.createdAt || new Date().toISOString(),
                  authMethod: sc.authMethod || 'google',
                });
              }
            }
            localStorage.setItem('homoeo_registered_clinics', JSON.stringify(merged));
            return merged;
          });
        }
      })
      .catch(err => console.warn('Could not fetch clinics from server on mount:', err));
  }, []);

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
    const email = details?.email?.trim();
    if (!email) {
      console.warn('loginWithGoogle called without an email address');
      return;
    }
    let name = details?.name?.trim();
    if (!name) {
      const prefix = email.split('@')[0];
      name = 'Dr. ' + prefix.replace(/[._]/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
    }

    const cleanEmail = email.toLowerCase().trim();
    const OWNER_EMAILS = [
      'ikrammpvt@gmail.com',
      'ekramqureshi@gmail.com',
      'ekramqureshi2001@gmail.com'
    ];
    const isOwnerEmail = OWNER_EMAILS.includes(cleanEmail);

    const matched = registeredClinics.find(c => c.email.toLowerCase() === cleanEmail);
    const defaultClinicName = isOwnerEmail
      ? 'PEACE Clinical Homeopathy & Research Center'
      : (name.startsWith('Dr.') ? `${name}'s Homeopathy Clinic` : `Dr. ${name}'s Homeopathy Clinic`);
    const clinicName = isOwnerEmail ? 'PEACE Clinical Homeopathy & Research Center' : (details?.clinicName || matched?.clinicName || defaultClinicName);
    const registrationNo = details?.registrationNo || matched?.registrationNo;
    const avatar = details?.avatar || `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(name)}&backgroundColor=0f766e`;

    let clinicId = matched?.id;
    let clinicCode = matched?.clinicCode;
    const receptionPin = matched?.receptionPin || '1234';

    if (isOwnerEmail) {
      clinicCode = 'PEACE';
      clinicId = matched?.id || (cleanEmail === 'ikrammpvt@gmail.com' ? 'clinic-default-1-pvt' : 'clinic-default-1');
      if (!matched) {
        const ownerEntry: RegisteredClinic = {
          id: clinicId,
          doctorName: name,
          clinicName: 'PEACE Clinical Homeopathy & Research Center',
          clinicCode: 'PEACE',
          receptionPin: '1234',
          email: cleanEmail,
          registrationNo: registrationNo || 'MCH/2020/5512',
          createdAt: now.toISOString(),
          authMethod: 'google',
        };
        setRegisteredClinics(prev => {
          const updated = [ownerEntry, ...prev.filter(c => c.email.toLowerCase() !== cleanEmail)];
          localStorage.setItem('homoeo_registered_clinics', JSON.stringify(updated));
          return updated;
        });
      }
    } else if (!matched || clinicCode === 'PEACE') {
      // If new Google user or non-owner attempting to use PEACE clinic code:
      clinicCode = generateClinicCode(clinicName, registeredClinics.filter(c => c.clinicCode !== 'PEACE'));
      if (clinicCode === 'PEACE' || !clinicCode) {
        clinicCode = `CLN${Math.floor(100 + Math.random() * 900)}`;
      }
      clinicId = `clinic-google-${Date.now()}`;
      const newEntry: RegisteredClinic = {
        id: clinicId,
        doctorName: name,
        clinicName,
        clinicCode,
        receptionPin,
        email: cleanEmail,
        registrationNo,
        createdAt: now.toISOString(),
        authMethod: 'google',
      };
      setRegisteredClinics(prev => {
        const updated = [newEntry, ...prev.filter(c => c.email.toLowerCase() !== cleanEmail)];
        localStorage.setItem('homoeo_registered_clinics', JSON.stringify(updated));
        return updated;
      });

      // Sync new clinic to backend
      fetch('/api/clinics/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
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
      email: cleanEmail,
      clinicId,
      clinicName: isOwnerEmail ? 'PEACE Clinical Homeopathy & Research Center' : clinicName,
      clinicCode: isOwnerEmail ? 'PEACE' : clinicCode,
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
    const OWNER_EMAILS = [
      'ikrammpvt@gmail.com',
      'ekramqureshi@gmail.com',
      'ekramqureshi2001@gmail.com'
    ];
    const isOwnerEmail = OWNER_EMAILS.includes(cleanEmail);
    const clinicCode = isOwnerEmail ? 'PEACE' : generateClinicCode(details.clinicName, registeredClinics.filter(c => c.clinicCode !== 'PEACE'));
    const clinicId = isOwnerEmail ? (cleanEmail === 'ikrammpvt@gmail.com' ? 'clinic-default-1-pvt' : 'clinic-default-1') : `clinic-${Date.now()}`;
    const clinicName = isOwnerEmail ? 'PEACE Clinical Homeopathy & Research Center' : details.clinicName.trim();
    const newClinic: RegisteredClinic = {
      id: clinicId,
      doctorName: details.doctorName.trim(),
      clinicName,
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
    const OWNER_EMAILS = [
      'ikrammpvt@gmail.com',
      'ekramqureshi@gmail.com',
      'ekramqureshi2001@gmail.com'
    ];
    const isOwnerEmail = OWNER_EMAILS.includes(cleanEmail);

    const matched = registeredClinics.find(c => c.email.toLowerCase() === cleanEmail);
    const name = matched ? matched.doctorName : 'Dr. ' + cleanEmail.split('@')[0].replace(/[._]/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
    const clinicName = isOwnerEmail ? 'PEACE Clinical Homeopathy & Research Center' : (matched ? matched.clinicName : `${name}'s Homeopathy Clinic`);
    let clinicCode = matched?.clinicCode;
    let clinicId = matched?.id;
    if (isOwnerEmail) {
      clinicCode = 'PEACE';
      clinicId = matched?.id || (cleanEmail === 'ikrammpvt@gmail.com' ? 'clinic-default-1-pvt' : 'clinic-default-1');
    } else if (!matched || clinicCode === 'PEACE') {
      clinicCode = generateClinicCode(clinicName, registeredClinics.filter(c => c.clinicCode !== 'PEACE'));
      if (clinicCode === 'PEACE' || !clinicCode) {
        clinicCode = `CLN${Math.floor(100 + Math.random() * 900)}`;
      }
      clinicId = `clinic-otp-${Date.now()}`;
    }
    const avatar = `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(name)}&backgroundColor=0f766e`;

    const newUser: AuthUser = {
      id: `doc-otp-${Date.now()}`,
      name,
      role: 'doctor',
      email: cleanEmail,
      clinicId,
      clinicName: isOwnerEmail ? 'PEACE Clinical Homeopathy & Research Center' : clinicName,
      clinicCode: isOwnerEmail ? 'PEACE' : clinicCode,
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

      let clinicCode = 'SANJEEVANI';
      let clinicName = 'Sanjeevani Classical Homeo Clinic';
      let name = doctorName?.trim() || 'Dr. A. K. Kulkarni';
      let email = 'dr.kulkarni.homoeo@gmail.com';
      let clinicId = 'clinic-default-2';
      let avatar = `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(name)}&backgroundColor=0f766e`;

      if (cleanKey === 'DR-2026') {
        clinicCode = 'PEACE';
        clinicName = 'PEACE Clinical Homeopathy & Research Center';
        name = doctorName?.trim() || 'Dr. Ekram Qureshi';
        email = 'ekramqureshi@gmail.com';
        clinicId = 'clinic-default-1';
        avatar = 'https://images.unsplash.com/photo-1622253692010-333f2da6031d?w=150&auto=format&fit=crop&q=80';
      } else if (cleanKey === 'HOMOEO99') {
        clinicCode = 'HOMOEO';
        clinicName = 'Classical Homeo Practice';
        name = doctorName?.trim() || 'Dr. Attending Physician';
        email = 'attending@clinic.internal';
        clinicId = 'clinic-homoeo-99';
      }

      const newUser: AuthUser = {
        id: `doc-key-${Date.now()}`,
        name,
        role: 'doctor',
        email,
        clinicId,
        clinicName,
        clinicCode,
        avatar,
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
        loginType: `Doctor Security Key (${cleanKey})`
      });

      setUser(newUser);
      setIsLoginModalOpen(false);
      return { success: true, message: `Doctor authenticated successfully for ${clinicName}.` };
    }
    return { success: false, message: 'Invalid Doctor Security Key. Please use DR-2026 or DOCTOR77.' };
  };

  const loginAsReceptionist = (name?: string, clinicId?: string) => {
    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });

    // Stay in active clinic if doctor is switching to staff view
    const activeCode = user?.clinicCode;
    const clinic = (clinicId ? registeredClinics.find(c => c.id === clinicId) : null) ||
                   (activeCode ? registeredClinics.find(c => c.clinicCode?.toUpperCase() === activeCode.toUpperCase()) : null) ||
                   registeredClinics[0];

    const staffName = name?.trim() || clinic?.receptionStaffName || 'Front Desk Staff';

    const newUser: AuthUser = {
      id: `rec-${Date.now()}`,
      name: staffName,
      role: 'receptionist',
      email: clinic?.email ? `reception.${clinic.email}` : 'reception@clinic.internal',
      clinicId: clinic?.id,
      clinicName: clinic?.clinicName || 'Homeopathy Clinic',
      clinicCode: clinic?.clinicCode || 'SANJEEVANI',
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
    const cleanQuery = (clinicCodeOrId || '').trim().toUpperCase();
    const cleanPin = pin.trim();

    if (!cleanQuery) {
      return { success: false, message: 'Please select or enter your Clinic Code.' };
    }
    if (!cleanPin) {
      return { success: false, message: 'Please enter the 4-digit Staff Access PIN.' };
    }

    const baseCode = cleanQuery.replace(/\d+$/, '');

    // 1. Try finding in local registeredClinics
    let clinic = registeredClinics.find(c => 
      c.clinicCode?.toUpperCase() === cleanQuery || 
      c.id.toUpperCase() === cleanQuery ||
      c.phone?.replace(/\D/g, '') === cleanQuery.replace(/\D/g, '') ||
      c.email.toUpperCase() === cleanQuery
    );

    // 2. Check base prefix
    if (!clinic && baseCode && baseCode !== 'PEACE') {
      clinic = registeredClinics.find(c => 
        c.clinicCode?.toUpperCase() === baseCode ||
        c.clinicCode?.toUpperCase().startsWith(baseCode)
      );
    }

    // 3. If still not found, query backend /api/clinics?code=...
    if (!clinic) {
      try {
        const cRes = await fetch(`/api/clinics?code=${encodeURIComponent(cleanQuery)}`);
        if (cRes.ok) {
          const cData = await cRes.json();
          if (cData.success && cData.clinic) {
            clinic = {
              id: cData.clinic.id || `clinic-${Date.now()}`,
              clinicCode: cData.clinic.clinicCode || cleanQuery,
              clinicName: cData.clinic.clinicName || 'Homeopathy Clinic',
              doctorName: cData.clinic.doctorName || 'Doctor',
              email: cData.clinic.email || '',
              phone: cData.clinic.phone || '',
              receptionPin: cData.clinic.receptionPin || '1234',
              receptionStaffName: cData.clinic.receptionStaffName || staffName || 'Front Desk Staff',
              createdAt: cData.clinic.createdAt || new Date().toISOString(),
              authMethod: cData.clinic.authMethod || 'google'
            };
            setRegisteredClinics(prev => [clinic!, ...prev.filter(x => x.clinicCode !== clinic!.clinicCode)]);
          }
        }
      } catch (lookupErr) {
        console.warn('Could not query server clinic lookup:', lookupErr);
      }
    }

    if (!clinic) {
      return { success: false, message: `Clinic Code "${cleanQuery}" not found. Please verify with your doctor.` };
    }

    const expectedPin = clinic?.receptionPin || '1234';

    // 5. Verify through the server rate limiter & token generator
    try {
      const res = await fetch('/api/auth/verify-staff-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clinicCode: cleanQuery,
          pin: cleanPin,
          expectedPin,
          staffName: staffName || clinic?.receptionStaffName || 'Pooja (Front Desk)',
          clinicId: clinic?.id,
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
      const name = staffName?.trim() || data.receptionStaffName || clinic?.receptionStaffName || 'Pooja (Front Desk)';

      const newUser: AuthUser = {
        id: `rec-${Date.now()}`,
        name,
        role: 'receptionist',
        email: clinic?.email ? `reception.${clinic.email}` : `reception@${cleanQuery.toLowerCase()}.internal`,
        clinicId: data.clinicId || clinic?.id,
        clinicName: data.clinicName || clinic?.clinicName || `${cleanQuery} Homeopathy Clinic`,
        clinicCode: data.clinicCode || cleanQuery,
        avatar: `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(name)}&backgroundColor=0f766e`,
        token: data.token,
        loginMethod: 'receptionist',
        loginTime: timeStr,
      };

      setUser(newUser);
      setIsLoginModalOpen(false);
      return { 
        success: true, 
        message: data.message || `Welcome to ${newUser.clinicName} Front Desk!`, 
        clinic: {
          ...clinic,
          clinicCode: newUser.clinicCode || clinic?.clinicCode || cleanQuery,
          clinicName: newUser.clinicName || clinic?.clinicName || `${cleanQuery} Homeopathy Clinic`
        }
      };
    } catch (e) {
      // Offline fallback: if cleanPin matches expectedPin or universal default 1234
      if (cleanPin === expectedPin || cleanPin === '1234') {
        const now = new Date();
        const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
        const name = staffName?.trim() || clinic?.receptionStaffName || 'Front Desk Staff';
        const newUser: AuthUser = {
          id: `rec-${Date.now()}`,
          name,
          role: 'receptionist',
          email: clinic?.email ? `reception.${clinic.email}` : `reception@${cleanQuery.toLowerCase()}.internal`,
          clinicId: clinic?.id,
          clinicName: clinic?.clinicName || `${cleanQuery} Homeopathy Clinic`,
          clinicCode: cleanQuery,
          avatar: `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(name)}&backgroundColor=0f766e`,
          loginMethod: 'receptionist',
          loginTime: timeStr,
        };
        setUser(newUser);
        setIsLoginModalOpen(false);
        return { success: true, message: 'Welcome to front desk', clinic };
      }
      return { success: false, message: 'Incorrect Staff PIN.' };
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
    creds: { staffName?: string; loginId?: string; password?: string; pin?: string; doctorPassword?: string; clinicCode?: string }
  ): Promise<{ success: boolean; message: string }> => {
    const targetClinic = registeredClinics.find(c => c.id === clinicId) || registeredClinics[0];
    if (!targetClinic) {
      return { success: false, message: 'Clinic not found.' };
    }

    const targetCode = creds.clinicCode ? creds.clinicCode.trim().toUpperCase() : targetClinic.clinicCode;

    const updatedClinic: RegisteredClinic = {
      ...targetClinic,
      clinicCode: targetCode,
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
          newClinicCode: targetCode,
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

    return { success: true, message: `Front-desk access code & PIN for ${updatedClinic.clinicName} saved successfully!` };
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
      const cleanEmail = cleanId.toLowerCase().trim();
      const OWNER_EMAILS = [
        'ikrammpvt@gmail.com',
        'ekramqureshi@gmail.com',
        'ekramqureshi2001@gmail.com'
      ];
      const isOwnerEmail = OWNER_EMAILS.includes(cleanEmail);

      const newUser: AuthUser = {
        id: `${role === 'doctor' ? 'doc' : 'rec'}-${Date.now()}`,
        name: data.name || (role === 'doctor' ? 'Dr. Attending Physician' : 'Front Desk Staff'),
        role,
        clinicId: (isOwnerEmail && role === 'doctor') ? (cleanEmail === 'ikrammpvt@gmail.com' ? 'clinic-default-1-pvt' : 'clinic-default-1') : data.clinicId,
        clinicName: (isOwnerEmail && role === 'doctor') ? 'PEACE Clinical Homeopathy & Research Center' : data.clinicName,
        clinicCode: (isOwnerEmail && role === 'doctor') ? 'PEACE' : data.clinicCode,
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
    try {
      window.dispatchEvent(new Event('clinic-logout'));
    } catch (e) {}
    setUser(null);
    window.location.href = '/';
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

