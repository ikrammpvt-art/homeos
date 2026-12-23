export type Gender = 'Male' | 'Female' | 'Other';
export type AgeUnit = 'Years' | 'Months' | 'Days';

export interface Patient {
  id: string;
  prn: string; // e.g. 0001, unique inside one clinic
  hpId?: string; // HomeOS Patient ID (HP-XXXXX-XXXXX-C), unique across all clinics; made by the database, never edited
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

export interface MenstrualHistory {
  /** Doctor marked the whole section as not applicable; typed values are kept but not shown. */
  notApplicable?: boolean;
  lmp?: string;
  /** Optional free text about the last period, typed by the doctor. */
  lmpNotes?: string;
  cycleLength?: string;
  /** Free text, used when cycleLength is 'Other'. */
  cycleLengthOther?: string;
  bleedingDuration?: string;
  /** Free text, used when bleedingDuration is 'Other'. */
  bleedingDurationOther?: string;
  flow?: string;
  /** Optional free text about the flow, typed by the doctor. */
  flowNotes?: string;
  gravida?: string;
  para?: string;
  abortions?: string;
  living?: string;
}

/** One addiction's four ODPF details: onset, duration, progress and frequency. */
export interface AddictionEntry {
  onset: string;
  duration: string;
  progress: string;
  frequency: string;
}

/** Smoking, alcohol and other substances. Older visits simply have no addictions key. */
export interface AddictionHistory {
  noAddiction?: boolean;
  smoking?: Partial<AddictionEntry>;
  alcohol?: Partial<AddictionEntry>;
  otherSubstances?: Partial<AddictionEntry>;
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
  /** Sexual history / libido. Thermal state is kept separately in thermals. */
  sex: string;
  /** Thermal state (chilly / hot / sensitive). Kept separately from sex. */
  thermals: string;
  addictions?: AddictionHistory;
  menstrual?: MenstrualHistory;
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

/**
 * What one voice consultation produced, kept with the visit (saved by Apply Fill in the voice window).
 * No screen edits it; the two case-paper boxes (audioTranscript, summaryOfTheCase) hold the approved copies.
 */
export interface VoiceCaseRecord {
  /** What the speech service heard, in English letters; never changed. */
  rawTranscript: string;
  /** The AI's spelling-corrected version, before the doctor's edits. */
  correctedTranscript: string;
  /** What the doctor approved for the analysis (the corrected text with their edits). */
  approvedTranscript: string;
  caseSynthesis: string;
  /** Rubrics the analysis suggested, with the patient's words that supported each. */
  rubrics: { full_path: string; chapter: string; evidence?: string }[];
  language: string;
  analysedAt: string;
  aiModelUsed?: string;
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
  /** Separate diet advice with its own case-paper box and print section. Older visits only have the combined investigations field above. */
  dietAdvice?: string;
  medicinePrescribedNotes: string;
  rubricAndGesture: string;
  remediesAndReviewCase: string;
  summaryOfTheCase: string;
  feesSpecialInstructionSos: string;
  audioTranscript?: string;
  afterCaseTaking?: string;
  instructionsToFollow?: string;
  voiceCase?: VoiceCaseRecord;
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
  doctorNotes: string;
  feesCharged: number | null;
  audioTranscript?: string;
  
  // Multi-Tenant Isolation
  clinicCode?: string;
  clinicId?: string;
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
  registrationNo?: string;
  phone?: string;
  avatar?: string;
  token?: string; // Supabase access token
  loginMethod: 'google' | 'password';
  isOwner?: boolean; // owner of the clinic (can manage staff)
  isPlatformAdmin?: boolean; // confirmed by the server, never set by the browser
  loginTime: string;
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

