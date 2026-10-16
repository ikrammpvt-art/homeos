import React, { createContext, useContext, useState, useEffect, ReactNode, useRef } from 'react';
import { Patient, OpdVisit, CertificateRecord, SymptomEntry, PrescriptionItem, Vitals } from '../types';
import { useAuth } from './AuthContext';
import { pushEventToGoogleSheet } from '../services/googleSheetsSyncService';
import { sendPatientWelcome } from '../services/whatsappService';
import { apiFetch } from '../services/apiClient';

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
  
  // The clinic comes from the signed-in user's database membership, never from an email list.
  const rawClinicCode = (user?.clinicCode || '').toUpperCase().trim();
  const activeClinicCode = rawClinicCode.replace(/[^A-Z0-9_-]/g, '') || 'GUEST';
  // Platform admins (confirmed by the server) may see the master sheet link.
  const isMasterSheetUser = Boolean(user?.isPlatformAdmin);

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
    const code = (user?.clinicCode || '').toUpperCase().trim();
    const isOwner = isMasterSheetUser;

    // Check clinic-specific saved custom sheet URL
    if (code && code !== 'PEACE' && !isOwner) {
      const savedCustomUrl = localStorage.getItem(`homoeo_sheet_url_${code}`);
      if (savedCustomUrl) return savedCustomUrl;
    }

    if (isOwner) {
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
    const code = (user.clinicCode || '').toUpperCase().trim();
    const isOwner = isMasterSheetUser;

    if (isOwner) {
      setDoctorSheetUrl(`https://docs.google.com/spreadsheets/d/${defaultSpreadsheetId}/edit#gid=2028674815`);
    } else {
      const savedCustomUrl = (code && code !== 'PEACE') ? localStorage.getItem(`homoeo_sheet_url_${code}`) : null;
      setDoctorSheetUrl(savedCustomUrl || null);
    }

    const docName = user.name || (user.email ? `Dr. ${user.email.split('@')[0]}` : 'Doctor');
    apiFetch(`/api/sheets/my-sheet?doctorName=${encodeURIComponent(docName)}&email=${encodeURIComponent(user.email || '')}&clinicCode=${encodeURIComponent(code)}`)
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
  }, [user?.name, user?.email, user?.clinicCode, user?.isPlatformAdmin]);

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

    // TODO (chunk 7): load patients and visits from Supabase here. The old /api/clinic-data route
    // was removed in chunk 5, so for now each clinic's data lives only in this browser (localStorage).
    loadedClinicCodeRef.current = currentTargetCode;
    setIsServerLoaded(true);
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

      // TODO (chunk 7): write changed rows to Supabase here (the old whole-dataset POST was removed).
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
      await apiFetch('/api/audit-logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, details, severity: 'info' }),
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

    return newPatient;
  };

  const updatePatient = (id: string, updates: Partial<Patient>) => {
    setPatients(prev => prev.map(p => (p.id === id ? { ...p, ...updates } : p)));
    // If PRN or basic patient details were updated, keep all patient visits matched
    if (updates.prn) {
      setVisits(prev => prev.map(v => (v.patientId === id ? { ...v, prn: updates.prn! } : v)));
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
    return newVisit;
  };

  const updateVisit = (visitId: string, updates: Partial<OpdVisit>) => {
    setVisits(prev => prev.map(v => (v.id === visitId ? { ...v, ...updates } : v)));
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
