export type Gender = 'Male' | 'Female' | 'Other';
export type AgeUnit = 'Years' | 'Months' | 'Days';

export interface Patient {
  id: string;
  prn: string; // e.g. PEACE2609/00019
  title: string; // Mr., Mrs., Master, Miss, Dr.
  firstName: string;
  middleName: string;
  surname: string;
  guardianPrefix: string;
  guardianName: string;
  mothersName: string;
  gender: Gender;
  age: number;
  ageUnit: AgeUnit;
  dob: string;
  email: string;
  phone: string;
  
  // Contact Address
  houseNo: string;
  streetBuilding: string;
  villageArea: string;
  city: string;
  state: string;
  country: string;

  // Doctor Details
  refByDoctor: string;
  refToDoctor: string;

  photoUrl?: string;
  barcode?: string;
  registeredDate: string;
  registeredTime: string;
}

export interface Vitals {
  heightCm: number | '';
  weightKg: number | '';
  bmi: number | '';
  pulseBpm: number | '';
  bpSys: number | '';
  bpDia: number | '';
  rrBpm: number | '';
  spo2Pct: number | '';
  bslR: number | ''; // Blood Sugar Level Random
  caseBeforeTaking?: string;
  consent: boolean;
  opdCasePaper: boolean;
  video: boolean;
  refBy?: string;
  refTo?: string;
}

export interface SymptomEntry {
  id: string;
  location: string;
  sensation: string;
  modalities: string;
  concomitant: string;
  timestamp: string;
}

export interface PhysicalGenerals {
  appetite: string;
  thirst: string;
  craving: string;
  aversion: string;
  urine: string;
  stool: string;
  perspiration: string;
  sleep: string;
  dream: string;
  sex: string;
}

export interface MindLanguages {
  howAndWhy: string;
  listening: string;
  speaking: string;
  understanding: string;
  watching: string;
  analysis: string;
  smell: string;
  taste: string;
  feeling: string;
}

export interface TimelineNode {
  id: string;
  age: string;
  year: string;
  stage: 'Preconception' | 'Prenatal' | 'Birth' | 'Milestone' | 'Trigger' | 'Current';
  history: string;
}

export interface FunctionalMatrix {
  familyHistory: string;
  triggeringEvents: string;
  mediators: string;
  assimilation: string;
  defenseRepair: string;
  structuralIntegrity: string;
  mentalEmotionalSpiritual: string;
  energyMitochondria: string;
  communicationHormone: string;
  transportCvs: string;
  biotransformationDetox: string;
  sleep: string;
  exercise: string;
  diet: string;
  stress: string;
  relationships: string;
  timeline: TimelineNode[];
}

export interface CaseHistoryNotes {
  caseTakingMode: 'R' | 'D'; // Repertory / Detail
  chiefComplaints: string;
  associatedComplaints: string;
  ongoingMedicine: string;
  familyHistory: string;
  sexualAndSurgicalHistory: string;
  diseaseHistoryAndPattern: string;
  turningAndTriggeringPoints: string;
  investigationDietAdvised: string;
  medicinePrescribedNotes: string;
  rubricAndGesture: string;
  remediesAndReviewCase: string;
  summaryOfTheCase: string;
  feesSpecialInstructionSos: string;
}

export interface PrescriptionItem {
  id: string;
  medicineName: string;
  potency: string; // 30C, 200C, 1M, 10M, Q, Mother Tincture, 6X, 12X
  prescription: string; // e.g. 4 Pills morning & night
  tips: string; // e.g. Take with warm water, avoid raw onion/coffee
  days: number;
  yesGenericName: string;
}

export type VisitStatus = 'Waiting' | 'In Consultation' | 'Completed';
export type PrescriptionLanguage = 'English' | 'Hindi' | 'Marathi';

export interface OpdVisit {
  id: string;
  opdNo: string; // OPDNo9/7361/1
  patientId: string;
  prn: string;
  visitNo: number;
  date: string;
  time: string;
  status: VisitStatus;
  isNewPatient: boolean;
  vitals: Vitals;
  symptoms: SymptomEntry[];
  caseHistory: CaseHistoryNotes;
  physicalGenerals: PhysicalGenerals;
  mindLanguages: MindLanguages;
  functionalMatrix: FunctionalMatrix;
  prescriptions: PrescriptionItem[];
  prescriptionLanguage: PrescriptionLanguage;
  followUpDate: string;
  doctorNotes: string;
  feesCharged: number;
}

export interface CertificateRecord {
  id: string;
  type:
    | 'Fitness Certificate'
    | 'Medical Certificate'
    | 'Thanking Letter'
    | 'Reffering Letter'
    | 'Medical Fitness Certificate - Detailed'
    | 'Diabetic Chart';
  patientId: string;
  prn: string;
  patientName: string;
  age: number;
  gender: string;
  doctorName: string;
  date: string;
  diagnosis: string;
  daysOfRest?: number;
  fromDate?: string;
  toDate?: string;
  weight?: string;
  height?: string;
  bp?: string;
  content: string;
  extraNotes?: string;
}

export type UserRole = 'doctor' | 'receptionist';

export interface AuthUser {
  id: string;
  name: string;
  role: UserRole;
  email?: string;
  avatar?: string;
  loginMethod: 'google' | 'key' | 'receptionist';
  loginTime: string;
}

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (config: any) => void;
          renderButton: (parent: HTMLElement, options: any) => void;
          prompt: (momentListener?: any) => void;
          disableAutoSelect: () => void;
        };
        oauth2?: {
          initTokenClient: (config: any) => any;
        };
      };
    };
  }
}

