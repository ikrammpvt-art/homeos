export type Gender = 'Male' | 'Female' | 'Other';
export type AgeUnit = 'Years' | 'Months' | 'Days';

export interface Patient {
  consent?: PatientConsent;
  id: string;
  prn: string; // e.g. 0001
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
  address?: string;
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

  // Additional Demographics
  bloodGroup?: string;
  occupation?: string;
  maritalStatus?: string;

  // Multi-Tenant Isolation
  clinicCode?: string; // e.g. 'PEACE', 'SANJEEVANI'
  clinicId?: string;
}

export interface PatientConsent {
  version: string;
  language: 'en' | 'hi' | 'mr';
  items: {
    demographics: boolean;
    clinical_records: boolean;
    whatsapp_communication: boolean;
    ai_transcript_processing: boolean;
    google_sheet_sync: boolean;
  };
  guardian?: { name: string; relation: string; identityChecked: boolean } | null;
  recordedAt?: string;
  recordedBy?: string;
  withdrawnAt?: string | null;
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
  caseBeforeTaking?: string; // Pre-case taking triage observation & notes
  patientBehavior?: string;  // Waiting room observed behavior & demeanor tags (e.g. Restless, Anxious, Impatient, Weeping)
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
  rubricName?: string;
  symptom?: string;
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

export type LifePhaseStage = 
  | 'Prenatal' 
  | 'Birth / Infancy' 
  | 'Childhood' 
  | 'Puberty / Adolescence' 
  | 'Early Adulthood' 
  | 'Middle Age' 
  | 'Senior Years' 
  | 'Trigger' 
  | 'Current'
  | string;

export interface TimelineNode {
  id: string;
  age: string;
  year: string;
  stage: LifePhaseStage;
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
  audioTranscript?: string;
  afterCaseTaking?: string;
  instructionsToFollow?: string;
}

export interface PrescriptionItem {
  id: string;
  medicineName: string;
  potency: string; // 30C, 200C, 1M, 10M, Q, Mother Tincture, 6X, 12X
  prescription: string; // e.g. 4 Pills morning & night
  tips: string; // e.g. Take with warm water, avoid raw onion/coffee
  days: number;
  yesGenericName: string;
  dosage?: string;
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
  followUpReminderSent?: boolean | string;
  missedFollowupSent?: boolean | string;
  missedFollowupSentAt?: string;
  summarySentAt?: string;
  doctorNotes: string;
  feesCharged: number;
  audioTranscript?: string;
  
  // Multi-Tenant Isolation
  clinicCode?: string;
  clinicId?: string;
}

export interface CertificateRecord {
  clinicCode?: string;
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

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  timeFormatted: string;
  dateFormatted: string;
  actorName: string;
  role: UserRole;
  clinicCode: string;
  action:
    | 'PATIENT_REGISTERED'
    | 'VITALS_RECORDED'
    | 'CASE_PAPER_ACCESSED'
    | 'PRESCRIPTION_MODIFIED'
    | 'STAFF_PIN_CHANGED'
    | 'LOGIN_SUCCESS'
    | 'LOGIN_FAILED'
    | 'LOCKOUT_TRIGGERED'
    | 'SCREEN_LOCKED'
    | 'SCREEN_UNLOCKED'
    | 'SECURITY_ENFORCEMENT';
  details: string;
  prn?: string;
  patientName?: string;
  severity?: 'info' | 'warning' | 'security';
}

export interface AuthUser {
  id: string;
  name: string;
  doctorName?: string;
  role: UserRole;
  email?: string;
  clinicId?: string;
  clinicName?: string;
  clinicCode?: string;
  website?: string;
  registrationNo?: string;
  phone?: string;
  avatar?: string;
  token?: string; // Cryptographically signed JWT token from server
  loginMethod: 'google' | 'otp' | 'key' | 'receptionist';
  loginTime: string;
}

export interface RegisteredClinic {
  id: string;
  doctorName: string;
  clinicName: string;
  clinicCode: string; // Unique clinic slug / identifier (e.g. 'PEACE', 'SANJEEVANI', 'SHARMA101')
  receptionPin: string; // 4-to-6 digit staff access PIN set by attending doctor (default '1234')
  receptionLoginId?: string; // Custom login ID or email created by doctor for front desk
  receptionPassword?: string; // Password created by doctor for front desk
  receptionStaffName?: string; // e.g. 'Pooja (Front Desk)'
  email: string;
  phone?: string;
  website?: string;
  registrationNo?: string;
  doctorPin?: string;
  doctorPassword?: string;
  createdAt: string;
  lastLoginAt?: string;
  authMethod: 'google' | 'otp';
}

export type WhatsAppSenderType = 'patient' | 'doctor' | 'ai_assistant' | 'system';
export type WhatsAppDirection = 'inbound' | 'outbound';
export type WhatsAppStatus = 'sent' | 'delivered' | 'read' | 'failed';

export interface WhatsAppMessage {
  id: string;
  clinicCode: string;
  patientPrn?: string;
  patientId?: string;
  patientName: string;
  phone: string;
  direction: WhatsAppDirection;
  senderType: WhatsAppSenderType;
  messageText: string;
  timestamp: string;
  status?: WhatsAppStatus;
  modalitySummary?: string;
  metaMessageId?: string;
}

export interface WhatsAppThread {
  threadId: string;
  patientPrn: string;
  patientId?: string;
  patientName: string;
  phone: string;
  lastMessage: string;
  lastTimestamp: string;
  direction: WhatsAppDirection;
  senderType: WhatsAppSenderType;
  messageCount: number;
  unreadCount: number;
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

