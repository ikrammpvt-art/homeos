import React, { createContext, useContext, useState, useEffect, ReactNode, useRef } from 'react';
import { Patient, OpdVisit, CertificateRecord, SymptomEntry, PrescriptionItem, Vitals } from '../types';
import { useAuth } from './AuthContext';
import { pushEventToGoogleSheet } from '../services/googleSheetsSyncService';
import { sendPatientWelcome } from '../services/whatsappService';

// Helpers to permanently filter out legacy dummy records (Rajesh, Pooja, Aarav)
const isDummyPatient = (p: any): boolean => {
  if (!p) return true;
  const id = String(p.id || '').toLowerCase();
  const prn = String(p.prn || '').toLowerCase();
  const firstName = String(p.firstName || '').toLowerCase();
  const surname = String(p.surname || '').toLowerCase();
  const fullName = `${firstName} ${surname}`.trim();
  if (id === 'pat-001' || id === 'pat-002' || id === 'pat-003') return true;
  if (prn.startsWith('peace2609/')) return true;
  if (fullName.includes('rajesh sharma') || fullName.includes('pooja patil') || fullName.includes('aarav kulkarni')) return true;
  return false;
};

const sanitizeLoadedPatients = (list: any[]): Patient[] => {
  if (!Array.isArray(list)) return [];
  return list.filter(p => !isDummyPatient(p));
};

const sanitizeLoadedVisits = (list: any[]): OpdVisit[] => {
  if (!Array.isArray(list)) return [];
  return list.filter(v => {
    if (!v) return false;
    const pid = String(v.patientId || '').toLowerCase();
    const prn = String(v.prn || '').toLowerCase();
    return !['pat-001', 'pat-002', 'pat-003'].includes(pid) && !prn.startsWith('peace2609/');
  });
};

const sanitizeLoadedCerts = (list: any[]): CertificateRecord[] => {
  if (!Array.isArray(list)) return [];
  return list.filter(c => {
    if (!c) return false;
    const pid = String(c.patientId || '').toLowerCase();
    return !['pat-001', 'pat-002', 'pat-003'].includes(pid);
  });
};

interface ClinicContextType {
  patients: Patient[];
  visits: OpdVisit[];
  certificates: CertificateRecord[];
  activeTab: 'opd' | 'patients' | 'casepaper' | 'repertory' | 'sheet' | 'masterdata';
  setActiveTab: (tab: 'opd' | 'patients' | 'casepaper' | 'repertory' | 'sheet' | 'masterdata') => void;
  selectedPatientId: string | null;
  setSelectedPatientId: (id: string | null) => void;
  currentVisitId: string | null;
  setCurrentVisitId: (id: string | null) => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;

  // Actions
  addPatient: (patient: Omit<Patient, 'id'>) => Patient;
  updatePatient: (id: string, updates: Partial<Patient>) => void;
  findPatientByPrn: (prn: string) => Patient | undefined;
  
  createOpdVisit: (patientId: string, isNewPatient?: boolean, initialVitals?: Partial<Vitals>, fallbackPatient?: Patient) => OpdVisit;
  updateVisit: (visitId: string, updates: Partial<OpdVisit>) => void;
  updateCurrentVisit: (updates: Partial<OpdVisit>) => void;
  updateCurrentVisitVitals: (vitals: Partial<OpdVisit['vitals']>) => void;
  updateCurrentVisitCaseHistory: (history: Partial<OpdVisit['caseHistory']>) => void;
  updateCurrentVisitGenerals: (generals: Partial<OpdVisit['physicalGenerals']>) => void;
  updateCurrentVisitMind: (mind: Partial<OpdVisit['mindLanguages']>) => void;
  updateCurrentVisitMatrix: (matrix: Partial<OpdVisit['functionalMatrix']>) => void;
  
  addSymptom: (symptom: Omit<SymptomEntry, 'id' | 'timestamp'>) => void;
  deleteSymptom: (id: string) => void;
  
  addPrescription: (item: Omit<PrescriptionItem, 'id'>) => void;
  deletePrescription: (id: string) => void;

  addCertificate: (cert: Omit<CertificateRecord, 'id'>) => CertificateRecord;
  
  // Helpers
  generateNextPrn: () => string;
  fetchNextPrnFromServer: () => Promise<string>;
  generateNextOpdNo: () => string;
  currentVisit: OpdVisit | undefined;
  selectedPatient: Patient | undefined;
  
  // Stats
  stats: {
    totalPatients: number;
    visitedPatients: number;
    pendingPatients: number;
    newPatients: number;
    followUpPatients: number;
  };

  isServerLoaded: boolean;
  doctorSheetUrl: string | null;
  setDoctorSheetUrl: (url: string | null) => void;
  isSheetModalOpen: boolean;
  setIsSheetModalOpen: (open: boolean) => void;
  isWhatsAppOpen: boolean;
  setIsWhatsAppOpen: (open: boolean) => void;
  whatsAppTargetPatient: Patient | null;
  setWhatsAppTargetPatient: (patient: Patient | null) => void;
  openWhatsAppForPatient: (patient: Patient) => void;
}

const ClinicContext = createContext<ClinicContextType | undefined>(undefined);

export const ClinicProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  
  // Strict Master Owner verification (Exact email whitelist only)
  const OWNER_EMAILS = [
    'ikrammpvt@gmail.com',
    'ekramqureshi@gmail.com',
    'ekramqureshi2001@gmail.com'
  ];
  const userEmail = (user?.email || '').toLowerCase().trim();
  const rawClinicCode = (user?.clinicCode || '').toUpperCase().trim();
  const isMaster = OWNER_EMAILS.includes(userEmail);

  // Normalized multi-tenant clinic code: non-owners can NEVER access PEACE
  const activeClinicCode = isMaster
    ? 'PEACE'
    : ((rawClinicCode && rawClinicCode !== 'PEACE')
        ? rawClinicCode.replace(/[^A-Z0-9_-]/g, '')
        : (userEmail ? `DOC_${userEmail.split('@')[0].toUpperCase().slice(0, 10).replace(/[^A-Z0-9]/g, '')}` : 'GUEST'));

  const patientsStorageKey = `homoeo_tenant_${activeClinicCode}_patients`;
  const visitsStorageKey = `homoeo_tenant_${activeClinicCode}_visits`;
  const certsStorageKey = `homoeo_tenant_${activeClinicCode}_certificates`;

  const [patients, setPatients] = useState<Patient[]>(() => {
    try {
      const saved = localStorage.getItem(`homoeo_tenant_${activeClinicCode}_patients`);
      if (saved) {
        const parsed = JSON.parse(saved);
        const clean = sanitizeLoadedPatients(parsed);
        if (Array.isArray(parsed) && clean.length !== parsed.length) {
          localStorage.setItem(`homoeo_tenant_${activeClinicCode}_patients`, JSON.stringify(clean));
        }
        return clean;
      }
    } catch (e) {}
    return [];
  });

  const [visits, setVisits] = useState<OpdVisit[]>(() => {
    try {
      const saved = localStorage.getItem(`homoeo_tenant_${activeClinicCode}_visits`);
      if (saved) {
        const parsed = JSON.parse(saved);
        const clean = sanitizeLoadedVisits(parsed);
        if (Array.isArray(parsed) && clean.length !== parsed.length) {
          localStorage.setItem(`homoeo_tenant_${activeClinicCode}_visits`, JSON.stringify(clean));
        }
        return clean;
      }
    } catch (e) {}
    return [];
  });

  const [certificates, setCertificates] = useState<CertificateRecord[]>(() => {
    try {
      const saved = localStorage.getItem(`homoeo_tenant_${activeClinicCode}_certificates`);
      if (saved) {
        const parsed = JSON.parse(saved);
        const clean = sanitizeLoadedCerts(parsed);
        if (Array.isArray(parsed) && clean.length !== parsed.length) {
          localStorage.setItem(`homoeo_tenant_${activeClinicCode}_certificates`, JSON.stringify(clean));
        }
        return clean;
      }
    } catch (e) {}
    return [];
  });

  const [activeTab, setActiveTab] = useState<'opd' | 'patients' | 'casepaper' | 'repertory' | 'sheet' | 'masterdata'>('sheet');
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(() => patients[0]?.id || null);
  const [currentVisitId, setCurrentVisitId] = useState<string | null>(() => visits[0]?.id || null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isServerLoaded, setIsServerLoaded] = useState(false);
  
  const [isSheetModalOpen, setIsSheetModalOpen] = useState(false);
  const [isWhatsAppOpen, setIsWhatsAppOpen] = useState(false);
  const [whatsAppTargetPatient, setWhatsAppTargetPatient] = useState<Patient | null>(null);

  const openWhatsAppForPatient = (patient: Patient) => {
    setWhatsAppTargetPatient(patient);
    setIsWhatsAppOpen(true);
  };

  // Synchronous in-memory lookup cache to prevent race conditions during patient creation & immediate visit setup
  const patientsMapRef = useRef<Map<string, Patient>>(new Map());

  useEffect(() => {
    patients.forEach(p => {
      if (p.id) patientsMapRef.current.set(p.id, p);
      if (p.prn) patientsMapRef.current.set(p.prn, p);
    });
  }, [patients]);

  // Global event listener so any button across the app can open the Google Sheet modal
  useEffect(() => {
    const handleOpen = () => setIsSheetModalOpen(true);
    window.addEventListener('open-sheet-modal', handleOpen);
    return () => window.removeEventListener('open-sheet-modal', handleOpen);
  }, []);

  // Instant synchronous fallback link + asynchronous server verified link
  const [doctorSheetUrl, setDoctorSheetUrl] = useState<string | null>(() => {
    const defaultSpreadsheetId = '1XUp8f_kVSGiicFnIU3l5R4US4hPIbkfD2PvfM2828Pg';
    const email = (user?.email || '').toLowerCase().trim();
    const code = (user?.clinicCode || '').toUpperCase().trim();
    const isOwner = OWNER_EMAILS.includes(email);

    // Check clinic-specific saved custom sheet URL
    if (code && code !== 'PEACE' && !isOwner) {
      const savedCustomUrl = localStorage.getItem(`homoeo_sheet_url_${code}`);
      if (savedCustomUrl) return savedCustomUrl;
    }

    if (isOwner) {
      if (email === 'ikrammpvt@gmail.com') {
        return `https://docs.google.com/spreadsheets/d/${defaultSpreadsheetId}/edit#gid=213636910`;
      }
      return `https://docs.google.com/spreadsheets/d/${defaultSpreadsheetId}/edit#gid=2028674815`;
    }

    // External doctor: strictly null until they connect their own sheet
    return null;
  });

  // Track the clinic code we currently have authoritative data for to prevent save-before-load leaks
  const loadedClinicCodeRef = useRef<string>('');
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Fetch Doctor's dedicated Google Sheet direct link
  useEffect(() => {
    if (!user) {
      setDoctorSheetUrl(null);
      return;
    }
    const defaultSpreadsheetId = '1XUp8f_kVSGiicFnIU3l5R4US4hPIbkfD2PvfM2828Pg';
    const email = (user.email || '').toLowerCase().trim();
    const code = (user.clinicCode || '').toUpperCase().trim();
    const isOwner = OWNER_EMAILS.includes(email);

    if (isOwner) {
      if (email === 'ikrammpvt@gmail.com') {
        setDoctorSheetUrl(`https://docs.google.com/spreadsheets/d/${defaultSpreadsheetId}/edit#gid=213636910`);
      } else {
        setDoctorSheetUrl(`https://docs.google.com/spreadsheets/d/${defaultSpreadsheetId}/edit#gid=2028674815`);
      }
    } else {
      const savedCustomUrl = (code && code !== 'PEACE') ? localStorage.getItem(`homoeo_sheet_url_${code}`) : null;
      setDoctorSheetUrl(savedCustomUrl || null);
    }

    const docName = user.name || (user.email ? `Dr. ${user.email.split('@')[0]}` : 'Doctor');
    fetch(`/api/sheets/my-sheet?doctorName=${encodeURIComponent(docName)}&email=${encodeURIComponent(user.email || '')}&clinicCode=${encodeURIComponent(code)}`)
      .then(res => res.json())
      .then(data => {
        if (data?.success && data?.directUrl) {
          setDoctorSheetUrl(data.directUrl);
          if (code && code !== 'PEACE') {
            localStorage.setItem(`homoeo_sheet_url_${code}`, data.directUrl);
          }
        } else if (!isOwner) {
          setDoctorSheetUrl(null);
        }
      })
      .catch(err => console.warn('[ClinicContext] Could not fetch doctor sheet URL:', err));
  }, [user?.name, user?.email, user?.clinicCode]);

  // 1. Immediate Synchronous State Reset on Clinic Change or Logout
  useEffect(() => {
    // Invalidate loaded status and cancel pending autosaves immediately
    setIsServerLoaded(false);
    loadedClinicCodeRef.current = '';
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }

    // Purge in-memory state so previous doctor's data never leaks
    setPatients([]);
    setVisits([]);
    setCertificates([]);
    setSelectedPatientId(null);
    setCurrentVisitId(null);
  }, [activeClinicCode]);

  // 2. Global logout event handler
  useEffect(() => {
    const handleLogout = () => {
      setIsServerLoaded(false);
      loadedClinicCodeRef.current = '';
      if (autosaveTimerRef.current) {
        clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
      setPatients([]);
      setVisits([]);
      setCertificates([]);
      setSelectedPatientId(null);
      setCurrentVisitId(null);
    };
    window.addEventListener('clinic-logout', handleLogout);
    return () => window.removeEventListener('clinic-logout', handleLogout);
  }, []);

  // 3. Reactively hydrate when active clinic / user changes
  useEffect(() => {
    if (!activeClinicCode || activeClinicCode === 'GUEST') {
      setIsServerLoaded(false);
      loadedClinicCodeRef.current = '';
      setPatients([]);
      setVisits([]);
      setCertificates([]);
      setSelectedPatientId(null);
      setCurrentVisitId(null);
      return;
    }

    const currentTargetCode = activeClinicCode;
    setIsServerLoaded(false);
    loadedClinicCodeRef.current = '';

    // Instant local cache load for THIS SPECIFIC clinic code
    let localPatients: Patient[] = [];
    let localVisits: OpdVisit[] = [];
    let localCerts: CertificateRecord[] = [];

    try {
      const p = localStorage.getItem(patientsStorageKey);
      if (p) localPatients = sanitizeLoadedPatients(JSON.parse(p) || []);
      const v = localStorage.getItem(visitsStorageKey);
      if (v) localVisits = sanitizeLoadedVisits(JSON.parse(v) || []);
      const c = localStorage.getItem(certsStorageKey);
      if (c) localCerts = sanitizeLoadedCerts(JSON.parse(c) || []);

      localStorage.setItem(patientsStorageKey, JSON.stringify(localPatients));
      localStorage.setItem(visitsStorageKey, JSON.stringify(localVisits));
      localStorage.setItem(certsStorageKey, JSON.stringify(localCerts));
    } catch (e) {}

    if (localPatients.length > 0 || localVisits.length > 0) {
      setPatients(localPatients);
      setVisits(localVisits);
      setCertificates(localCerts);
      setSelectedPatientId(localPatients[0]?.id || null);
      setCurrentVisitId(localVisits[0]?.id || null);
    } else {
      setPatients([]);
      setVisits([]);
      setCertificates([]);
      setSelectedPatientId(null);
      setCurrentVisitId(null);
    }

    // Fetch authoritative latest server/cloud state for this specific clinic & email
    const headers: Record<string, string> = {
      'x-clinic-code': currentTargetCode,
      'x-user-email': user?.email || '',
    };
    if (user?.token) {
      headers['Authorization'] = `Bearer ${user.token}`;
    }

    fetch(`/api/clinic-data?clinicCode=${encodeURIComponent(currentTargetCode)}&email=${encodeURIComponent(user?.email || '')}`, {
      headers
    })
      .then(res => res.json())
      .then(result => {
        // Strict guard: verify user has not switched to another clinic while fetch was in flight
        if (result?.success && result?.data && activeClinicCode === currentTargetCode) {
          const serverData = result.data;
          const sPatients = sanitizeLoadedPatients(serverData.patients);
          const sVisits = sanitizeLoadedVisits(serverData.visits);
          const sCerts = sanitizeLoadedCerts(serverData.certificates);

          let finalPatients = sPatients;
          let finalVisits = sVisits;
          let finalCerts = sCerts;
          let needServerSync = false;

          // 1. Anti-Wipe Client-Side Hydration Shield for Patients
          if (sPatients && sPatients.length > 0) {
            finalPatients = sPatients;
            setPatients(sPatients);
            try {
              localStorage.setItem(patientsStorageKey, JSON.stringify(sPatients));
            } catch (e) {}
          } else {
            const cached = localStorage.getItem(patientsStorageKey);
            if (cached) {
              try {
                const localPatients = sanitizeLoadedPatients(JSON.parse(cached));
                if (localPatients.length > 0) {
                  console.log(`[Data Shield] Preserving ${localPatients.length} cached patients for clinic ${currentTargetCode} and syncing to server.`);
                  finalPatients = localPatients;
                  setPatients(localPatients);
                  needServerSync = true;
                }
              } catch (e) {}
            }
          }

          // 2. Anti-Wipe Client-Side Hydration Shield for Visits
          if (sVisits && sVisits.length > 0) {
            finalVisits = sVisits;
            setVisits(sVisits);
            try {
              localStorage.setItem(visitsStorageKey, JSON.stringify(sVisits));
            } catch (e) {}
          } else {
            const cached = localStorage.getItem(visitsStorageKey);
            if (cached) {
              try {
                const localVisits = sanitizeLoadedVisits(JSON.parse(cached));
                if (localVisits.length > 0) {
                  console.log(`[Data Shield] Preserving ${localVisits.length} cached visits for clinic ${currentTargetCode} and syncing to server.`);
                  finalVisits = localVisits;
                  setVisits(localVisits);
                  needServerSync = true;
                }
              } catch (e) {}
            }
          }

          // 3. Anti-Wipe Client-Side Hydration Shield for Certificates
          if (sCerts && sCerts.length > 0) {
            finalCerts = sCerts;
            setCertificates(sCerts);
            try {
              localStorage.setItem(certsStorageKey, JSON.stringify(sCerts));
            } catch (e) {}
          } else {
            const cached = localStorage.getItem(certsStorageKey);
            if (cached) {
              try {
                const localCerts = sanitizeLoadedCerts(JSON.parse(cached));
                if (localCerts.length > 0) {
                  console.log(`[Data Shield] Preserving ${localCerts.length} cached certificates for clinic ${currentTargetCode} and syncing to server.`);
                  finalCerts = localCerts;
                  setCertificates(localCerts);
                  needServerSync = true;
                }
              } catch (e) {}
            }
          }

          setSelectedPatientId(prev => (finalPatients.some((p: Patient) => p.id === prev) ? prev : (finalPatients[0]?.id || null)));
          setCurrentVisitId(prev => (finalVisits.some((v: OpdVisit) => v.id === prev) ? prev : (finalVisits[0]?.id || null)));

          if (needServerSync) {
            const syncHeaders: Record<string, string> = {
              'Content-Type': 'application/json',
              'x-clinic-code': currentTargetCode,
              'x-user-email': user?.email || '',
              ...(user?.token ? { 'Authorization': `Bearer ${user.token}` } : {})
            };
            fetch(`/api/clinic-data?clinicCode=${encodeURIComponent(currentTargetCode)}&email=${encodeURIComponent(user?.email || '')}`, {
              method: 'POST',
              headers: syncHeaders,
              body: JSON.stringify({
                clinicCode: currentTargetCode,
                email: user?.email || '',
                patients: finalPatients,
                visits: finalVisits,
                certificates: finalCerts
              })
            }).catch(e => console.warn(`[ClinicContext] Auto-sync cached data back to server failed:`, e));
          }

          // Authoritative load complete: ONLY now unlock autosave!
          loadedClinicCodeRef.current = currentTargetCode;
          setIsServerLoaded(true);
        }
      })
      .catch(err => {
        console.warn(`[ClinicContext] Cloud hydration for ${currentTargetCode} skipped:`, err);
        if (activeClinicCode === currentTargetCode) {
          loadedClinicCodeRef.current = currentTargetCode;
          setIsServerLoaded(true);
        }
      });
  }, [activeClinicCode, user?.email, patientsStorageKey, visitsStorageKey, certsStorageKey]);

  // 4. Strict Autosave Guard (blocks saving when switching accounts, unverified state, or guest)
  useEffect(() => {
    // CRITICAL: Block autosave until server data has strictly loaded for THIS SPECIFIC clinic!
    if (
      !isServerLoaded || 
      loadedClinicCodeRef.current !== activeClinicCode || 
      !activeClinicCode || 
      activeClinicCode === 'GUEST'
    ) {
      return;
    }

    // Safety shield: Never overwrite local storage or server with empty arrays if cached data exists
    if (patients.length === 0) {
      const cached = localStorage.getItem(patientsStorageKey);
      if (cached) {
        try {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) {
            console.warn(`[ClinicContext] Autosave blocked: attempted to wipe ${parsed.length} cached patients with empty state.`);
            return;
          }
        } catch (e) {}
      }
    }

    localStorage.setItem(patientsStorageKey, JSON.stringify(patients));
    localStorage.setItem(visitsStorageKey, JSON.stringify(visits));
    localStorage.setItem(certsStorageKey, JSON.stringify(certificates));

    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
    }

    autosaveTimerRef.current = setTimeout(() => {
      // Re-verify guards inside timer callback to prevent post-delay race condition
      if (
        loadedClinicCodeRef.current !== activeClinicCode || 
        !activeClinicCode || 
        activeClinicCode === 'GUEST'
      ) {
        return;
      }

      const headers: Record<string, string> = { 
        'Content-Type': 'application/json',
        'x-clinic-code': activeClinicCode,
        'x-user-email': user?.email || ''
      };
      if (user?.token) {
        headers['Authorization'] = `Bearer ${user.token}`;
      }

      fetch(`/api/clinic-data?clinicCode=${encodeURIComponent(activeClinicCode)}&email=${encodeURIComponent(user?.email || '')}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ 
          clinicCode: activeClinicCode,
          email: user?.email || '',
          patients, 
          visits, 
          certificates 
        })
      }).catch(e => console.warn(`[ClinicContext] Auto-save for ${activeClinicCode} skipped:`, e));
    }, 1500);

    return () => {
      if (autosaveTimerRef.current) {
        clearTimeout(autosaveTimerRef.current);
      }
    };
  }, [patients, visits, certificates, activeClinicCode, patientsStorageKey, visitsStorageKey, certsStorageKey, user?.token, user?.email, isServerLoaded]);

  // Helper to record medical audit trail
  const logClinicalEvent = async (action: string, details: string, prn?: string, patientName?: string) => {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (user?.token) headers['Authorization'] = `Bearer ${user.token}`;

      await fetch('/api/audit-logs', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          actorName: user?.name || 'Attending Staff',
          role: user?.role || 'receptionist',
          clinicCode: activeClinicCode,
          action,
          details,
          prn,
          patientName,
          severity: 'info',
        }),
      });
    } catch {}
  };

  const currentVisit = visits.find(v => v.id === currentVisitId) || visits[0];
  const selectedPatient = patients.find(p => p.id === (currentVisit?.patientId || selectedPatientId)) || patients[0];

  const generateNextPrn = () => {
    let max = 0;
    // Scan all existing patients and visits for highest numeric PRN
    const allRecords = [...patients, ...visits];
    for (const r of allRecords) {
      if (!r.prn) continue;
      // Extract numeric sequence (e.g., '0005', '0005/2026', 'PRN-0005')
      const match = r.prn.match(/(\d+)(?!.*\d)/);
      if (match) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num) && num > max) {
          max = num;
        }
      }
    }
    let nextNum = max + 1;
    // Strictly verify that candidate PRN is never taken by any existing patient
    let candidate = String(nextNum).padStart(4, '0');
    while (patients.some(p => p.prn && p.prn.trim().toLowerCase() === candidate.toLowerCase())) {
      nextNum++;
      candidate = String(nextNum).padStart(4, '0');
    }
    return candidate;
  };

  const fetchNextPrnFromServer = async (): Promise<string> => {
    try {
      const headers: Record<string, string> = {};
      if (user?.token) headers['Authorization'] = `Bearer ${user.token}`;
      const res = await fetch(`/api/patients/next-prn?clinicCode=${encodeURIComponent(activeClinicCode)}`, { headers });
      const data = await res.json();
      if (data.success && data.nextPrn) {
        return data.nextPrn;
      }
    } catch (e) {
      console.warn('[ClinicContext] Failed to fetch server PRN, falling back to local sequence:', e);
    }
    return generateNextPrn();
  };

  const generateNextOpdNo = () => {
    const count = visits.length + 1;
    return `${activeClinicCode}-OPD-${String(count).padStart(3, '0')}`;
  };

  const addPatient = (patientData: Omit<Patient, 'id'>): Patient => {
    const newId = `pat-${Date.now()}`;
    let newPrn = patientData.prn?.trim() || '';
    
    // Strict uniqueness: if PRN is empty or already taken by another patient, generate next available
    const isTaken = (testPrn: string) => 
      patients.some(p => p.prn && p.prn.trim().toLowerCase() === testPrn.toLowerCase());
      
    if (!newPrn || isTaken(newPrn)) {
      newPrn = generateNextPrn();
    }

    const newPatient: Patient = {
      ...patientData,
      id: newId,
      prn: newPrn,
      clinicCode: activeClinicCode,
      clinicId: user?.clinicId || `clinic-${activeClinicCode.toLowerCase()}`,
    };

    // Synchronously cache in ref to prevent asynchronous state update race conditions
    patientsMapRef.current.set(newId, newPatient);
    if (newPrn) {
      patientsMapRef.current.set(newPrn, newPatient);
    }

    setPatients(prev => [newPatient, ...prev]);
    setSelectedPatientId(newId);

    const cleanFullName = [newPatient.title, newPatient.firstName, newPatient.middleName, newPatient.surname]
      .filter(Boolean)
      .map(s => String(s).trim())
      .filter(Boolean)
      .join(' ');

    logClinicalEvent(
      'PATIENT_REGISTERED',
      `New patient registered with Form22. Assigned PRN ${newPrn} (${cleanFullName}).`,
      newPrn,
      cleanFullName
    );

    // Auto-sync to personal Google Sheet CRM
    const fullAddress = [newPatient.houseNo, newPatient.streetBuilding, newPatient.villageArea, newPatient.city, newPatient.state]
      .filter(Boolean)
      .map(s => String(s).trim())
      .filter(Boolean)
      .join(', ') || newPatient.address || '-';

    pushEventToGoogleSheet('patient', {
      registeredDate: `${newPatient.registeredDate || new Date().toISOString().split('T')[0]} ${newPatient.registeredTime || ''}`.trim(),
      visitType: 'New Client',
      isNewClient: true,
      visitNo: 1,
      prn: newPrn,
      fullName: cleanFullName,
      patientName: cleanFullName,
      age: newPatient.age || '-',
      gender: newPatient.gender || '-',
      phone: newPatient.phone || '-',
      city: newPatient.city || '-',
      address: fullAddress,
      bloodGroup: newPatient.bloodGroup || '-',
      occupation: newPatient.occupation || '-',
      maritalStatus: newPatient.maritalStatus || '-',
      refBy: newPatient.refByDoctor || 'Self Registration'
    });

    // 1. Automated New Patient Welcome WhatsApp Message
    if (newPatient.phone && newPatient.phone.replace(/[^0-9]/g, '').length >= 10) {
      sendPatientWelcome({
        clinicCode: activeClinicCode,
        patient: newPatient,
        doctorName: user?.doctorName || user?.name,
        clinicName: user?.clinicName,
        token: user?.token
      }).catch(err => console.warn('[WhatsApp Auto-Welcome Notice]:', err.message));
    }

    // Atomic server upsert
    try {
      const authHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      if (user?.token) authHeaders['Authorization'] = `Bearer ${user.token}`;
      fetch('/api/patients/upsert', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(newPatient)
      }).catch(err => console.warn('[ClinicContext] Atomic patient creation warning:', err.message));
    } catch {}

    return newPatient;
  };

  const updatePatient = (id: string, updates: Partial<Patient>) => {
    let updatedPatient: Patient | undefined;
    setPatients(prev => {
      const next = prev.map(p => {
        if (p.id === id) {
          updatedPatient = { ...p, ...updates };
          return updatedPatient;
        }
        return p;
      });
      return next;
    });
    // If PRN or basic patient details were updated, keep all patient visits matched
    if (updates.prn) {
      setVisits(prev => prev.map(v => (v.patientId === id ? { ...v, prn: updates.prn! } : v)));
    }

    // Atomic server upsert
    if (updatedPatient) {
      try {
        const authHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
        if (user?.token) authHeaders['Authorization'] = `Bearer ${user.token}`;
        fetch('/api/patients/upsert', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify(updatedPatient)
        }).catch(err => console.warn('[ClinicContext] Atomic patient update warning:', err.message));
      } catch {}
    }
  };

  const findPatientByPrn = (prn: string) => {
    return patients.find(p => p.prn.trim().toLowerCase() === prn.trim().toLowerCase());
  };

  const createOpdVisit = (patientId: string, isNewPatient = false, initialVitals?: Partial<Vitals>, fallbackPatient?: Patient): OpdVisit => {
    const patient = patients.find(p => p.id === patientId) || fallbackPatient || patientsMapRef.current.get(patientId);
    const existingVisits = visits.filter(v => v.patientId === patientId);
    const newVisitId = `visit-${Date.now()}`;
    const now = new Date();
    const dateStr = now.toISOString().split('T')[0];
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });

    const newVisit: OpdVisit = {
      id: newVisitId,
      opdNo: generateNextOpdNo(),
      patientId,
      prn: patient?.prn || fallbackPatient?.prn || '',
      clinicCode: activeClinicCode,
      clinicId: user?.clinicId || `clinic-${activeClinicCode.toLowerCase()}`,
      visitNo: existingVisits.length + 1,
      date: dateStr,
      time: timeStr,
      status: 'Waiting',
      isNewPatient,
      vitals: {
        heightCm: '',
        weightKg: '',
        bmi: '',
        pulseBpm: '',
        bpSys: '',
        bpDia: '',
        rrBpm: '',
        spo2Pct: '',
        bslR: '',
        caseBeforeTaking: '',
        patientBehavior: '',
        consent: true,
        opdCasePaper: true,
        video: false,
        refBy: patient?.refByDoctor || 'SELF',
        refTo: patient?.refToDoctor || 'SELF',
        ...(initialVitals || {}),
      },
      symptoms: [],
      caseHistory: {
        caseTakingMode: 'R',
        chiefComplaints: '',
        associatedComplaints: '',
        ongoingMedicine: '',
        familyHistory: '',
        sexualAndSurgicalHistory: '',
        diseaseHistoryAndPattern: '',
        turningAndTriggeringPoints: '',
        investigationDietAdvised: '',
        medicinePrescribedNotes: '',
        rubricAndGesture: '',
        remediesAndReviewCase: '',
        summaryOfTheCase: '',
        feesSpecialInstructionSos: '',
        afterCaseTaking: '',
        instructionsToFollow: '',
      },
      physicalGenerals: {
        appetite: '',
        thirst: '',
        craving: '',
        aversion: '',
        urine: '',
        stool: '',
        perspiration: '',
        sleep: '',
        dream: '',
        sex: '',
      },
      mindLanguages: {
        howAndWhy: '',
        listening: '',
        speaking: '',
        understanding: '',
        watching: '',
        analysis: '',
        smell: '',
        taste: '',
        feeling: '',
      },
      functionalMatrix: {
        familyHistory: '',
        triggeringEvents: '',
        mediators: '',
        assimilation: '',
        defenseRepair: '',
        structuralIntegrity: '',
        mentalEmotionalSpiritual: '',
        energyMitochondria: '',
        communicationHormone: '',
        transportCvs: '',
        biotransformationDetox: '',
        sleep: '',
        exercise: '',
        diet: '',
        stress: '',
        relationships: '',
        timeline: [],
      },
      prescriptions: [],
      prescriptionLanguage: 'English',
      followUpDate: '',
      doctorNotes: '',
      feesCharged: 500,
    };

    setVisits(prev => [newVisit, ...prev]);
    setCurrentVisitId(newVisitId);
    setSelectedPatientId(patientId);

    // Atomic server upsert
    try {
      const authHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      if (user?.token) authHeaders['Authorization'] = `Bearer ${user.token}`;
      fetch('/api/visits/upsert', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(newVisit)
      }).catch(err => console.warn('[ClinicContext] Atomic visit creation warning:', err.message));
    } catch {}

    return newVisit;
  };

  const updateVisit = (visitId: string, updates: Partial<OpdVisit>) => {
    let updatedVisit: OpdVisit | undefined;
    setVisits(prev => prev.map(v => {
      if (v.id === visitId) {
        updatedVisit = { ...v, ...updates };
        return updatedVisit;
      }
      return v;
    }));

    // Atomic server upsert
    if (updatedVisit) {
      try {
        const authHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
        if (user?.token) authHeaders['Authorization'] = `Bearer ${user.token}`;
        fetch('/api/visits/upsert', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify(updatedVisit)
        }).catch(err => console.warn('[ClinicContext] Atomic visit update warning:', err.message));
      } catch {}
    }
  };

  const updateCurrentVisit = (updates: Partial<OpdVisit>) => {
    if (!currentVisitId) return;
    updateVisit(currentVisitId, updates);
  };

  const updateCurrentVisitVitals = (vitals: Partial<OpdVisit['vitals']>) => {
    if (!currentVisit) return;
    updateCurrentVisit({
      vitals: { ...currentVisit.vitals, ...vitals },
    });
    if (vitals.bpSys || vitals.bpDia || vitals.pulseBpm || vitals.weightKg) {
      logClinicalEvent(
        'VITALS_RECORDED',
        `Recorded OPD vitals for PRN ${currentVisit.prn}: BP ${vitals.bpSys || currentVisit.vitals.bpSys || '120'}/${vitals.bpDia || currentVisit.vitals.bpDia || '80'} mmHg, Pulse ${vitals.pulseBpm || currentVisit.vitals.pulseBpm || '72'} bpm, Wt ${vitals.weightKg || currentVisit.vitals.weightKg || '65'} kg.`,
        currentVisit.prn
      );
    }
  };

  const updateCurrentVisitCaseHistory = (history: Partial<OpdVisit['caseHistory']>) => {
    if (!currentVisit) return;
    updateCurrentVisit({
      caseHistory: { ...currentVisit.caseHistory, ...history },
    });
  };

  const updateCurrentVisitGenerals = (generals: Partial<OpdVisit['physicalGenerals']>) => {
    if (!currentVisit) return;
    updateCurrentVisit({
      physicalGenerals: { ...currentVisit.physicalGenerals, ...generals },
    });
  };

  const updateCurrentVisitMind = (mind: Partial<OpdVisit['mindLanguages']>) => {
    if (!currentVisit) return;
    updateCurrentVisit({
      mindLanguages: { ...currentVisit.mindLanguages, ...mind },
    });
  };

  const updateCurrentVisitMatrix = (matrix: Partial<OpdVisit['functionalMatrix']>) => {
    if (!currentVisit) return;
    updateCurrentVisit({
      functionalMatrix: { ...currentVisit.functionalMatrix, ...matrix },
    });
  };

  const addSymptom = (symptom: Omit<SymptomEntry, 'id' | 'timestamp'>) => {
    if (!currentVisit) return;
    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
    const newEntry: SymptomEntry = {
      ...symptom,
      id: `sym-${Date.now()}`,
      timestamp: timeStr,
    };
    const updated = [...currentVisit.symptoms, newEntry];
    
    // Also append to Chief Complaints text area if appropriate
    let newComplaintsText = currentVisit.caseHistory.chiefComplaints;
    const formatted = `• [${symptom.location || 'General'}]: ${symptom.sensation || ''} (Mod: ${symptom.modalities || 'None'}; Concom: ${symptom.concomitant || 'None'})\n`;
    newComplaintsText = (newComplaintsText ? newComplaintsText + '\n' : '') + formatted;

    updateCurrentVisit({
      symptoms: updated,
      caseHistory: {
        ...currentVisit.caseHistory,
        chiefComplaints: newComplaintsText,
      },
    });
  };

  const deleteSymptom = (id: string) => {
    if (!currentVisit) return;
    updateCurrentVisit({
      symptoms: currentVisit.symptoms.filter(s => s.id !== id),
    });
  };

  const addPrescription = (item: Omit<PrescriptionItem, 'id'>) => {
    if (!currentVisit) return;
    const newRx: PrescriptionItem = {
      ...item,
      id: `rx-${Date.now()}`,
    };
    updateCurrentVisit({
      prescriptions: [...currentVisit.prescriptions, newRx],
    });

    logClinicalEvent(
      'PRESCRIPTION_MODIFIED',
      `Prescribed ${item.medicineName} ${item.potency} (${item.prescription || 'Standard dose'}).`,
      currentVisit.prn
    );
  };

  const deletePrescription = (id: string) => {
    if (!currentVisit) return;
    updateCurrentVisit({
      prescriptions: currentVisit.prescriptions.filter(rx => rx.id !== id),
    });
  };

  const addCertificate = (cert: Omit<CertificateRecord, 'id'>): CertificateRecord => {
    const newCert: CertificateRecord = {
      ...cert,
      id: `cert-${Date.now()}`,
    };
    setCertificates(prev => [newCert, ...prev]);
    return newCert;
  };

  // Stats computation (Scoped strictly to active clinic)
  const visitedCount = visits.filter(v => v.status === 'Completed' || v.status === 'In Consultation').length;
  const pendingCount = visits.filter(v => v.status === 'Waiting').length;
  const newPatientsCount = visits.filter(v => v.isNewPatient).length;
  const followUpCount = visits.filter(v => !v.isNewPatient).length;

  const stats = {
    totalPatients: visits.length || patients.length,
    visitedPatients: visitedCount,
    pendingPatients: pendingCount,
    newPatients: newPatientsCount,
    followUpPatients: followUpCount,
  };

  return (
    <ClinicContext.Provider
      value={{
        patients,
        visits,
        certificates,
        activeTab,
        setActiveTab,
        selectedPatientId,
        setSelectedPatientId,
        currentVisitId,
        setCurrentVisitId,
        searchQuery,
        setSearchQuery,
        addPatient,
        updatePatient,
        findPatientByPrn,
        createOpdVisit,
        updateVisit,
        updateCurrentVisit,
        updateCurrentVisitVitals,
        updateCurrentVisitCaseHistory,
        updateCurrentVisitGenerals,
        updateCurrentVisitMind,
        updateCurrentVisitMatrix,
        addSymptom,
        deleteSymptom,
        addPrescription,
        deletePrescription,
        addCertificate,
        generateNextPrn,
        fetchNextPrnFromServer,
        generateNextOpdNo,
        currentVisit,
        selectedPatient,
        stats,
        isServerLoaded,
        doctorSheetUrl,
        setDoctorSheetUrl,
        isSheetModalOpen,
        setIsSheetModalOpen,
        isWhatsAppOpen,
        setIsWhatsAppOpen,
        whatsAppTargetPatient,
        setWhatsAppTargetPatient,
        openWhatsAppForPatient,
      }}
    >
      {children}
    </ClinicContext.Provider>
  );
};

export const useClinic = () => {
  const context = useContext(ClinicContext);
  if (!context) {
    throw new Error('useClinic must be used within a ClinicProvider');
  }
  return context;
};
