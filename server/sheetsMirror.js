import crypto from 'node:crypto';
import { getGoogleServiceAccount } from './env.js';

/**
 * Pieces of the Google Sheets mirror: talking to Google, and turning a visit into a sheet row.
 * Nothing here decides WHICH sheet a clinic uses (that is clinic_sheets, set only by the server)
 * and nothing here deletes anything.
 */

// ---------- the 35 columns, A to AI ----------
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
  'Physical Generals (Appetite / Thirst / Thermals / Sleep / Sweat)',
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
];
export const COLUMN_COUNT = TAB_HEADERS.length; // 35
export const LAST_COLUMN = 'AI';
const PRN_COL = 2; // column C
const VISIT_COL = 13; // column N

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
export function formatTabName(name) {
  let cleaned = String(name || '')
    .replace(/[\\/?*[\]:.]/g, '')
    .trim()
    .replace(/\s+/g, '_');
  if (!cleaned) return null;
  if (!cleaned.toLowerCase().startsWith('dr')) cleaned = `Dr_${cleaned}`;
  return cleaned.slice(0, 50);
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

const cell = (v, fallback = '-') => (isBlank(v) ? fallback : String(v).trim());

const join = (parts, sep = ' ') =>
  parts.filter(Boolean).map(s => String(s).trim()).filter(Boolean).join(sep);

function formatPhysicalGenerals(pg) {
  if (!pg || typeof pg !== 'object') return '-';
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
  if (pg.sex) parts.push(`Thermals: ${pg.sex}`);
  return parts.length ? parts.join(' | ') : '-';
}

function formatMind(ml) {
  if (!ml || typeof ml !== 'object') return '-';
  const labels = [
    ['howAndWhy', 'How/Why'], ['listening', 'Listening'], ['speaking', 'Speaking'], ['understanding', 'Understanding'],
    ['watching', 'Watching'], ['analysis', 'Analysis'], ['smell', 'Smell'], ['taste', 'Taste'], ['feeling', 'Feeling'],
  ];
  const parts = labels.filter(([k]) => ml[k]).map(([k, l]) => `${l}: ${ml[k]}`);
  return parts.length ? parts.join(' | ') : '-';
}

function formatVitals(v) {
  if (!v || typeof v !== 'object') return '-';
  const parts = [];
  if (v.bpSys || v.bpDia) parts.push(`BP: ${v.bpSys || '--'}/${v.bpDia || '--'} mmHg`);
  if (v.pulseBpm) parts.push(`Pulse: ${v.pulseBpm} bpm`);
  if (v.weightKg) parts.push(`Weight: ${v.weightKg} kg`);
  if (v.heightCm) parts.push(`Height: ${v.heightCm} cm`);
  if (v.bmi) parts.push(`BMI: ${v.bmi}`);
  if (v.spo2Pct) parts.push(`SpO2: ${v.spo2Pct}%`);
  if (v.bslR) parts.push(`Sugar (R): ${v.bslR} mg/dL`);
  return parts.length ? parts.join(' | ') : '-';
}

const istDateTime = iso =>
  new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });

/**
 * Builds the 35 cells for one visit.
 *  patient  : row from `patients` ({prn, data})
 *  visit    : row from `visits`
 *  clinicCode : used to show the OPD token (CODE-OPD-001)
 *  existing : the cells already in the sheet row, or null for a new row. A value we have is written;
 *             where we have nothing, what the sheet already holds is kept (so notes typed by hand survive).
 */
export function buildRow({ patient, visit, clinicCode, existing = null }) {
  const p = patient?.data || {};
  const ch = visit.case_history || {};
  const notes = visit.notes || {};
  const rxItems = Array.isArray(visit.prescriptions?.items) ? visit.prescriptions.items : [];
  const hist = ch.caseHistory || {};
  const visitNo = Number(visit.visit_no) || 1;
  const isNew = visitNo <= 1; // the visit number is the truth; a flag could make two rows look alike

  const fullName = join([p.title, p.firstName, p.middleName, p.surname]) || String(patient?.prn || 'Patient');
  const address = join([p.houseNo, p.streetBuilding, p.villageArea, p.city, p.state], ', ') || p.address || '';
  const rxSummary = rxItems.map(r => join([r.medicineName, r.potency])).filter(Boolean).join(', ');
  const dosage = rxItems.map(r => join([`${r.medicineName || ''}:`, r.dosage || r.prescription])).filter(s => s !== ':').join(' | ');
  const opd = visit.opd_no ? `${clinicCode}-OPD-${String(visit.opd_no).padStart(3, '0')}` : '';
  const when = visit.date ? join([visit.date, notes.time]) : istDateTime(visit.created_at);
  const behaviour = visit.vitals?.caseBeforeTaking || visit.vitals?.patientBehavior || '';
  const summary = hist.summaryOfTheCase
    || (Array.isArray(ch.symptoms) ? ch.symptoms.map(s => s.rubricName || s.symptom).filter(Boolean).join(', ') : '');

  const fresh = [
    when,
    isNew ? 'New Client' : `Follow-up (Visit #${visitNo})`,
    patient?.prn || '',
    fullName,
    p.age,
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
    formatVitals(visit.vitals),
    hist.investigationDietAdvised,
    notes.doctorNotes || hist.remediesAndReviewCase,
    summary,
    notes.feesCharged,
    hist.audioTranscript || ch.audioTranscript,
    behaviour,
    hist.afterCaseTaking,
    hist.instructionsToFollow,
  ];

  return fresh.map((value, i) => {
    if (!isBlank(value)) return String(value).trim();
    if (existing && !isBlank(existing[i])) return String(existing[i]).trim();
    return i === PRN_COL ? '' : '-';
  });
}

/** Where a visit lives in the sheet: its PRN and visit number, nothing else. */
export const rowKey = (prn, visitNo) => `${normalizePrn(prn)}|${visitNo}`;

/** Finds existing rows by exact PRN + visit number. Returns Map(key -> {rowIndex, cells}). First match wins. */
export function indexRows(rows) {
  const map = new Map();
  rows.forEach((cells, i) => {
    const prn = cells?.[PRN_COL];
    if (isBlank(prn)) return;
    const key = rowKey(prn, parseVisitNo(cells[VISIT_COL]));
    if (!map.has(key)) map.set(key, { rowIndex: i + 2, cells }); // row 1 is the header
  });
  return map;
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
 * pretend sheet in memory. There is deliberately no delete method.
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
    /** Title and tab names of a spreadsheet; fails if the service account cannot open it. */
    async info(id) {
      const j = await call('GET', `${id}?fields=properties.title,sheets.properties.title`);
      return { title: j.properties?.title || '', tabs: (j.sheets || []).map(s => s.properties.title) };
    },
    /** Makes sure the tab exists and row 1 holds the 35 headers. Never touches rows below. */
    async ensureTab(id, tab) {
      const { tabs } = await this.info(id);
      if (!tabs.includes(tab)) {
        await call('POST', `${id}:batchUpdate`, { requests: [{ addSheet: { properties: { title: tab } } }] });
      }
      const head = await call('GET', `${id}/values/${q(`${tab}!A1:${LAST_COLUMN}1`)}`);
      if (!head.values?.[0] || head.values[0].length < COLUMN_COUNT) {
        await call('PUT', `${id}/values/${q(`${tab}!A1:${LAST_COLUMN}1`)}?valueInputOption=RAW`, { values: [TAB_HEADERS] });
      }
    },
    async readRows(id, tab) {
      const j = await call('GET', `${id}/values/${q(`${tab}!A2:${LAST_COLUMN}`)}`);
      return j.values || [];
    },
    /** Rewrites whole rows in place: updates = [{ rowIndex, values }]. */
    async updateRows(id, tab, updates) {
      if (!updates.length) return;
      await call('POST', `${id}/values:batchUpdate`, {
        valueInputOption: 'RAW', // text stays text: no formulas, no "0042" turning into 42
        data: updates.map(u => ({ range: `${tab}!A${u.rowIndex}:${LAST_COLUMN}${u.rowIndex}`, values: [u.values] })),
      });
    },
    async appendRows(id, tab, rows) {
      if (!rows.length) return;
      await call('POST', `${id}/values/${q(`${tab}!A:A`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { values: rows });
    },
  };
}
