import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { Patient, OpdVisit, CertificateRecord, SymptomEntry, PrescriptionItem } from '../types';
import { INITIAL_PATIENTS, INITIAL_VISITS, INITIAL_CERTIFICATES } from '../data/mockData';
import { useAuth } from './AuthContext';

interface ClinicContextType {
  patients: Patient[];
  visits: OpdVisit[];
  certificates: CertificateRecord[];
  activeTab: 'opd' | 'patients' | 'casepaper' | 'repertory' | 'sheet';
  setActiveTab: (tab: 'opd' | 'patients' | 'casepaper' | 'repertory' | 'sheet') => void;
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
  
  createOpdVisit: (patientId: string, isNewPatient?: boolean) => OpdVisit;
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
}

const ClinicContext = createContext<ClinicContextType | undefined>(undefined);

export const ClinicProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [patients, setPatients] = useState<Patient[]>(() => {
    try {
      const saved = localStorage.getItem('homoeo_patients');
      return saved ? JSON.parse(saved) : INITIAL_PATIENTS;
    } catch (e) {
      console.warn('Corrupted homoeo_patients in localStorage, resetting to initial', e);
      return INITIAL_PATIENTS;
    }
  });

  const [visits, setVisits] = useState<OpdVisit[]>(() => {
    const saved = localStorage.getItem('homoeo_visits');
    if (!saved) return INITIAL_VISITS;
    try {
      const parsed: OpdVisit[] = JSON.parse(saved);
      const existingIds = new Set(parsed.map(v => v.id));
      const missing = INITIAL_VISITS.filter(v => !existingIds.has(v.id));
      const updatedList = parsed.map(v => {
        if (v.id === 'visit-001' && (!v.functionalMatrix?.timeline || v.functionalMatrix.timeline.length < 6)) {
          const initV1 = INITIAL_VISITS.find(iv => iv.id === 'visit-001');
          return initV1 || v;
        }
        return v;
      });
      return missing.length > 0 ? [...missing, ...updatedList] : updatedList;
    } catch {
      return INITIAL_VISITS;
    }
  });

  const [certificates, setCertificates] = useState<CertificateRecord[]>(() => {
    try {
      const saved = localStorage.getItem('homoeo_certificates');
      return saved ? JSON.parse(saved) : INITIAL_CERTIFICATES;
    } catch (e) {
      console.warn('Corrupted homoeo_certificates in localStorage, resetting to initial', e);
      return INITIAL_CERTIFICATES;
    }
  });

  const [activeTab, setActiveTab] = useState<'opd' | 'patients' | 'casepaper' | 'repertory' | 'sheet'>('sheet');
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>('pat-001');
  const [currentVisitId, setCurrentVisitId] = useState<string | null>('visit-001');
  const [searchQuery, setSearchQuery] = useState('');

  // Hydrate from local file data/clinic_data.json on server startup
  useEffect(() => {
    fetch('/api/clinic-data')
      .then(res => res.json())
      .then(result => {
        if (result?.success && result?.data) {
          if (Array.isArray(result.data.patients) && result.data.patients.length > 0) {
            setPatients(result.data.patients);
          }
          if (Array.isArray(result.data.visits) && result.data.visits.length > 0) {
            setVisits(result.data.visits);
          }
          if (Array.isArray(result.data.certificates) && result.data.certificates.length > 0) {
            setCertificates(result.data.certificates);
          }
        }
      })
      .catch(err => {
        console.warn('Local clinic file hydration skipped:', err);
      });
  }, []);

  // Persist to both browser localStorage and local folder data/clinic_data.json
  useEffect(() => {
    localStorage.setItem('homoeo_patients', JSON.stringify(patients));
    localStorage.setItem('homoeo_visits', JSON.stringify(visits));
    localStorage.setItem('homoeo_certificates', JSON.stringify(certificates));

    const timeout = setTimeout(() => {
      fetch('/api/clinic-data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ patients, visits, certificates })
      }).catch(e => console.warn('Local file auto-save skipped:', e));
    }, 1500);

    return () => clearTimeout(timeout);
  }, [patients, visits, certificates]);

  const { user } = useAuth();
  const activeClinicCode = (user?.clinicCode || 'PEACE').toUpperCase();

  // Helper to record medical audit trail
  const logClinicalEvent = async (action: string, details: string, prn?: string, patientName?: string) => {
    try {
      await fetch('/api/audit-logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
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

  // Multi-Tenant Row-Level Scoping
  const clinicPatients = patients.filter(p => {
    const code = (p.clinicCode || 'PEACE').toUpperCase();
    return code === activeClinicCode;
  });

  const clinicVisits = visits.filter(v => {
    const code = (v.clinicCode || 'PEACE').toUpperCase();
    return code === activeClinicCode;
  });

  const currentVisit = clinicVisits.find(v => v.id === currentVisitId) || clinicVisits[0];
  const selectedPatient = clinicPatients.find(p => p.id === (currentVisit?.patientId || selectedPatientId)) || clinicPatients[0];

  const generateNextPrn = () => {
    const dateStr = '2609';
    const count = clinicPatients.length + 1;
    return `${activeClinicCode}${dateStr}/${String(count).padStart(5, '0')}`;
  };

  const generateNextOpdNo = () => {
    const count = clinicVisits.length + 7361;
    return `OPDNo9/${count}/1`;
  };

  const addPatient = (patientData: Omit<Patient, 'id'>): Patient => {
    const newId = `pat-${Date.now()}`;
    const newPrn = patientData.prn || generateNextPrn();
    const newPatient: Patient = {
      ...patientData,
      id: newId,
      prn: newPrn,
      clinicCode: activeClinicCode,
      clinicId: user?.clinicId || 'clinic-default-1',
    };
    setPatients(prev => [newPatient, ...prev]);
    setSelectedPatientId(newId);

    logClinicalEvent(
      'PATIENT_REGISTERED',
      `New patient registered with Form22. Assigned PRN ${newPrn} (${newPatient.firstName} ${newPatient.surname}).`,
      newPrn,
      `${newPatient.firstName} ${newPatient.surname}`
    );

    return newPatient;
  };

  const updatePatient = (id: string, updates: Partial<Patient>) => {
    setPatients(prev => prev.map(p => (p.id === id ? { ...p, ...updates } : p)));
  };

  const findPatientByPrn = (prn: string) => {
    return clinicPatients.find(p => p.prn.trim().toLowerCase() === prn.trim().toLowerCase());
  };

  const createOpdVisit = (patientId: string, isNewPatient = false): OpdVisit => {
    const patient = clinicPatients.find(p => p.id === patientId) || patients.find(p => p.id === patientId);
    const existingVisits = clinicVisits.filter(v => v.patientId === patientId);
    const newVisitId = `visit-${Date.now()}`;
    const now = new Date();
    const dateStr = now.toISOString().split('T')[0];
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });

    const newVisit: OpdVisit = {
      id: newVisitId,
      opdNo: generateNextOpdNo(),
      patientId,
      prn: patient?.prn || '',
      clinicCode: activeClinicCode,
      clinicId: user?.clinicId || 'clinic-default-1',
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
        consent: true,
        opdCasePaper: true,
        video: false,
        refBy: patient?.refByDoctor || 'SELF',
        refTo: patient?.refToDoctor || 'SELF',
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
  const visitedCount = clinicVisits.filter(v => v.status === 'Completed' || v.status === 'In Consultation').length;
  const pendingCount = clinicVisits.filter(v => v.status === 'Waiting').length;
  const newPatientsCount = clinicVisits.filter(v => v.isNewPatient).length;
  const followUpCount = clinicVisits.filter(v => !v.isNewPatient).length;

  const stats = {
    totalPatients: clinicVisits.length || clinicPatients.length,
    visitedPatients: visitedCount,
    pendingPatients: pendingCount,
    newPatients: newPatientsCount,
    followUpPatients: followUpCount,
  };

  return (
    <ClinicContext.Provider
      value={{
        patients: clinicPatients,
        visits: clinicVisits,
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
