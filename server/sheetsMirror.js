import crypto from 'node:crypto';
import { getGoogleServiceAccount } from './env.js';

/**
 * The Google Sheet copy: talking to Google, the three readable tabs, and turning database rows
 * into sheet rows. Nothing here decides WHICH sheet a clinic uses (that is clinic_sheets, set only
 * by the server) and nothing here deletes anything.
 *
 * Layout
 *   Visits        one row per visit: 43 visible columns (A to AQ) + a hidden row key (AR)
 *   Patients      one row per patient, even before their first visit
 *   Certificates  one row per certificate
 *   Read me       a short plain-language guide for the doctor
 *
 * Row 1 is a coloured section bar, row 2 is the column title, and data starts on row 3.
 * Old sheets made before this layout (header in row 1) are moved down one row once, without
 * losing anything; their rows are then updated in place.
 */

const OLD_FIRST_HEADER = 'Date & Time (IST)';

// ---------- the visit sheet: 43 visible columns (A to AQ) + hidden row key (AR) ----------
export const TAB_HEADERS = [
  'Date & Time (IST)',
  'Visit Type (New / Follow-up)',
  'PRN',
  'Client Full Name',
  'Age',
  'Gender',
  'Phone',
  'City',
  'Address',
  'Blood Group',
  'Occupation',
  'Marital Status',
  'Referred By',
  'Visit #',
  'OPD Token',
  'Chief Complaints',
  'Associated Complaints',
  'Family History',
  'Past Disease History & Pattern',
  'Ongoing Medicine',
  'Sexual & Surgical History',
  'Turning & Triggering Points',
  'Physical Generals (Appetite / Thirst / Sex / Thermals / Sleep / Sweat / Addictions)',
  'Mind & Emotional Dispositions',
  'Prescribed Medicines & Potency',
  'Dosage & Instructions',
  'Vitals (BP / Pulse / Wt / BMI / SpO2)',
  'Investigation & Diet Advised',
  'Doctor Notes & Case Review',
  'Summary of Case & Rubrics',
  'Fees Charged (INR)',
  'Voice Audio Transcript & Totality',
  'Before Case Taking',
  'After Case Taking',
  'Instructions to Follow',
  'Treating Doctor',
  'OPD Status',
  'Date of Birth',
  'Registration Date',
  'Email',
  'Follow-up Date',
  'Referred To',
  'Entered By (who typed)',
];

export const PATIENT_HEADERS = [
  'PRN',
  'Full Name',
  'Title',
  'Age',
  'Date of Birth',
  'Gender',
  'Phone',
  'Email',
  'City',
  'State',
  'Address',
  'Blood Group',
  'Occupation',
  'Marital Status',
  'Referred By',
  'Referred To',
  'Registered Date',
  'Registered Time',
  'Primary Doctor',
  'Record ID',
];

export const CERTIFICATE_HEADERS = [
  'Certificate Ref',
  'Date & Time (IST)',
  'PRN',
  'Patient Full Name',
  'Certificate Type',
  'Diagnosis / Purpose',
  'Days of Rest',
  'From Date',
  'To Date',
  'Doctor',
  'Issued By',
  'Certificate Text',
  'Record ID',
];

export const COLUMN_COUNT = TAB_HEADERS.length; // 43 visible columns
export const TOTAL_COLUMN_COUNT = COLUMN_COUNT + 1; // + the hidden row key
export const LAST_COLUMN = 'AR';
export const DATA_START_ROW = 3;
export const LAYOUT_VERSION = 2;

export const PATIENT_TAB = 'Patients';
export const CERTIFICATE_TAB = 'Certificates';
export const README_TAB = 'Read me';

export const VISIT_SECTIONS = [
  { start: 0, end: 12, label: 'PATIENT' },
  { start: 13, end: 14, label: 'VISIT' },
  { start: 15, end: 22, label: 'CLINICAL HISTORY' },
  { start: 23, end: 26, label: 'TREATMENT' },
  { start: 27, end: 34, label: 'NOTES & FEES' },
  { start: 35, end: 42, label: 'ADMIN' },
];
const PATIENT_SECTIONS = [{ start: 0, end: 19, label: 'PATIENTS' }];
const CERTIFICATE_SECTIONS = [{ start: 0, end: 11, label: 'CERTIFICATES' }];

const KEY_HEADER = 'Row Key (do not edit)';

const VISIT_WIDTHS = [
  150, 130, 80, 180, 70, 80, 110, 100, 200, 80, 120, 110, 120, 80, 120,
  220, 220, 180, 220, 180, 180, 180, 240, 220, 220, 200, 220, 220, 100,
  220, 200, 200, 200, 220, 140, 110, 110, 120, 180, 110, 140, 140, 140, 120,
];
const PATIENT_WIDTHS = [80, 180, 70, 70, 110, 80, 110, 180, 100, 100, 220, 90, 120, 110, 120, 120, 110, 100, 140, 140, 120];
const CERTIFICATE_WIDTHS = [190, 160, 80, 180, 180, 220, 90, 110, 110, 140, 140, 320, 140, 120];

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** Visits layout. `tab` is the doctor's tab, which stays the same as before. */
export function visitLayout(tab) {
  return {
    kind: 'visits',
    tab,
    headers: TAB_HEADERS,
    totalColumns: TOTAL_COLUMN_COUNT,
    lastColumn: LAST_COLUMN,
    freezeRows: 2,
    freezeColumns: 4,
    sections: VISIT_SECTIONS,
    widths: VISIT_WIDTHS,
    wrapColumns: [8, ...range(15, 34), 40, 42],
    hideColumns: [43],
    keyIndex: 43,
    duplicateFormula: '=COUNTIF($AR$3:$AR,$AR3)>1',
    missingPrnFormula: '=AND(LEN($C3)=0,LEN($D3)>0)',
    missingPrnRange: 'C',
  };
}

export const patientLayout = {
  kind: 'patients',
  tab: PATIENT_TAB,
  headers: PATIENT_HEADERS,
  totalColumns: PATIENT_HEADERS.length + 1,
  lastColumn: 'U',
  freezeRows: 2,
  freezeColumns: 2,
  sections: PATIENT_SECTIONS,
  widths: PATIENT_WIDTHS,
  wrapColumns: [10, 14, 15],
  hideColumns: [19, 20],
  keyIndex: 20,
  duplicateFormula: '=COUNTIF($U$3:$U,$U3)>1',
  missingPrnFormula: '=AND(LEN($A3)=0,LEN($B3)>0)',
  missingPrnRange: 'A',
};

export const certificateLayout = {
  kind: 'certificates',
  tab: CERTIFICATE_TAB,
  headers: CERTIFICATE_HEADERS,
  totalColumns: CERTIFICATE_HEADERS.length + 1, // + the hidden key; must end at lastColumn N (Google refuses wider rows)
  lastColumn: 'N',
  freezeRows: 2,
  freezeColumns: 2,
  sections: CERTIFICATE_SECTIONS,
  widths: CERTIFICATE_WIDTHS,
  wrapColumns: [5, 11],
  hideColumns: [12, 13],
  keyIndex: 13,
  duplicateFormula: '=COUNTIF($N$3:$N,$N3)>1',
  missingPrnFormula: '',
  missingPrnRange: '',
};

/** 0 -> A, 25 -> Z, 26 -> AA, 43 -> AR. */
export function columnLetter(index) {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

// ---------- small helpers ----------

/** "0042" and "42" are the same PRN. Letters are compared in lower case. */
export function normalizePrn(prn) {
  const s = String(prn ?? '').trim().toLowerCase();
  return /^\d+$/.test(s) ? s.replace(/^0+(?=\d)/, '') : s;
}

/** The visit number inside a cell such as "3" or "1 (Initial)". */
export function parseVisitNo(cell) {
  const n = parseInt(String(cell ?? '').trim(), 10);
  return Number.isInteger(n) && n > 0 ? n : 1;
}

/** Tab name for a doctor: "Dr_Asha_Patil". Characters Sheets does not allow in tab names are removed. */
/** A cell address on a tab. Google needs the tab name in single quotes when it has a space ("Read me"). */
export function a1(tab, cells) {
  return `'${String(tab).replace(/'/g, "''")}'!${cells}`;
}

export function formatTabName(name) {
  let cleaned = String(name || '')
    .replace(/[\\/?*[\]:.]/g, '')
    .trim()
    .replace(/\s+/g, '_');
  if (!cleaned) return null;
  if (!cleaned.toLowerCase().startsWith('dr')) cleaned = `Dr_${cleaned}`;
  return cleaned.slice(0, 50);
}

/** The doctor name shown in "Treating Doctor", taken from the tab name. */
export function doctorNameFromTab(tab) {
  return String(tab || '').replace(/_/g, ' ').trim();
}

/** Accepts a sheet id or a full Google Sheets link and returns the id (or null). */
export function parseSpreadsheetId(input) {
  const s = String(input || '').trim();
  const fromUrl = s.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]{20,100})/);
  const id = fromUrl ? fromUrl[1] : s;
  return /^[A-Za-z0-9_-]{20,100}$/.test(id) ? id : null;
}

const isBlank = v => {
  if (v === undefined || v === null) return true;
  const s = String(v).trim();
  return s === '' || s === '-' || s === '--' || s === 'null' || s === 'undefined';
};

const cell = v => (isBlank(v) ? '' : String(v).trim());

const join = (parts, sep = ' ') =>
  parts.filter(Boolean).map(s => String(s).trim()).filter(Boolean).join(sep);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-10-01" -> "01 Oct 2026". A value that is not a date is returned unchanged. */
export function formatDateOnly(value) {
  const s = String(value ?? '').trim();
  if (!s) return '';
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) {
    const month = MONTHS[Number(iso[2]) - 1];
    return month ? `${iso[3]} ${month} ${iso[1]}` : s;
  }
  // This app stores dates as DD-MM-YYYY or DD/MM/YYYY. Parse that before the browser's US-style fallback.
  const dayFirst = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(s);
  if (dayFirst) {
    const day = Number(dayFirst[1]);
    const month = MONTHS[Number(dayFirst[2]) - 1];
    if (month && day >= 1 && day <= 31) return `${String(day).padStart(2, '0')} ${month} ${dayFirst[3]}`;
  }
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric',
  }).formatToParts(d);
  const get = t => parts.find(p => p.type === t)?.value || '';
  return `${get('day')} ${get('month')} ${get('year')}`.trim();
}

/** "2026-10-01T04:30:00Z" -> "01 Oct 2026, 10:00 am" (India time). */
export function formatDateTimeIST(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true,
  }).formatToParts(d);
  const get = t => parts.find(p => p.type === t)?.value || '';
  const day = get('dayPeriod').toLowerCase();
  return `${get('day')} ${get('month')} ${get('year')}, ${get('hour')}:${get('minute')} ${day}`.trim();
}

function timeOnlyIST(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true,
  }).format(d);
}

const DOB_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function ageFromDob(dob) {
  const m = DOB_RE.exec(String(dob || '').trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) return null;
  const now = new Date();
  const ty = now.getFullYear();
  const tm = now.getMonth() + 1;
  const td = now.getDate();
  let months = (ty - y) * 12 + (tm - mo);
  if (td < d) months -= 1;
  if (months < 0) return null;
  if (months >= 12) return `${Math.floor(months / 12)} Y`;
  if (months >= 1) return `${months} M`;
  const days = Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(y, mo - 1, d)) / 86_400_000);
  return days >= 0 ? `${days} D` : null;
}

/** "41 Y", "8 M", "12 D", or "" when the age is not known. Date of birth wins. */
export function formatAgeText(p = {}) {
  const fromDob = ageFromDob(p.dob);
  if (fromDob) return fromDob;
  const n = Number(p.age);
  if (!Number.isFinite(n) || n <= 0) return '';
  const unit = p.ageUnit === 'Months' ? 'M' : p.ageUnit === 'Days' ? 'D' : 'Y';
  return `${n} ${unit}`;
}

function fullName(p = {}) {
  return join([p.title, p.firstName, p.middleName, p.surname]);
}

function fullAddress(p = {}) {
  return join([p.houseNo, p.streetBuilding, p.villageArea, p.city, p.state, p.country], ', ') || cell(p.address);
}

// Same wording rules as src/utils/menstrual.ts (menstrualSummary); 'Other' shows the typed text.
export function formatMenstrual(m) {
  if (!m || typeof m !== 'object') return '';
  if (m.notApplicable) return 'Not applicable';
  const pick = (choice, other) => {
    const c = String(choice ?? '').trim();
    return c === 'Other' ? String(other ?? '').trim() || 'Other' : c;
  };
  const bits = [];
  const lmp = String(m.lmp ?? '').trim();
  if (lmp) bits.push(`LMP ${lmp}`);
  const lmpNotes = String(m.lmpNotes ?? '').trim();
  if (lmpNotes) bits.push(`LMP details ${lmpNotes}`);
  const cycle = pick(m.cycleLength, m.cycleLengthOther);
  if (cycle) bits.push(`cycle ${cycle}`);
  const bleeding = pick(m.bleedingDuration, m.bleedingDurationOther);
  if (bleeding) bits.push(`bleeding ${bleeding}`);
  const flow = String(m.flow ?? '').trim();
  if (flow) bits.push(`flow ${flow}`);
  const flowNotes = String(m.flowNotes ?? '').trim();
  if (flowNotes) bits.push(`flow details ${flowNotes}`);
  const gpal = ['gravida', 'para', 'abortions', 'living']
    .map((k, i) => {
      const v = String(m[k] ?? '').trim();
      return v ? `${'GPAL'[i]}${v}` : '';
    })
    .filter(Boolean);
  if (gpal.length) bits.push(gpal.join(' '));
  return bits.join(', ');
}

const THERMAL_TAGS = [
  'Chilly (wants warmth & covers)',
  'Hot patient (cannot bear warm room/sun)',
  'Sensitive to both extreme heat & cold',
];

/** Old visits have no thermals key; move only the exact thermal tags out of the combined sex box. */
function splitLegacySexThermals(value) {
  const parts = String(value || '')
    .split(';')
    .map(part => part.trim())
    .filter(part => part && part !== '-');
  const sex = [];
  const thermals = [];
  for (const part of parts) {
    if (THERMAL_TAGS.includes(part)) thermals.push(part);
    else sex.push(part);
  }
  return { sex: sex.join('; '), thermals: thermals.join('; ') };
}

function formatAddictions(a) {
  if (!a || typeof a !== 'object') return '';
  if (a.noAddiction) return 'No addiction';
  const types = [
    ['smoking', 'Smoking'],
    ['alcohol', 'Alcohol'],
    ['otherSubstances', 'Other Substances'],
  ];
  const fields = [
    ['onset', 'O - Onset'],
    ['duration', 'D - Duration'],
    ['progress', 'P - Progress'],
    ['frequency', 'F - Frequency'],
  ];
  return types
    .map(([key, label]) => {
      const entry = a[key];
      if (!entry || typeof entry !== 'object') return '';
      const bits = fields
        .map(([field, fieldLabel]) => {
          const text = String(entry[field] ?? '').trim();
          return text && text !== '-' ? `${fieldLabel}: ${text}` : '';
        })
        .filter(Boolean);
      return bits.length ? `${label} (${bits.join('; ')})` : '';
    })
    .filter(Boolean)
    .join('; ');
}

function formatPhysicalGenerals(pg) {
  if (!pg || typeof pg !== 'object') return '';
  const parts = [];
  if (pg.appetite) parts.push(`Appetite: ${pg.appetite}`);
  if (pg.thirst) parts.push(`Thirst: ${pg.thirst}`);
  if (pg.craving) parts.push(`Cravings: ${pg.craving}`);
  if (pg.aversion) parts.push(`Aversions: ${pg.aversion}`);
  if (pg.perspiration) parts.push(`Sweat: ${pg.perspiration}`);
  if (pg.sleep) parts.push(`Sleep: ${pg.sleep}`);
  if (pg.dream) parts.push(`Dreams: ${pg.dream}`);
  if (pg.stool) parts.push(`Stool: ${pg.stool}`);
  if (pg.urine) parts.push(`Urine: ${pg.urine}`);
  let sex = String(pg.sex || '').trim();
  let thermals = String(pg.thermals || '').trim();
  if (typeof pg.thermals !== 'string' && sex) {
    const split = splitLegacySexThermals(sex);
    sex = split.sex;
    thermals = split.thermals;
  }
  if (sex) parts.push(`Sex: ${sex}`);
  if (thermals) parts.push(`Thermals: ${thermals}`);
  const addictions = formatAddictions(pg.addictions);
  if (addictions) parts.push(`Addictions: ${addictions}`);
  const text = formatMenstrual(pg.menstrual);
  if (text) parts.push(`Menstrual/Obstetric: ${text}`);
  return parts.join(' | ');
}

function formatMind(ml) {
  if (!ml || typeof ml !== 'object') return '';
  const labels = [
    ['howAndWhy', 'How/Why'], ['listening', 'Listening'], ['speaking', 'Speaking'], ['understanding', 'Understanding'],
    ['watching', 'Watching'], ['analysis', 'Analysis'], ['smell', 'Smell'], ['taste', 'Taste'], ['feeling', 'Feeling'],
  ];
  return labels.filter(([k]) => ml[k]).map(([k, l]) => `${l}: ${ml[k]}`).join(' | ');
}

function formatVitals(v) {
  if (!v || typeof v !== 'object') return '';
  const parts = [];
  if (v.bpSys || v.bpDia) parts.push(`BP: ${v.bpSys || '--'}/${v.bpDia || '--'} mmHg`);
  if (v.pulseBpm) parts.push(`Pulse: ${v.pulseBpm} bpm`);
  if (v.weightKg) parts.push(`Weight: ${v.weightKg} kg`);
  if (v.heightCm) parts.push(`Height: ${v.heightCm} cm`);
  if (v.bmi) parts.push(`BMI: ${v.bmi}`);
  if (v.spo2Pct) parts.push(`SpO2: ${v.spo2Pct}%`);
  if (v.bslR) parts.push(`Sugar (R): ${v.bslR} mg/dL`);
  return parts.join(' | ');
}

function formatFees(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n === 0) return '';
  return `₹${n.toLocaleString('en-IN')}`;
}

function whenText(visit, notes) {
  if (visit?.date && notes?.time) return `${formatDateOnly(visit.date)}, ${cell(notes.time)}`;
  if (visit?.date) return formatDateOnly(visit.date);
  return formatDateTimeIST(visit?.created_at);
}

// Google Sheets rejects a whole update if any cell is over 50,000 characters (a long voice
// transcript can be). The full text stays in HomeoOS; the cell gets the start and a note.
export const SHEET_CELL_LIMIT = 50000;
const CUT_NOTE = '\n[... cut here: the full text is in HomeoOS]';
export const capCell = text =>
  text.length <= SHEET_CELL_LIMIT ? text : text.slice(0, SHEET_CELL_LIMIT - CUT_NOTE.length) + CUT_NOTE;

const fillRow = (values, existing) =>
  values.map((value, i) => {
    if (!isBlank(value)) return capCell(String(value).trim());
    if (existing && !isBlank(existing[i])) return capCell(String(existing[i]).trim());
    return '';
  });

/**
 * Builds the 44 cells for one visit (43 visible + hidden key).
 *  patient    : row from `patients` ({prn, data})
 *  visit      : row from `visits`
 *  clinicCode : used to show the OPD token (CODE-OPD-001)
 *  doctorName : the doctor who owns the sheet tab
 *  enteredBy  : who typed the visit into HomeoOS (from the audit log), or ""
 *  existing   : the cells already in the sheet row, or null for a new row. A value we have is
 *               written; where we have nothing, what the sheet already holds is kept, so notes
 *               typed by hand survive.
 */
export function buildRow({ patient, visit, clinicCode, doctorName = '', enteredBy = '', existing = null }) {
  const p = patient?.data || {};
  const ch = visit?.case_history || {};
  const notes = visit?.notes || {};
  const rxItems = Array.isArray(visit?.prescriptions?.items) ? visit.prescriptions.items : [];
  const hist = ch.caseHistory || {};
  const visitNo = Number(visit?.visit_no) || 1;
  const isNew = visitNo <= 1;

  const name = fullName(p) || String(patient?.prn || 'Patient');
  const address = fullAddress(p);
  const rxSummary = rxItems.map(r => join([r.medicineName, r.potency])).filter(Boolean).join(', ');
  const dosage = join([
    rxItems.map(r => join([`${r.medicineName || ''}:`, r.dosage || r.prescription])).filter(s => s !== ':').join(' | '),
    hist.medicinePrescribedNotes,
  ], '\n');
  const opd = visit?.opd_no ? `${clinicCode}-OPD-${String(visit.opd_no).padStart(3, '0')}` : '';
  const when = whenText(visit, notes);
  const behaviour = visit?.vitals?.caseBeforeTaking || visit?.vitals?.patientBehavior || '';
  const summary = join([hist.summaryOfTheCase, hist.rubricAndGesture], '\n')
    || (Array.isArray(ch.symptoms) ? ch.symptoms.map(s => s.rubricName || s.symptom).filter(Boolean).join(', ') : '');
  const notesText = join([notes.doctorNotes, hist.remediesAndReviewCase], '\n');
  const instructions = join([hist.instructionsToFollow, hist.feesSpecialInstructionSos], '\n');

  const values = [
    when,
    isNew ? 'New Client' : `Follow-up (Visit #${visitNo})`,
    patient?.prn || '',
    name,
    formatAgeText(p),
    p.gender,
    p.phone,
    p.city,
    address,
    p.bloodGroup,
    p.occupation,
    p.maritalStatus,
    p.refByDoctor || 'SELF',
    isNew ? '1 (Initial)' : String(visitNo),
    opd,
    hist.chiefComplaints,
    hist.associatedComplaints,
    hist.familyHistory,
    hist.diseaseHistoryAndPattern,
    hist.ongoingMedicine,
    hist.sexualAndSurgicalHistory,
    hist.turningAndTriggeringPoints,
    formatPhysicalGenerals(ch.physicalGenerals),
    formatMind(ch.mindLanguages),
    rxSummary,
    dosage,
    formatVitals(visit?.vitals),
    join([hist.investigationDietAdvised, hist.dietAdvice], '\n'),
    notesText,
    summary,
    formatFees(notes.feesCharged),
    hist.audioTranscript || ch.audioTranscript,
    behaviour,
    hist.afterCaseTaking,
    instructions,
    doctorName,
    visit?.status || '',
    formatDateOnly(p.dob) || p.dob,
    formatDateOnly(p.registeredDate) || p.registeredDate || formatDateOnly(visit?.created_at),
    p.email,
    formatDateOnly(notes.followUpDate) || notes.followUpDate,
    notes.referredTo || p.refToDoctor,
    enteredBy,
    rowKey(patient?.prn, visitNo),
  ];
  return fillRow(values, existing);
}

/** The 21 cells for one patient (20 visible + hidden key). Null when the patient has no PRN. */
export function buildPatientRow({ patient, doctorName = '', existing = null }) {
  const p = patient?.data || {};
  const prn = patient?.prn || '';
  if (isBlank(prn)) return null;
  const values = [
    prn,
    fullName(p),
    p.title,
    formatAgeText(p),
    formatDateOnly(p.dob) || p.dob,
    p.gender,
    p.phone,
    p.email,
    p.city,
    p.state,
    fullAddress(p),
    p.bloodGroup,
    p.occupation,
    p.maritalStatus,
    p.refByDoctor || 'SELF',
    p.refToDoctor,
    formatDateOnly(p.registeredDate) || p.registeredDate || formatDateOnly(patient?.created_at),
    p.registeredTime || timeOnlyIST(patient?.created_at),
    doctorName,
    patient?.id || '',
    normalizePrn(prn),
  ];
  return fillRow(values, existing);
}

/** The 14 cells for one certificate (12 visible + hidden Record ID + hidden key). */
export function buildCertificateRow({ certificate, doctorName = '', existing = null }) {
  const c = certificate?.data || {};
  const prn = c.prn || '';
  const type = c.type || 'Certificate';
  const when = c.date ? formatDateOnly(c.date) : formatDateTimeIST(certificate?.created_at);
  const ref = join([prn, type, when], ' / ');
  const values = [
    ref,
    when,
    prn,
    c.patientName || '',
    type,
    c.diagnosis || '',
    c.daysOfRest ? String(c.daysOfRest) : '',
    formatDateOnly(c.fromDate) || c.fromDate,
    formatDateOnly(c.toDate) || c.toDate,
    c.doctorName || doctorName,
    c.issuedBy || c.doctorName || doctorName,
    join([c.content, c.extraNotes], '\n'),
    certificate?.id || '',
    certificate?.id || '',
  ];
  return fillRow(values, existing);
}

/** Where a visit lives in the sheet: its PRN and visit number, nothing else. */
export const rowKey = (prn, visitNo) => `${normalizePrn(prn)}|${visitNo}`;

const PRN_COL = 2; // column C
const VISIT_COL = 13; // column N

/** Finds existing visit rows by exact PRN + visit number. First match wins. */
export function indexRows(rows, startRow = DATA_START_ROW) {
  const map = new Map();
  rows.forEach((cells, i) => {
    const prn = cells?.[PRN_COL];
    if (isBlank(prn)) return;
    const key = rowKey(prn, parseVisitNo(cells[VISIT_COL]));
    if (!map.has(key)) map.set(key, { rowIndex: i + startRow, cells });
  });
  return map;
}

/** Finds existing patient rows by normalized PRN. First match wins. */
export function indexPatientRows(rows, startRow = DATA_START_ROW) {
  const map = new Map();
  rows.forEach((cells, i) => {
    const prn = normalizePrn(cells?.[0]);
    if (!prn) return;
    if (!map.has(prn)) map.set(prn, { rowIndex: i + startRow, cells });
  });
  return map;
}

/** Finds existing certificate rows by record id (hidden column N). First match wins. */
export function indexCertificateRows(rows, startRow = DATA_START_ROW) {
  const map = new Map();
  rows.forEach((cells, i) => {
    const id = String(cells?.[13] ?? '').trim();
    if (!id) return;
    if (!map.has(id)) map.set(id, { rowIndex: i + startRow, cells });
  });
  return map;
}

// ---------- layout ----------

const sectionRowFor = layout => {
  const row = Array(layout.totalColumns).fill('');
  for (const s of layout.sections) row[s.start] = s.label;
  return row;
};

const headerRowFor = layout => [...layout.headers, KEY_HEADER];

const GREEN = { red: 0.086, green: 0.369, blue: 0.302 };
const PALE_GREEN = { red: 0.91, green: 0.96, blue: 0.93 };
const INK = { red: 1, green: 1, blue: 1 };
const SOFT_RED = { red: 1, green: 0.86, blue: 0.86 };

function formattingRequests(sheetId, layout) {
  const requests = [];
  const total = layout.totalColumns;
  const dataRange = { sheetId, startRowIndex: 2, startColumnIndex: 0, endColumnIndex: total };

  requests.push({
    updateSheetProperties: {
      properties: { sheetId, gridProperties: { frozenRowCount: layout.freezeRows, frozenColumnCount: layout.freezeColumns } },
      fields: 'gridProperties.frozenRowCount,gridProperties.frozenColumnCount',
    },
  });
  requests.push({
    repeatCell: {
      range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: total },
      cell: {
        userEnteredFormat: {
          backgroundColor: GREEN,
          horizontalAlignment: 'CENTER',
          verticalAlignment: 'MIDDLE',
          textFormat: { bold: true, fontSize: 9, foregroundColor: INK },
        },
      },
      fields: 'userEnteredFormat(backgroundColor,horizontalAlignment,verticalAlignment,textFormat)',
    },
  });
  requests.push({
    repeatCell: {
      range: { sheetId, startRowIndex: 1, endRowIndex: 2, startColumnIndex: 0, endColumnIndex: total },
      cell: {
        userEnteredFormat: {
          backgroundColor: PALE_GREEN,
          horizontalAlignment: 'CENTER',
          verticalAlignment: 'MIDDLE',
          wrapStrategy: 'WRAP',
          textFormat: { bold: true, fontSize: 9 },
        },
      },
      fields: 'userEnteredFormat(backgroundColor,horizontalAlignment,verticalAlignment,wrapStrategy,textFormat)',
    },
  });
  requests.push({
    repeatCell: {
      range: { ...dataRange, startRowIndex: 2 },
      cell: { userEnteredFormat: { verticalAlignment: 'TOP', wrapStrategy: 'WRAP', textFormat: { fontSize: 10 } } },
      fields: 'userEnteredFormat(verticalAlignment,wrapStrategy,textFormat)',
    },
  });
  layout.widths.forEach((width, i) => {
    requests.push({
      updateDimensionProperties: {
        range: { sheetId, dimension: 'COLUMNS', startIndex: i, endIndex: i + 1 },
        properties: { pixelSize: width },
        fields: 'pixelSize',
      },
    });
  });
  for (const i of layout.hideColumns || []) {
    requests.push({
      updateDimensionProperties: {
        range: { sheetId, dimension: 'COLUMNS', startIndex: i, endIndex: i + 1 },
        properties: { hiddenByUser: true },
        fields: 'hiddenByUser',
      },
    });
  }
  requests.push({
    setBasicFilter: { filter: { range: { sheetId, startRowIndex: 1, startColumnIndex: 0, endColumnIndex: total } } },
  });
  requests.push({
    addBanding: {
      bandedRange: {
        range: { sheetId, startRowIndex: 2, startColumnIndex: 0, endColumnIndex: total },
        firstBandColor: { red: 0.97, green: 0.99, blue: 0.97 },
        secondBandColor: INK,
      },
    },
  });
  requests.push({
    addConditionalFormatRule: {
      rule: {
        ranges: [{ ...dataRange }],
        booleanRule: {
          condition: { type: 'CUSTOM_FORMULA', values: [{ userEnteredValue: layout.duplicateFormula }] },
          format: { backgroundColor: SOFT_RED },
        },
      },
      index: 0,
    },
  });
  if (layout.missingPrnFormula) {
    const col = layout.missingPrnRange.charCodeAt(0) - 65;
    requests.push({
      addConditionalFormatRule: {
        rule: {
          ranges: [{ sheetId, startRowIndex: 2, startColumnIndex: col, endColumnIndex: col + 1 }],
          booleanRule: {
            condition: { type: 'CUSTOM_FORMULA', values: [{ userEnteredValue: layout.missingPrnFormula }] },
            format: { backgroundColor: { red: 1, green: 0.95, blue: 0.8 } },
          },
        },
        index: 1,
      },
    });
  }
  requests.push({
    addProtectedRange: {
      protectedRange: {
        range: { sheetId, startRowIndex: 0, endRowIndex: 2 },
        description: 'HomeoOS headings: please do not edit',
        warningOnly: true,
      },
    },
  });
  requests.push({
    addProtectedRange: {
      protectedRange: {
        range: { sheetId, startRowIndex: 2, startColumnIndex: layout.keyIndex, endColumnIndex: layout.keyIndex + 1 },
        description: 'HomeoOS hidden key: please do not edit',
        warningOnly: true,
      },
    },
  });
  return requests;
}

/**
 * Makes a tab match the readable layout: section bar, headers, frozen rows, widths, colours,
 * a filter, and a red highlight for duplicate keys. Safe to run again; it only rewrites the first
 * two rows and never removes a data row. Formatting is best-effort: if Google refuses one cosmetic
 * request, the data copy still works.
 */
export async function ensureLayout(client, spreadsheetId, layout) {
  const meta = await client.info(spreadsheetId);
  let sheet = (meta.sheets || []).find(s => s.title === layout.tab);
  if (!sheet) {
    const added = await client.batchUpdate(spreadsheetId, [
      { addSheet: { properties: { title: layout.tab } } },
    ]);
    const props = added?.replies?.[0]?.addSheet?.properties;
    sheet = props
      ? { title: props.title, sheetId: props.sheetId, frozenRowCount: 0, frozenColumnCount: 0 }
      : (await client.info(spreadsheetId)).sheets?.find(s => s.title === layout.tab);
    if (!sheet) throw new SheetsError('Google did not create the tab', 502);
  }

  const head = await client.readValues(spreadsheetId, a1(layout.tab, `A1:${layout.lastColumn}2`));
  const first = String(head?.[0]?.[0] ?? '').trim();
  const section = sectionRowFor(layout);
  const header = headerRowFor(layout);
  const sectionOk = section.every((v, i) => String(head?.[0]?.[i] ?? '').trim() === v);
  const headerOk = header.every((v, i) => String(head?.[1]?.[i] ?? '').trim() === v);

  // Old layout: the header used to be row 1 and data began on row 2. Make room for the section bar.
  const oldLayout = first === OLD_FIRST_HEADER;
  if (oldLayout) {
    await client.batchUpdate(spreadsheetId, [{
      insertDimension: {
        range: { sheetId: sheet.sheetId, dimension: 'ROWS', startIndex: 0, endIndex: 1 },
        inheritFromBefore: false,
      },
    }]);
  }

  if (oldLayout || !sectionOk || !headerOk) {
    await client.writeValues(spreadsheetId, a1(layout.tab, `A1:${layout.lastColumn}2`), [section, header]);
  }

  const needsFormat = oldLayout || !sectionOk || !headerOk
    || sheet.frozenRowCount !== layout.freezeRows
    || sheet.frozenColumnCount !== layout.freezeColumns;
  if (needsFormat) {
    try {
      await client.batchUpdate(spreadsheetId, formattingRequests(sheet.sheetId, layout));
    } catch (err) {
      console.warn(`[Sheets] layout formatting skipped for "${layout.tab}": ${err.message}`);
    }
  }
  return sheet;
}

const READ_ME_ROWS = [
  ['HomeoOS — Google Sheet copy', ''],
  ['', ''],
  ['What this is', 'HomeoOS keeps the real patient record. This sheet is a readable copy that updates by itself.'],
  ['Visits', 'One row per visit. The coloured bar groups the columns: patient, visit, clinical history, treatment, notes & fees, admin.'],
  ['Patients', 'One row per patient, even before their first visit.'],
  ['Certificates', 'One row per certificate, with the full certificate text.'],
  ['', ''],
  ['Please do not', 'Do not delete rows, and do not change the PRN, Visit # or the hidden key column.'],
  ['You may', 'Type into any empty cell. HomeoOS keeps what you typed unless it has its own value for that cell.'],
  ['Changing a visit', 'Edit it in HomeoOS. The same row is updated; a second row is never added.'],
  ['Red row', 'A red row is a possible duplicate. Do not delete it: ask the clinic owner to press "Check sheet" in HomeoOS.'],
  ['When it updates', 'Within seconds after a save. A once-a-minute check catches anything that was missed.'],
];

/** Creates (or refreshes) the short guide tab. */
export async function ensureReadMe(client, spreadsheetId) {
  const meta = await client.info(spreadsheetId);
  let sheet = (meta.sheets || []).find(s => s.title === README_TAB);
  if (!sheet) {
    const added = await client.batchUpdate(spreadsheetId, [{ addSheet: { properties: { title: README_TAB } } }]);
    const props = added?.replies?.[0]?.addSheet?.properties;
    sheet = props ? { title: props.title, sheetId: props.sheetId } : (await client.info(spreadsheetId)).sheets?.find(s => s.title === README_TAB);
  }
  if (!sheet) return;
  await client.writeValues(spreadsheetId, a1(README_TAB, `A1:B${READ_ME_ROWS.length}`), READ_ME_ROWS);
  try {
    await client.batchUpdate(spreadsheetId, [
      {
        updateDimensionProperties: {
          range: { sheetId: sheet.sheetId, dimension: 'COLUMNS', startIndex: 0, endIndex: 1 },
          properties: { pixelSize: 180 },
          fields: 'pixelSize',
        },
      },
      {
        updateDimensionProperties: {
          range: { sheetId: sheet.sheetId, dimension: 'COLUMNS', startIndex: 1, endIndex: 2 },
          properties: { pixelSize: 560 },
          fields: 'pixelSize',
        },
      },
      {
        repeatCell: {
          range: { sheetId: sheet.sheetId, startRowIndex: 2, startColumnIndex: 1, endColumnIndex: 2 },
          cell: { userEnteredFormat: { wrapStrategy: 'WRAP', verticalAlignment: 'TOP' } },
          fields: 'userEnteredFormat(wrapStrategy,verticalAlignment)',
        },
      },
      {
        repeatCell: {
          range: { sheetId: sheet.sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 1 },
          cell: { userEnteredFormat: { textFormat: { bold: true, fontSize: 14 } } },
          fields: 'userEnteredFormat.textFormat',
        },
      },
    ]);
  } catch (err) {
    console.warn(`[Sheets] Read me formatting skipped: ${err.message}`);
  }
}

// ---------- talking to Google ----------

export class SheetsError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}
export const isRateLimit = err => err?.status === 429 || /quota|rate limit|resource_exhausted/i.test(err?.message || '');

const b64url = s => Buffer.from(s).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
let cachedToken = null;
let tokenExpiry = 0;

export async function getGoogleAccessToken() {
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && tokenExpiry > now + 60) return cachedToken;
  const account = getGoogleServiceAccount();
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({
    iss: account.client_email,
    scope: 'https://www.googleapis.com/auth/spreadsheets',
    aud: 'https://oauth2.googleapis.com/token',
    exp: now + 3600,
    iat: now,
  }));
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${head}.${claims}`);
  const sig = signer.sign(account.private_key, 'base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claims}.${sig}` }),
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  if (!data.access_token) throw new SheetsError('Google sign-in for the service account failed', res.status);
  cachedToken = data.access_token;
  tokenExpiry = now + (data.expires_in || 3600);
  return cachedToken;
}

export function serviceAccountEmail() {
  try { return getGoogleServiceAccount().client_email; } catch { return ''; }
}

/**
 * A small Sheets client. `getToken` and `fetchImpl` can be replaced, so tests can run against a
 * pretend sheet in memory. There is deliberately no delete or clear method here: the one deliberate row removal
 * (a visit the doctor deleted) goes through batchUpdate in sheetsDeletions.js.
 */
export function createSheetsClient({ getToken = getGoogleAccessToken, fetchImpl = fetch } = {}) {
  const base = 'https://sheets.googleapis.com/v4/spreadsheets';

  async function call(method, path, body) {
    const token = await getToken();
    const res = await fetchImpl(path ? `${base}/${path}` : base, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30000),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.error) {
      throw new SheetsError(json.error?.message || `Google Sheets error ${res.status}`, json.error?.code || res.status);
    }
    return json;
  }

  const q = s => encodeURIComponent(s);

  return {
    /** Creates a new spreadsheet with one tab and returns its id (Google Drive mode). */
    async createSpreadsheet(title, tab) {
      const j = await call('POST', '', { properties: { title }, sheets: [{ properties: { title: tab } }] });
      if (!j.spreadsheetId) throw new SheetsError('Google did not return the new sheet id', 502);
      return j.spreadsheetId;
    },
    /** Title, tab names and sheet ids. */
    async info(id) {
      const j = await call('GET', `${id}?fields=properties.title,sheets.properties`);
      const sheets = (j.sheets || []).map(s => ({
        title: s.properties?.title,
        sheetId: s.properties?.sheetId,
        frozenRowCount: s.properties?.gridProperties?.frozenRowCount || 0,
        frozenColumnCount: s.properties?.gridProperties?.frozenColumnCount || 0,
      }));
      return { title: j.properties?.title || '', tabs: sheets.map(s => s.title), sheets };
    },
    async readValues(id, rangeA1) {
      const j = await call('GET', `${id}/values/${q(rangeA1)}`);
      return j.values || [];
    },
    async writeValues(id, rangeA1, values) {
      await call('PUT', `${id}/values/${q(rangeA1)}?valueInputOption=RAW`, { values });
    },
    async batchUpdate(id, requests) {
      return call('POST', `${id}:batchUpdate`, { requests });
    },
    async readRows(id, tab, { startRow = DATA_START_ROW, lastColumn = LAST_COLUMN } = {}) {
      return this.readValues(id, a1(tab, `A${startRow}:${lastColumn}`));
    },
    /** Rewrites whole rows in place: updates = [{ rowIndex, values }]. */
    async updateRows(id, tab, updates, lastColumn = LAST_COLUMN) {
      for (let i = 0; i < updates.length; i += 100) {
        const chunk = updates.slice(i, i + 100);
        await call('POST', `${id}/values:batchUpdate`, {
          valueInputOption: 'RAW', // text stays text: no formulas, no "0042" turning into 42
          data: chunk.map(u => ({ range: a1(tab, `A${u.rowIndex}:${lastColumn}${u.rowIndex}`), values: [u.values] })),
        });
      }
    },
    async appendRows(id, tab, rows, lastColumn = LAST_COLUMN) {
      for (let i = 0; i < rows.length; i += 500) {
        const chunk = rows.slice(i, i + 500);
        await call('POST', `${id}/values/${q(a1(tab, `A:${lastColumn}`))}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { values: chunk });
      }
    },
  };
}
