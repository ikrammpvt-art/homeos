import { clinicDate } from '../services/clinicDate';
import { apiFetch } from '../services/apiClient';
import React, { createContext, useContext, useState, useEffect, ReactNode, useRef } from 'react';
import { ClinicRecords, emptyRecords, changedRecords, rebaseRecords, loadClinicRecords, saveClinicRecords } from '../services/clinicDataClient';
import { Patient, OpdVisit, CertificateRecord, SymptomEntry, PrescriptionItem, Vitals } from '../types';
import { useAuth } from './AuthContext';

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
  saveError: string | null;
  retrySave: () => void;
  reloadSavedRecords: () => void;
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
  const isMaster = user?.role === 'doctor' && OWNER_EMAILS.includes(userEmail);

  // Normalized multi-tenant clinic code: non-owners can NEVER access PEACE
  const activeClinicCode = isMaster
    ? 'PEACE'
    : ((rawClinicCode && (rawClinicCode !== 'PEACE' || user?.role === 'receptionist'))
        ? rawClinicCode.replace(/[^A-Z0-9_-]/g, '')
        : (userEmail ? `DOC_${userEmail.split('@')[0].toUpperCase().slice(0, 10).replace(/[^A-Z0-9]/g, '')}` : 'GUEST'));

  const patientsStorageKey = `homoeo_tenant_${activeClinicCode}_patients`;
  const visitsStorageKey = `homoeo_tenant_${activeClinicCode}_visits`;
  const certsStorageKey = `homoeo_tenant_${activeClinicCode}_certificates`;
  const pendingStorageKey = `homoeo_pending_${activeClinicCode}_${user?.role || 'guest'}_${user?.email || user?.name || ''}`;

  const [patients, setPatients] = useState<Patient[]>([]);
  const [visits, setVisits] = useState<OpdVisit[]>([]);
  const [certificates, setCertificates] = useState<CertificateRecord[]>([]);

  const [activeTab, setActiveTab] = useState<'opd' | 'patients' | 'casepaper' | 'repertory' | 'sheet' | 'masterdata'>('sheet');
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(() => patients[0]?.id || null);
  const [currentVisitId, setCurrentVisitId] = useState<string | null>(() => visits[0]?.id || null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isServerLoaded, setIsServerLoaded] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveAttempt, setSaveAttempt] = useState(0);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const serverSnapshotRef = useRef<ClinicRecords>(emptyRecords());
  const recordsRef = useRef<ClinicRecords>({ patients, visits, certificates });
  recordsRef.current = { patients, visits, certificates };
  const savingRef = useRef(false);
  const loadGenerationRef = useRef(0);
  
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
    patientsMapRef.current.clear();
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
    const isOwner = user?.role === 'doctor' && OWNER_EMAILS.includes(email);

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

  // Fetch Doctor's dedicated Google Sheet direct link
  useEffect(() => {
    if (!user || user.role !== 'doctor') {
      setDoctorSheetUrl(null);
      return;
    }
    const defaultSpreadsheetId = '1XUp8f_kVSGiicFnIU3l5R4US4hPIbkfD2PvfM2828Pg';
    const email = (user.email || '').toLowerCase().trim();
    const code = (user.clinicCode || '').toUpperCase().trim();
    const isOwner = user?.role === 'doctor' && OWNER_EMAILS.includes(email);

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

    const controller = new AbortController();
    const docName = user.name || (user.email ? `Dr. ${user.email.split('@')[0]}` : 'Doctor');
    apiFetch(`/api/sheets/my-sheet?doctorName=${encodeURIComponent(docName)}&email=${encodeURIComponent(user.email || '')}&clinicCode=${encodeURIComponent(code)}`, { signal: controller.signal })
      .then(res => res.json())
      .then(data => {
        if (controller.signal.aborted) return;
        if (data?.success && data?.directUrl) {
          setDoctorSheetUrl(data.directUrl);
          if (code && code !== 'PEACE') {
            localStorage.setItem(`homoeo_sheet_url_${code}`, data.directUrl);
          }
        } else if (!isOwner) {
          setDoctorSheetUrl(null);
        }
      })
      .catch(err => { if (!controller.signal.aborted) console.warn('[ClinicContext] Could not fetch doctor sheet URL:', err); });
    return () => controller.abort();
  }, [user?.name, user?.email, user?.clinicCode, user?.token]);

  useEffect(() => {
    const generation = ++loadGenerationRef.current;
    const controller = new AbortController();
    loadedClinicCodeRef.current = '';
    serverSnapshotRef.current = emptyRecords();
    savingRef.current = false;
    setIsServerLoaded(false);
    setSaveError(null);
    setPatients([]);
    setVisits([]);
    setCertificates([]);
    setSelectedPatientId(null);
    setCurrentVisitId(null);
    patientsMapRef.current.clear();
    if (!user?.token || !activeClinicCode || activeClinicCode === 'GUEST') return;

    loadClinicRecords(activeClinicCode, user.token, controller.signal).then(data => {
      if (controller.signal.aborted || generation !== loadGenerationRef.current) return;
      const records = { patients: sanitizeLoadedPatients(data.patients), visits: sanitizeLoadedVisits(data.visits),
        certificates: sanitizeLoadedCerts(data.certificates) };
      let restored = records;
      try {
        const pending = JSON.parse(localStorage.getItem(pendingStorageKey) || 'null');
        const changes = pending && changedRecords(pending.current, pending.base);
        if (changes && (changes.patients.length || changes.visits.length || changes.certificates.length)) {
          restored = rebaseRecords(pending.current, pending.base, records);
          serverSnapshotRef.current = pending.base;
          for (const key of ['patients', 'visits', 'certificates'] as const) {
            const ids = new Set(serverSnapshotRef.current[key].map(item => item.id));
            (serverSnapshotRef.current[key] as any[]).push(...records[key].filter(item => !ids.has(item.id)));
          }
        } else serverSnapshotRef.current = structuredClone(records);
      } catch { serverSnapshotRef.current = structuredClone(records); }
      setPatients(restored.patients);
      setVisits(restored.visits);
      setCertificates(restored.certificates);
      setSelectedPatientId(records.patients[0]?.id || null);
      setCurrentVisitId(records.visits[0]?.id || null);
      loadedClinicCodeRef.current = activeClinicCode;
      setIsServerLoaded(true);
    }).catch(err => {
      if (!controller.signal.aborted) setSaveError(err.message);
    });
    return () => { controller.abort(); loadGenerationRef.current++; };
  }, [activeClinicCode, user?.token, loadAttempt]);

  useEffect(() => {
    if (!isServerLoaded || loadedClinicCodeRef.current !== activeClinicCode || !user?.token) return;
    const current = { patients, visits, certificates };
    try {
      localStorage.setItem(pendingStorageKey, JSON.stringify({ current, base: serverSnapshotRef.current }));
      localStorage.setItem(patientsStorageKey, JSON.stringify(patients));
      localStorage.setItem(visitsStorageKey, JSON.stringify(visits));
      localStorage.setItem(certsStorageKey, JSON.stringify(certificates));
    } catch (err) { console.warn('Local cache is unavailable:', err); }
    if (saveError) return;
    const changes = changedRecords(current, serverSnapshotRef.current);
    if (!changes.patients.length && !changes.visits.length && !changes.certificates.length) return;
    const generation = loadGenerationRef.current;
    const timer = setTimeout(async () => {
      if (savingRef.current || generation !== loadGenerationRef.current) return;
      savingRef.current = true;
      const submitted = structuredClone(recordsRef.current);
      try {
        const saved = await saveClinicRecords(activeClinicCode, user.token!, submitted, serverSnapshotRef.current);
        if (generation !== loadGenerationRef.current) return;
        const rebased = rebaseRecords(recordsRef.current, submitted, saved);
        serverSnapshotRef.current = structuredClone(saved);
        setPatients(rebased.patients);
        setVisits(rebased.visits);
        setCertificates(rebased.certificates);
        setSaveError(null);
      } catch (err) {
        if (generation === loadGenerationRef.current) setSaveError(err instanceof Error ? err.message : 'Unable to save records.');
      } finally {
        if (generation === loadGenerationRef.current) {
          savingRef.current = false;
          setSaveAttempt(prev => prev + 1);
        }
      }
    }, 1500);
    return () => clearTimeout(timer);
  }, [patients, visits, certificates, activeClinicCode, user?.token, isServerLoaded, saveAttempt, saveError]);

  // Helper to record medical audit trail
  const logClinicalEvent = async (action: string, details: string, prn?: string, patientName?: string) => {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (user?.token) headers['Authorization'] = `Bearer ${user.token}`;

      await apiFetch('/api/audit-logs', {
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
      const res = await apiFetch(`/api/patients/next-prn?clinicCode=${encodeURIComponent(activeClinicCode)}`, { headers });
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
    const newId = `pat-${crypto.randomUUID()}`;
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


  };

  const findPatientByPrn = (prn: string) => {
    return patients.find(p => p.prn.trim().toLowerCase() === prn.trim().toLowerCase());
  };

  const createOpdVisit = (patientId: string, isNewPatient = false, initialVitals?: Partial<Vitals>, fallbackPatient?: Patient): OpdVisit => {
    const patient = patients.find(p => p.id === patientId) || fallbackPatient || patientsMapRef.current.get(patientId);
    const existingVisits = visits.filter(v => v.patientId === patientId);
    const newVisitId = `visit-${crypto.randomUUID()}`;
    const now = new Date();
    const dateStr = clinicDate(now);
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
    let updatedVisit: OpdVisit | undefined;
    setVisits(prev => prev.map(v => {
      if (v.id === visitId) {
        updatedVisit = { ...v, ...updates };
        return updatedVisit;
      }
      return v;
    }));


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
      id: `cert-${crypto.randomUUID()}`,
      clinicCode: activeClinicCode,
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
        saveError,
        retrySave: () => { setSaveError(null); setSaveAttempt(prev => prev + 1); },
        reloadSavedRecords: () => {
          const draft = JSON.stringify(recordsRef.current, null, 2);
          const url = URL.createObjectURL(new Blob([draft], { type: 'application/json' }));
          const link = document.createElement('a');
          link.href = url;
          link.download = `${activeClinicCode}-unsaved-edits.json`;
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          localStorage.removeItem(pendingStorageKey);
          setLoadAttempt(prev => prev + 1);
        },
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
