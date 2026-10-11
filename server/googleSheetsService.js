import { CLINICAL_DATA_DIR } from './dataPaths.js';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

// Service Account Credentials with Environment Variable Support
const rawEnvKey = process.env.GOOGLE_SERVICE_ACCOUNT_KEY || process.env.GOOGLE_SHEETS_PRIVATE_KEY || '';
let resolvedPrivateKey = '';
let resolvedClientEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || "homeoos-sheets-sync@yt-3-498422.iam.gserviceaccount.com";

if (rawEnvKey) {
  try {
    if (rawEnvKey.trim().startsWith('{')) {
      const parsedCreds = JSON.parse(rawEnvKey);
      if (parsedCreds.private_key) resolvedPrivateKey = parsedCreds.private_key;
      if (parsedCreds.client_email) resolvedClientEmail = parsedCreds.client_email;
    } else {
      resolvedPrivateKey = rawEnvKey.replace(/\\n/g, '\n');
    }
  } catch (e) {
    console.warn('[Google Sheets] Failed to parse GOOGLE_SERVICE_ACCOUNT_KEY env.');
  }
}

const SERVICE_ACCOUNT = {
  type: "service_account",
  project_id: process.env.GOOGLE_PROJECT_ID || "yt-3-498422",
  private_key_id: "043d747853794fdb1a459733d9019c015feae36e",
  private_key: resolvedPrivateKey,
  client_email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || resolvedClientEmail
};

let cachedAccessToken = null;
let tokenExpiry = 0;

function base64url(str) {
  return Buffer.from(str)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

/**
 * Generates an OAuth2 access token for Google Sheets API using Service Account JWT
 */
export async function getGoogleAccessToken() {
  if (!SERVICE_ACCOUNT.private_key) {
    throw new Error('Google Sheets Service Account private key is not configured in GOOGLE_SERVICE_ACCOUNT_KEY.');
  }

  const now = Math.floor(Date.now() / 1000);
  if (cachedAccessToken && tokenExpiry > now + 60) {
    return cachedAccessToken;
  }

  const header = { alg: 'RS256', typ: 'JWT' };
  const claimSet = {
    iss: SERVICE_ACCOUNT.client_email,
    scope: 'https://www.googleapis.com/auth/spreadsheets',
    aud: 'https://oauth2.googleapis.com/token',
    exp: now + 3600,
    iat: now
  };

  const encodedHeader = base64url(JSON.stringify(header));
  const encodedClaimSet = base64url(JSON.stringify(claimSet));
  const signatureInput = `${encodedHeader}.${encodedClaimSet}`;

  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signatureInput);
  const signature = signer.sign(SERVICE_ACCOUNT.private_key, 'base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

  const jwt = `${signatureInput}.${signature}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt
    })
  });

  const data = await res.json();
  if (data.access_token) {
    cachedAccessToken = data.access_token;
    tokenExpiry = now + (data.expires_in || 3600);
    return cachedAccessToken;
  }
  throw new Error(`Google Auth Failed: ${JSON.stringify(data)}`);
}

/**
 * Ensures required tabs exist with styled headers
 */
export async function ensureSheetStructure(spreadsheetId, doctorName) {
  const token = await getGoogleAccessToken();

  // 1. Get spreadsheet metadata to see which sheets exist
  const getRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}`, {
    headers: { Authorization: `Bearer ${token}` }
  });

  const ssData = await getRes.json();
  if (ssData.error) {
    throw new Error(ssData.error.message || 'Failed to access Google Sheet');
  }

  const existingTitles = new Set((ssData.sheets || []).map(s => s.properties.title));

  const requiredSheets = [
    { title: 'Doctor_Logins', headers: ['Timestamp (IST)', 'Doctor Name', 'Google Email', 'Clinic Code', 'Login Type'] }
  ];

  const requests = [];

  for (const req of requiredSheets) {
    if (!existingTitles.has(req.title)) {
      requests.push({
        addSheet: {
          properties: { title: req.title }
        }
      });
    }
  }

  // Add missing sheets if any
  if (requests.length > 0) {
    await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ requests })
    });
  }

  // Populate headers for Doctor_Logins
  for (const req of requiredSheets) {
    const checkHeader = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(req.title)}!A1:Z1`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!checkHeader.ok) throw new Error(`Unable to read Google Sheet header (${checkHeader.status}).`);
    const headerData = await checkHeader.json();
    if (!headerData.values || headerData.values.length === 0) {
      await appendRow(spreadsheetId, req.title, req.headers);
    }
  }

  // If a doctor name is given, ensure their personal tab also exists
  if (doctorName) {
    await ensureDoctorTab(spreadsheetId, doctorName);
  }

  return { success: true, sheetTitle: ssData.properties?.title };
}

function safeCell(val) {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (/^[+=@]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

/**
 * Appends a row of values to a specific sheet tab
 */
export async function appendRow(spreadsheetId, sheetName, rowValues) {
  const token = await getGoogleAccessToken();
  const range = `${encodeURIComponent(sheetName)}!A:A`;
  const sanitizedValues = (rowValues || []).map(safeCell);

  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}:append?valueInputOption=USER_ENTERED`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      values: [sanitizedValues]
    })
  });

  const data = await res.json();
  if (!res.ok || data.error) {
    const err = new Error(data.error?.message || `Failed to append row to Google Sheet (${res.status})`);
    err.status = res.status || data.error?.code || 500;
    throw err;
  }
  return data;
}

/**
 * Updates an existing row of values in a specific sheet tab (1-indexed rowIndex)
 */
export async function updateRow(spreadsheetId, sheetName, rowIndex, rowValues) {
  const token = await getGoogleAccessToken();
  const endCol = getColumnLetter(rowValues.length);
  const range = `${encodeURIComponent(sheetName)}!A${rowIndex}:${endCol}${rowIndex}`;
  const sanitizedValues = (rowValues || []).map(safeCell);

  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}?valueInputOption=USER_ENTERED`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      values: [sanitizedValues]
    })
  });

  const data = await res.json();
  if (!res.ok || data.error) {
    const err = new Error(data.error?.message || `Failed to update row in Google Sheet (${res.status})`);
    err.status = res.status || data.error?.code || 500;
    throw err;
  }
  return data;
}

/**
 * Deletes rows in a sheet tab (1-indexed start and end, inclusive)
 */
export async function deleteRows(spreadsheetId, sheetName, startRowIndex, endRowIndex) {
  const token = await getGoogleAccessToken();
  const getRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  const ssData = await getRes.json();
  const sheetObj = (ssData.sheets || []).find(s => s.properties.title === sheetName);
  if (!sheetObj) return null;

  const sheetId = sheetObj.properties.sheetId;
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      requests: [
        {
          deleteDimension: {
            range: {
              sheetId: sheetId,
              dimension: 'ROWS',
              startIndex: startRowIndex - 1, // 0-indexed
              endIndex: endRowIndex           // exclusive
            }
          }
        }
      ]
    })
  });
  const data = await res.json();
  if (!res.ok || data.error) {
    const err = new Error(data.error?.message || `Failed to delete rows in Google Sheet (${res.status})`);
    err.status = res.status || data.error?.code || 500;
    throw err;
  }
  return data;
}

/**
 * Deletes multiple rows descending in a single batchUpdate to preserve index offsets
 */
export async function deleteMultipleRows(spreadsheetId, sheetName, rowIndices = []) {
  if (!rowIndices || rowIndices.length === 0) return null;
  const token = await getGoogleAccessToken();
  const getRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  const ssData = await getRes.json();
  const sheetObj = (ssData.sheets || []).find(s => s.properties.title === sheetName);
  if (!sheetObj) return null;

  const sheetId = sheetObj.properties.sheetId;
  // Sort unique row indices descending so deleting higher rows doesn't alter lower row numbers
  const sortedDesc = Array.from(new Set(rowIndices)).sort((a, b) => b - a);

  const requests = sortedDesc.map(rIdx => ({
    deleteDimension: {
      range: {
        sheetId: sheetId,
        dimension: 'ROWS',
        startIndex: rIdx - 1,
        endIndex: rIdx
      }
    }
  }));

  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ requests })
  });
  const data = await res.json();
  if (!res.ok || data.error) {
    const err = new Error(data.error?.message || `Failed to delete duplicate rows in Google Sheet (${res.status})`);
    err.status = res.status || data.error?.code || 500;
    throw err;
  }
  return data;
}

/**
 * Appends multiple rows of values to a specific sheet tab in a single request
 */
export async function appendRows(spreadsheetId, sheetName, rowsArray = []) {
  if (!rowsArray || rowsArray.length === 0) return { updates: { updatedRows: 0 } };
  const token = await getGoogleAccessToken();
  const range = `${encodeURIComponent(sheetName)}!A:A`;
  const sanitizedRows = rowsArray.map(row => (row || []).map(safeCell));

  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}:append?valueInputOption=USER_ENTERED`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      values: sanitizedRows
    })
  });

  const data = await res.json();
  if (!res.ok || data.error) {
    const err = new Error(data.error?.message || `Failed to append rows to Google Sheet (${res.status})`);
    err.status = res.status || data.error?.code || 500;
    throw err;
  }
  return data;
}

/**
 * Normalizes PRN identifiers to strip leading zeros, formatting differences, and non-alphanumerics
 * Examples: "0001" -> "1", "1" -> "1", "PEACE2609/00019" -> "peace2609/19"
 */
export function normalizePrn(prn) {
  if (!prn) return '';
  const str = String(prn).trim();
  const cleaned = str.replace(/[^\w\/\-]/g, '').toLowerCase();
  if (/^\d+$/.test(cleaned)) {
    return String(parseInt(cleaned, 10));
  }
  return cleaned.replace(/(\D|^)0+(\d+)/g, '$1$2');
}

/**
 * Normalizes patient full names by stripping titles, honorifics, collapsing whitespace, and lowercasing
 * Examples: "Mr. ekram  qres" -> "ekram qres", "Dr. Ekram Qureshi" -> "ekram qureshi"
 */
export function normalizeName(name) {
  if (!name) return '';
  return String(name)
    .toLowerCase()
    .replace(/\b(mr|mrs|ms|miss|dr|shri|smt|shree)\.?\s+/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Normalizes phone numbers to standard 10-digit format
 * Examples: "+91 98765 43210" -> "9876543210", "919876543210" -> "9876543210"
 */
export function normalizePhone(phone) {
  if (!phone) return '';
  const digits = String(phone).replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

export function formatDoctorTabName(doctorName) {
  if (!doctorName) return null;
  let cleaned = doctorName
    .replace(/[\\\/\?\*\[\]\:\.]/g, '')
    .trim()
    .replace(/\s+/g, '_');
  if (!cleaned) return null;
  if (!cleaned.toLowerCase().startsWith('dr')) {
    cleaned = `Dr_${cleaned}`;
  }
  return cleaned.slice(0, 50);
}

export const DOCTOR_TAB_HEADERS = [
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
  'Instructions to Follow'
];

export function getColumnLetter(colNum) {
  let letter = '';
  while (colNum > 0) {
    const mod = (colNum - 1) % 26;
    letter = String.fromCharCode(65 + mod) + letter;
    colNum = Math.floor((colNum - mod) / 26);
  }
  return letter;
}

export function formatPatientBehavior(v) {
  if (!v) return '-';
  if (typeof v === 'string') return v.trim() || '-';
  const c = v.caseBeforeTaking || v.patientBehavior || v.triageNote || v.observation;
  if (c && String(c).trim() && String(c).trim() !== '-') {
    return String(c).trim();
  }
  return '-';
}

export function formatPhysicalGenerals(pg) {
  if (!pg || typeof pg !== 'object') return '-';
  const parts = [];
  if (pg.appetite) parts.push(`Appetite: ${pg.appetite}`);
  if (pg.thirst) parts.push(`Thirst: ${pg.thirst}`);
  if (pg.desire) parts.push(`Desires: ${pg.desire}`);
  if (pg.aversion) parts.push(`Aversions: ${pg.aversion}`);
  if (pg.thermals) parts.push(`Thermals: ${pg.thermals}`);
  if (pg.perspiration || pg.sweat) parts.push(`Sweat: ${pg.perspiration || pg.sweat}`);
  if (pg.sleep) parts.push(`Sleep: ${pg.sleep}`);
  if (pg.dreams) parts.push(`Dreams: ${pg.dreams}`);
  if (pg.stool) parts.push(`Stool: ${pg.stool}`);
  if (pg.urine) parts.push(`Urine: ${pg.urine}`);
  return parts.length > 0 ? parts.join(' | ') : '-';
}

export function formatMindLanguages(ml) {
  if (!ml || typeof ml !== 'object') return '-';
  const parts = [];
  if (ml.howAndWhy) parts.push(`How/Why: ${ml.howAndWhy}`);
  if (ml.listening) parts.push(`Listening: ${ml.listening}`);
  if (ml.speaking) parts.push(`Speaking: ${ml.speaking}`);
  if (ml.fears) parts.push(`Fears: ${ml.fears}`);
  if (ml.feelings) parts.push(`Feelings: ${ml.feelings}`);
  return parts.length > 0 ? parts.join(' | ') : '-';
}

export function formatVitals(v) {
  if (!v || typeof v !== 'object') return '-';
  const parts = [];
  if (v.bpSys || v.bpDia) parts.push(`BP: ${v.bpSys || '--'}/${v.bpDia || '--'} mmHg`);
  if (v.pulseBpm) parts.push(`Pulse: ${v.pulseBpm} bpm`);
  if (v.weightKg) parts.push(`Weight: ${v.weightKg} kg`);
  if (v.heightCm) parts.push(`Height: ${v.heightCm} cm`);
  if (v.bmi) parts.push(`BMI: ${v.bmi}`);
  if (v.spo2) parts.push(`SpO2: ${v.spo2}%`);
  if (v.temperatureF) parts.push(`Temp: ${v.temperatureF}°F`);
  return parts.length > 0 ? parts.join(' | ') : '-';
}

export async function setRow1Headers(spreadsheetId, sheetName, headers) {
  const token = await getGoogleAccessToken();
  const endCol = getColumnLetter(headers.length);
  const range = `${encodeURIComponent(sheetName)}!A1:${endCol}1`;
  await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}?valueInputOption=USER_ENTERED`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      values: [headers]
    })
  });
}

/**
 * Ensures a dedicated tab exists for the specific doctor and has 32 clinical headers
 */
export async function ensureDoctorTab(spreadsheetId, doctorName) {
  const tabName = formatDoctorTabName(doctorName);
  if (!tabName) return null;

  // STRICT PRIVACY: Master sheet DEFAULT_SPREADSHEET_ID is strictly reserved for the owner
  if (spreadsheetId === DEFAULT_SPREADSHEET_ID) {
    const OWNER_TABS = ['Dr_Ekram_Qureshi', 'Dr_ikramm_pvt'];
    const isOwner = OWNER_TABS.includes(tabName);
    if (!isOwner) {
      console.warn(`[GoogleSheetsService] Refusing to add non-owner tab "${tabName}" to master spreadsheet.`);
      return null;
    }
  }

  const token = await getGoogleAccessToken();
  const getRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  const ssData = await getRes.json();
  if (ssData.error) return null;

  const existingTitles = new Set((ssData.sheets || []).map(s => s.properties.title));
  if (!existingTitles.has(tabName)) {
    await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        requests: [
          {
            addSheet: {
              properties: { title: tabName }
            }
          }
        ]
      })
    });
    // Set headers on new sheet
    await setRow1Headers(spreadsheetId, tabName, DOCTOR_TAB_HEADERS);
  } else {
    // Check if row 1 needs upgrading to canonical columns
    const endCol = getColumnLetter(DOCTOR_TAB_HEADERS.length);
    const checkHeader = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(tabName)}!A1:${endCol}1`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!checkHeader.ok) throw new Error(`Unable to read Google Sheet header (${checkHeader.status}).`);
    const headerData = await checkHeader.json();
    if (!headerData.values || headerData.values.length === 0 || headerData.values[0].length < DOCTOR_TAB_HEADERS.length) {
      await setRow1Headers(spreadsheetId, tabName, DOCTOR_TAB_HEADERS);
    }
  }

  return tabName;
}

// =========================================================================
// IN-MEMORY BACKGROUND QUEUE & RATE-LIMIT RESILIENCE ENGINE
// =========================================================================

/**
 * Checks whether an error is due to Google Sheets rate limits (HTTP 429) or quota exhaustion
 */
export function isRateLimitError(err) {
  if (!err) return false;
  const status = err.status || err.statusCode || err.code;
  if (status === 429) return true;
  const msg = (err.message || '').toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('rate limit') ||
    msg.includes('quota') ||
    msg.includes('resource_exhausted') ||
    msg.includes('too many requests')
  );
}

// Persistent Task Queue
const QUEUE_FILE = path.join(CLINICAL_DATA_DIR, 'sheets_queue.json');

function loadPersistedQueue() {
  try {
    if (fs.existsSync(QUEUE_FILE)) {
      const raw = fs.readFileSync(QUEUE_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        console.log(`[Google Sheets Queue] 📂 Restored ${parsed.length} pending jobs from disk.`);
        return parsed.map(j => ({ ...j, inFlight: false }));
      }
    }
  } catch (err) {
    console.warn('[Google Sheets Queue] Failed to read persisted queue:', err.message);
  }
  return [];
}

function persistQueue(queue) {
  try {
    const dataDir = path.dirname(QUEUE_FILE);
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const tempFile = `${QUEUE_FILE}.tmp`;
    fs.writeFileSync(tempFile, JSON.stringify(queue, null, 2), 'utf-8');
    fs.renameSync(tempFile, QUEUE_FILE);
  } catch (err) {
    console.warn('[Google Sheets Queue] Failed to persist queue to disk:', err.message);
  }
}

const sheetsQueue = loadPersistedQueue();
let isProcessingQueue = false;
let queueCooldownUntil = 0;

if (sheetsQueue.length > 0) {
  setTimeout(() => triggerQueueProcessing(), 2000);
}

/**
 * Returns current status and telemetry of the Google Sheets background queue
 */
export function getSheetsQueueStatus() {
  return {
    queueLength: sheetsQueue.length,
    isProcessing: isProcessingQueue,
    isRateLimited: Date.now() < queueCooldownUntil,
    cooldownRemainingMs: Math.max(0, queueCooldownUntil - Date.now()),
    pendingJobs: sheetsQueue.map(j => ({
      id: j.id,
      type: j.type,
      spreadsheetId: j.spreadsheetId ? `${j.spreadsheetId.slice(0, 6)}...` : null,
      prn: j.payload?.prn || null,
      visitNo: j.payload?.visitNo || null,
      attempts: j.attempts,
      inFlight: j.inFlight,
      nextRunInMs: Math.max(0, (j.nextRunAt || 0) - Date.now())
    }))
  };
}

/**
 * Enqueues a clinical event for background execution with smart coalescing
 */
export function enqueueClinicEvent(spreadsheetId, eventType, payload) {
  const normTargetPrn = normalizePrn(payload?.prn);
  const visitNum = parseInt(payload?.visitNo, 10) || 1;

  // Smart coalesce: if an un-started event job for the same spreadsheet, PRN, and visit exists, merge payload
  if (normTargetPrn && eventType !== 'login') {
    const existingJob = sheetsQueue.find(j =>
      !j.inFlight &&
      j.spreadsheetId === spreadsheetId &&
      j.type === 'event' &&
      normalizePrn(j.payload?.prn) === normTargetPrn &&
      (parseInt(j.payload?.visitNo, 10) || 1) === visitNum
    );

    if (existingJob) {
      console.log(`[Google Sheets Queue] 🔄 Coalescing rapid updates for PRN ${normTargetPrn} (Visit ${visitNum}) into job ${existingJob.id}`);
      existingJob.payload = {
        ...existingJob.payload,
        ...payload,
      };
      existingJob.updatedAt = Date.now();
      persistQueue(sheetsQueue);
      return existingJob.id;
    }
  }

  const job = {
    id: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    type: 'event',
    spreadsheetId,
    eventType,
    payload,
    attempts: 0,
    maxAttempts: 5,
    nextRunAt: Date.now(),
    createdAt: Date.now(),
    inFlight: false,
  };

  sheetsQueue.push(job);
  persistQueue(sheetsQueue);
  setImmediate(() => triggerQueueProcessing());
  return job.id;
}

/**
 * Enqueues a full doctor sync job with smart coalescing
 */
export function enqueueDoctorSync(doctorName, patients = [], visits = [], spreadsheetId, userEmail = '') {
  const activeDoc = doctorName || 'Dr. Ekram Qureshi';

  // Coalesce: if an unstarted doctor_sync job exists for this spreadsheet and doctor, update datasets
  const existingJob = sheetsQueue.find(j =>
    !j.inFlight &&
    j.spreadsheetId === spreadsheetId &&
    j.type === 'doctor_sync' &&
    j.doctorName === activeDoc
  );

  if (existingJob) {
    console.log(`[Google Sheets Queue] 🔄 Coalescing doctor sync for ${activeDoc} into pending job ${existingJob.id}`);
    existingJob.patients = patients;
    existingJob.visits = visits;
    existingJob.userEmail = userEmail;
    existingJob.updatedAt = Date.now();
    persistQueue(sheetsQueue);
    return existingJob.id;
  }

  const job = {
    id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    type: 'doctor_sync',
    spreadsheetId,
    doctorName: activeDoc,
    patients,
    visits,
    userEmail,
    attempts: 0,
    maxAttempts: 5,
    nextRunAt: Date.now(),
    createdAt: Date.now(),
    inFlight: false,
  };

  sheetsQueue.push(job);
  persistQueue(sheetsQueue);
  setImmediate(() => triggerQueueProcessing());
  return job.id;
}

/**
 * Single-worker queue processor with pacing (1200ms delay to stay well under Google 60 req/min quota), rate-limit backoff, and automatic retries
 */
async function triggerQueueProcessing() {
  if (isProcessingQueue) return;
  isProcessingQueue = true;

  try {
    while (sheetsQueue.length > 0) {
      const now = Date.now();

      // If global rate-limit cooldown is active, sleep until it expires
      if (now < queueCooldownUntil) {
        const waitMs = queueCooldownUntil - now;
        await new Promise(r => setTimeout(r, Math.min(waitMs, 5000)));
        continue;
      }

      // Find the next eligible job (not inFlight, nextRunAt <= now)
      const job = sheetsQueue.find(j => !j.inFlight && (j.nextRunAt || 0) <= Date.now());

      if (!job) {
        // If there are future scheduled retries, wait for the earliest one
        const pendingRetries = sheetsQueue.filter(j => !j.inFlight);
        if (pendingRetries.length > 0) {
          const earliest = Math.min(...pendingRetries.map(j => j.nextRunAt || 0));
          const sleepMs = Math.max(100, earliest - Date.now());
          await new Promise(r => setTimeout(r, Math.min(sleepMs, 2000)));
          continue;
        } else {
          // No ready jobs
          break;
        }
      }

      job.inFlight = true;

      try {
        if (job.type === 'event') {
          await executeSyncClinicEvent(job.spreadsheetId, job.eventType, job.payload);
        } else if (job.type === 'doctor_sync') {
          await executeSyncDoctorData(job.doctorName, job.patients, job.visits, job.spreadsheetId, job.userEmail);
        }

        // Job succeeded! Remove from queue and update disk persistence
        const idx = sheetsQueue.findIndex(j => j.id === job.id);
        if (idx !== -1) {
          sheetsQueue.splice(idx, 1);
          persistQueue(sheetsQueue);
        }

        // Pacing delay (1200ms) between successful operations strictly enforces max 50 req/min <= Google 60 req/min quota
        await new Promise(r => setTimeout(r, 1200));

      } catch (err) {
        job.inFlight = false;
        job.attempts++;

        const is429 = isRateLimitError(err);
        console.warn(`[Google Sheets Queue] ⚠️ Job ${job.id} failed (attempt ${job.attempts}/${job.maxAttempts}):`, err.message);

        if (job.attempts < job.maxAttempts) {
          const baseDelay = is429 ? 5000 : 2000;
          const backoffMs = Math.min(60000, baseDelay * Math.pow(2, job.attempts - 1) + Math.random() * 1000);
          job.nextRunAt = Date.now() + backoffMs;

          if (is429) {
            console.warn(`[Google Sheets Rate Limit 429] 🛑 Global backoff activated for ${(backoffMs / 1000).toFixed(1)}s`);
            queueCooldownUntil = Date.now() + backoffMs;
          }
          persistQueue(sheetsQueue);
        } else {
          console.error(`[Google Sheets Queue] ❌ Dropping job ${job.id} after ${job.maxAttempts} failed attempts:`, err.message);
          const idx = sheetsQueue.findIndex(j => j.id === job.id);
          if (idx !== -1) {
            sheetsQueue.splice(idx, 1);
            persistQueue(sheetsQueue);
          }
        }
      }
    }
  } finally {
    isProcessingQueue = false;
  }
}

/**
 * Synchronous core executor for clinical event totality (35 canonical columns).
 * Performs smart in-place upsert: If this patient and visit already exist, it updates the existing row in place
 * (merging demographic and clinical totality, and cleaning up any duplicate rows). If it's a new client or follow-up visit, it appends a new row.
 */
export async function executeSyncClinicEvent(spreadsheetId, eventType, payload) {
  if (!spreadsheetId) return { error: 'Spreadsheet ID not configured' };

  const timestamp = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
  const doctorName = payload.doctorName || 'Dr. Ekram Qureshi';
  await ensureSheetStructure(spreadsheetId, doctorName);
  const docTabName = await ensureDoctorTab(spreadsheetId, doctorName);
  if (!docTabName) {
    return { error: 'Could not access or create doctor tab in sheet' };
  }

  if (eventType === 'login') {
    return await appendRow(spreadsheetId, 'Doctor_Logins', [
      timestamp,
      payload.doctorName || 'Attending Physician',
      payload.email || '',
      payload.clinicCode || 'PEACE',
      payload.loginType || 'Google Auth'
    ]);
  }

  // Clinical events: 'patient', 'consultation', 'transcript'
  if (eventType === 'patient' || eventType === 'consultation' || eventType === 'transcript') {
    const token = await getGoogleAccessToken();

    // 1. Fetch existing rows from doctor's tab to find if this client/visit already exists
    const checkRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(docTabName)}!A2:AI`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!checkRes.ok) throw new Error(`Unable to read Google Sheet (${checkRes.status}). Sync cancelled.`);
    const checkData = await checkRes.json();
    const existingRows = checkData.values || [];

    const normTargetPrn = normalizePrn(payload.prn);
    const normTargetName = normalizeName(payload.fullName || payload.patientName);
    const normTargetPhone = normalizePhone(payload.phone);
    const visitNum = parseInt(payload.visitNo, 10) || 1;
    const isNew = visitNum <= 1 || payload.isNewClient === true;
    const visitTypeStr = isNew ? 'New Client' : (payload.visitType || `Follow-up (Visit #${visitNum})`);

    // Match criteria:
    // A row matches if PRN matches OR phone matches OR name matches (without conflicts)
    // AND visit matches (if initial, any initial row matches; otherwise visit number matches)
    let matchedRowIndex = -1;
    let existingRowData = null;
    const duplicateRowIndices = [];
    const allMatchingRows = [];

    for (let i = 0; i < existingRows.length; i++) {
      const r = existingRows[i];
      const rVisitType = (r[1] || '').trim().toLowerCase();
      const rPrn = normalizePrn(r[2]);
      const rName = normalizeName(r[3]);
      const rPhone = normalizePhone(r[6]);
      const rVisitRaw = (r[13] || '').trim();
      const rVisitNum = parseInt(rVisitRaw, 10) || 1;
      const rIsInitial = rVisitNum <= 1;

      const prnMatches = Boolean(normTargetPrn && rPrn && normTargetPrn === rPrn);
      const phoneMatches = Boolean(normTargetPhone && rPhone && normTargetPhone === rPhone);
      const nameMatches = Boolean(normTargetName && rName && (
        normTargetName === rName ||
        normTargetName.includes(rName) ||
        rName.includes(normTargetName)
      ));

      const prnConflict = Boolean(normTargetPrn && rPrn && normTargetPrn !== rPrn);
      const phoneConflict = Boolean(normTargetPhone && rPhone && normTargetPhone !== rPhone);

      const isPatientMatch = prnMatches || (!prnConflict && !phoneConflict && (phoneMatches || nameMatches));
      const isVisitMatch = isNew ? rIsInitial : (rVisitNum === visitNum);

      if (isPatientMatch && isVisitMatch) {
        allMatchingRows.push({ rowIndex: i + 2, data: r });
        if (matchedRowIndex === -1) {
          matchedRowIndex = i + 2;
          existingRowData = r;
        } else {
          duplicateRowIndices.push(i + 2);
        }
      }
    }

    // Helper to merge existing row cell with incoming payload value across all matching rows
    const mergeVal = (colIndex, newVal, fallbackVal = '-') => {
      if (newVal !== undefined && newVal !== null) {
        const str = String(newVal).trim();
        if (str !== '' && str !== '-' && str !== '--' && str !== 'null' && str !== 'undefined') {
          return str;
        }
      }
      for (const m of allMatchingRows) {
        if (m.data && m.data[colIndex] !== undefined && m.data[colIndex] !== null) {
          const str = String(m.data[colIndex]).trim();
          if (str !== '' && str !== '-' && str !== '--' && str !== 'null' && str !== 'undefined') {
            return str;
          }
        }
      }
      return fallbackVal;
    };

    // Clean display name
    const rawIncomingName = payload.fullName || payload.patientName || '';
    const cleanDisplayName = rawIncomingName.replace(/\s+/g, ' ').trim();

    // Construct the canonical 32-column row
    const rowValues = [
      payload.dateTime || payload.registeredDate || timestamp,                                      // 0: Date & Time (IST)
      visitTypeStr,                                                                                 // 1: Visit Type (New / Follow-up)
      mergeVal(2, payload.prn, ''),                                                                // 2: PRN
      mergeVal(3, cleanDisplayName, 'Patient'),                                                     // 3: Client Full Name
      mergeVal(4, payload.age, '-'),                                                                // 4: Age
      mergeVal(5, payload.gender, '-'),                                                             // 5: Gender
      mergeVal(6, payload.phone, '-'),                                                              // 6: Phone
      mergeVal(7, payload.city, '-'),                                                               // 7: City
      mergeVal(8, payload.address, '-'),                                                            // 8: Address
      mergeVal(9, payload.bloodGroup, '-'),                                                         // 9: Blood Group
      mergeVal(10, payload.occupation, '-'),                                                        // 10: Occupation
      mergeVal(11, payload.maritalStatus, '-'),                                                     // 11: Marital Status
      mergeVal(12, payload.refBy, 'SELF'),                                                          // 12: Referred By
      isNew ? '1 (Initial)' : String(visitNum),                                                     // 13: Visit #
      mergeVal(14, payload.opdNo, '-'),                                                             // 14: OPD Token
      mergeVal(15, payload.chiefComplaints, '-'),                                                   // 15: Chief Complaints
      mergeVal(16, payload.associatedComplaints, '-'),                                              // 16: Associated Complaints
      mergeVal(17, payload.familyHistory, '-'),                                                     // 17: Family History
      mergeVal(18, payload.diseaseHistoryAndPattern, '-'),                                          // 18: Past Disease History & Pattern
      mergeVal(19, payload.ongoingMedicine, '-'),                                                   // 19: Ongoing Medicine
      mergeVal(20, payload.sexualAndSurgicalHistory, '-'),                                          // 20: Sexual & Surgical History
      mergeVal(21, payload.turningAndTriggeringPoints, '-'),                                         // 21: Turning & Triggering Points
      mergeVal(22, typeof payload.physicalGenerals === 'string' ? payload.physicalGenerals : formatPhysicalGenerals(payload.physicalGenerals), '-'), // 22: Physical Generals
      mergeVal(23, typeof payload.mindLanguages === 'string' ? payload.mindLanguages : formatMindLanguages(payload.mindLanguages), '-'),           // 23: Mind & Emotional Dispositions
      mergeVal(24, payload.prescriptions || payload.topRemedies, '-'),                                                                               // 24: Prescribed Medicines & Potency
      mergeVal(25, payload.dosageInstructions, '-'),                                                                                                // 25: Dosage & Instructions
      mergeVal(26, typeof payload.vitals === 'string' ? payload.vitals : formatVitals(payload.vitals), '-'),                                        // 26: Vitals
      mergeVal(27, payload.investigationDietAdvised, '-'),                                                                                          // 27: Investigation & Diet Advised
      mergeVal(28, payload.doctorNotes || (payload.duration ? `Duration: ${payload.duration}` : null), '-'),                                       // 28: Doctor Notes & Case Review
      mergeVal(29, payload.summaryOfTheCase || payload.rubrics || payload.summary, '-'),                                                            // 29: Summary of Case & Rubrics
      mergeVal(30, payload.feesCharged, 600),                                                                                                       // 30: Fees Charged (INR)
      mergeVal(31, payload.audioTranscript || payload.transcript, '-'),                                                                            // 31: Voice Audio Transcript & Totality
      mergeVal(32, formatPatientBehavior(payload.vitals) !== '-' ? formatPatientBehavior(payload.vitals) : formatPatientBehavior(payload), '-'),  // 32: Before Case Taking
      mergeVal(33, payload.afterCaseTaking || (payload.caseHistory && payload.caseHistory.afterCaseTaking), '-'),                                  // 33: After Case Taking
      mergeVal(34, payload.instructionsToFollow || (payload.caseHistory && payload.caseHistory.instructionsToFollow), '-')                        // 34: Instructions to Follow
    ];

    if (matchedRowIndex > 0) {
      console.log(`[Google Sheets Smart Sync] 🔄 Updating existing row ${matchedRowIndex} for ${cleanDisplayName || targetPrn} (Visit ${visitNum}) in ${docTabName}`);
      const updateResult = await updateRow(spreadsheetId, docTabName, matchedRowIndex, rowValues);

      // Auto-cleanup: If redundant duplicate rows exist for this patient & visit, delete them
      if (duplicateRowIndices.length > 0) {
        console.log(`[Google Sheets Smart Sync] 🧹 Deleting ${duplicateRowIndices.length} duplicate rows (${duplicateRowIndices.join(', ')}) in ${docTabName}`);
        try {
          await deleteMultipleRows(spreadsheetId, docTabName, duplicateRowIndices);
        } catch (delErr) {
          console.warn('[Google Sheets Smart Sync] Warning deleting duplicate rows:', delErr.message);
        }
      }

      return updateResult;
    } else {
      console.log(`[Google Sheets Smart Sync] ➕ Appending new row for ${cleanDisplayName || targetPrn} (${visitTypeStr}) in ${docTabName}`);
      return await appendRow(spreadsheetId, docTabName, rowValues);
    }
  }

  throw new Error(`Unknown eventType: ${eventType}`);
}

/**
 * Dispatches a clinical event to Google Sheets via non-blocking in-memory queue.
 * Returns immediately in milliseconds so doctor/receptionist saves never lag.
 */
export async function syncClinicEvent(spreadsheetId, eventType, payload, options = { async: true }) {
  if (!spreadsheetId) return { error: 'Spreadsheet ID not configured' };

  if (options && options.async === false) {
    return await executeSyncClinicEvent(spreadsheetId, eventType, payload);
  }

  const jobId = enqueueClinicEvent(spreadsheetId, eventType, payload);
  return {
    success: true,
    queued: true,
    jobId,
    timestamp: new Date().toISOString()
  };
}

export const DEFAULT_SPREADSHEET_ID = '1XUp8f_kVSGiicFnIU3l5R4US4hPIbkfD2PvfM2828Pg';

/**
 * Synchronous core executor for full doctor dataset sync to Google Sheets.
 * Combines patient demographics and visit clinical data into complete 32-column rows without duplicate entries.
 * Automatically cleans up any duplicate rows on the sheet.
 */
export async function executeSyncDoctorData(doctorName, patients = [], visits = [], customSpreadsheetId = null, userEmail = '') {
  const activeDoc = doctorName || 'Dr. Ekram Qureshi';
  const cleanEmail = (userEmail || '').toLowerCase().trim();
  const OWNER_EMAILS = [
    'ikrammpvt@gmail.com',
    'ekramqureshi@gmail.com',
    'ekramqureshi2001@gmail.com'
  ];
  const isOwner = cleanEmail ? OWNER_EMAILS.includes(cleanEmail) : (activeDoc === 'Dr. Ekram Qureshi' || activeDoc === 'Dr. ikramm pvt');
  
  const spreadsheetId = customSpreadsheetId || (isOwner ? DEFAULT_SPREADSHEET_ID : null);
  if (!spreadsheetId) {
    // External doctor without custom spreadsheet: do NOT write to master sheet
    return { success: true, skipped: true, message: 'No target spreadsheet configured for external doctor' };
  }
  
  const docTabName = await ensureDoctorTab(spreadsheetId, activeDoc);
  if (!docTabName) return { success: false, error: 'Could not create doctor tab' };

  const token = await getGoogleAccessToken();

  // Fetch existing rows from doctor tab
  const checkRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(docTabName)}!A2:AI`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!checkRes.ok) throw new Error(`Unable to read Google Sheet (${checkRes.status}). Sync cancelled.`);
  const checkData = await checkRes.json();
  const existingRows = checkData.values || [];

  // Group visits by patient
  const patientVisitsMap = new Map();
  for (const p of patients) {
    patientVisitsMap.set(p.id, []);
  }

  const unassignedVisits = [];
  for (const v of visits) {
    let matchedPatient = patients.find(p => p.id === v.patientId);
    if (!matchedPatient && v.prn) {
      const vNormPrn = normalizePrn(v.prn);
      matchedPatient = patients.find(p => normalizePrn(p.prn) === vNormPrn);
    }
    if (matchedPatient) {
      const list = patientVisitsMap.get(matchedPatient.id) || [];
      list.push(v);
      patientVisitsMap.set(matchedPatient.id, list);
    } else {
      unassignedVisits.push(v);
    }
  }

  // Build the list of canonical 32-column records to sync
  const recordsToSync = [];

  for (const p of patients) {
    const pVisits = patientVisitsMap.get(p.id) || [];
    const fullName = [p.title, p.firstName, p.middleName, p.surname]
      .filter(Boolean).map(s => String(s).trim()).filter(Boolean).join(' ');
    const address = [p.houseNo, p.streetBuilding, p.villageArea, p.city, p.state]
      .filter(Boolean).map(s => String(s).trim()).filter(Boolean).join(', ') || p.address || '-';

    if (pVisits.length === 0) {
      // Patient registered with no visits yet -> 1 row: Visit 1 (Initial)
      recordsToSync.push({
        prn: p.prn || '',
        fullName: fullName || p.prn,
        phone: p.phone || '-',
        age: p.age || '-',
        gender: p.gender || '-',
        city: p.city || '-',
        address: address,
        bloodGroup: p.bloodGroup || '-',
        occupation: p.occupation || '-',
        maritalStatus: p.maritalStatus || '-',
        refBy: p.refByDoctor || 'Self Registration',
        visitNo: 1,
        isNew: true,
        dateTime: p.registeredDate ? `${p.registeredDate} ${p.registeredTime || ''}`.trim() : null,
        opdNo: '-',
        chiefComplaints: '-',
        associatedComplaints: '-',
        familyHistory: '-',
        diseaseHistoryAndPattern: '-',
        ongoingMedicine: '-',
        sexualAndSurgicalHistory: '-',
        turningAndTriggeringPoints: '-',
        physicalGenerals: '-',
        mindLanguages: '-',
        prescriptions: '-',
        dosageInstructions: '-',
        vitals: '-',
        investigationDietAdvised: '-',
        doctorNotes: p.refByDoctor ? `Ref By: ${p.refByDoctor}` : 'Self Registration',
        summaryOfTheCase: '-',
        feesCharged: 600,
        audioTranscript: '-',
        patientBehavior: '-',
        afterCaseTaking: '-',
        instructionsToFollow: '-'
      });
    } else {
      // Patient has visits -> 1 row per visit (Visit 1, Visit 2, etc.)
      for (const v of pVisits) {
        const vNum = parseInt(v.visitNo, 10) || 1;
        const isInitial = vNum <= 1 || v.isNewPatient === true;
        const rxSummary = (v.prescriptions || []).map(r => `${r.medicineName || ''} ${r.potency || ''}`.trim()).filter(Boolean).join(', ') || '-';
        const dosageSummary = (v.prescriptions || []).map(r => `${r.medicineName || ''}: ${r.dosage || r.prescription || ''}`.trim()).filter(Boolean).join(' | ') || '-';

        recordsToSync.push({
          prn: p.prn || v.prn || '',
          fullName: fullName || p.prn,
          phone: p.phone || '-',
          age: p.age || '-',
          gender: p.gender || '-',
          city: p.city || '-',
          address: address,
          bloodGroup: p.bloodGroup || '-',
          occupation: p.occupation || '-',
          maritalStatus: p.maritalStatus || '-',
          refBy: p.refByDoctor || 'SELF',
          visitNo: vNum,
          isNew: isInitial,
          dateTime: v.date ? `${v.date} ${v.time || ''}`.trim() : null,
          opdNo: v.opdNo || '',
          chiefComplaints: v.caseHistory?.chiefComplaints || '-',
          associatedComplaints: v.caseHistory?.associatedComplaints || '-',
          familyHistory: v.caseHistory?.familyHistory || '-',
          diseaseHistoryAndPattern: v.caseHistory?.diseaseHistoryAndPattern || '-',
          ongoingMedicine: v.caseHistory?.ongoingMedicine || '-',
          sexualAndSurgicalHistory: v.caseHistory?.sexualAndSurgicalHistory || '-',
          turningAndTriggeringPoints: v.caseHistory?.turningAndTriggeringPoints || '-',
          physicalGenerals: formatPhysicalGenerals(v.physicalGenerals),
          mindLanguages: formatMindLanguages(v.mindLanguages),
          prescriptions: rxSummary,
          dosageInstructions: dosageSummary,
          vitals: formatVitals(v.vitals),
          investigationDietAdvised: v.caseHistory?.investigationDietAdvised || '-',
          doctorNotes: v.doctorNotes || v.caseHistory?.remediesAndReviewCase || '-',
          summaryOfTheCase: v.caseHistory?.summaryOfTheCase || (v.symptoms || []).map(s => s.rubricName || s.symptom).join(', ') || '-',
          feesCharged: v.feesCharged !== undefined ? v.feesCharged : 600,
          audioTranscript: v.audioTranscript || v.caseHistory?.audioTranscript || v.voiceTranscript || '-',
          patientBehavior: formatPatientBehavior(v.vitals) !== '-' ? formatPatientBehavior(v.vitals) : (v.patientBehavior || v.caseBeforeTaking || '-'),
          afterCaseTaking: v.caseHistory?.afterCaseTaking || v.afterCaseTaking || '-',
          instructionsToFollow: v.caseHistory?.instructionsToFollow || v.instructionsToFollow || '-'
        });
      }
    }
  }

  // Handle any unassigned visits
  for (const v of unassignedVisits) {
    const vNum = parseInt(v.visitNo, 10) || 1;
    const isInitial = vNum <= 1 || v.isNewPatient === true;
    const rxSummary = (v.prescriptions || []).map(r => `${r.medicineName || ''} ${r.potency || ''}`.trim()).filter(Boolean).join(', ') || '-';
    const dosageSummary = (v.prescriptions || []).map(r => `${r.medicineName || ''}: ${r.dosage || r.prescription || ''}`.trim()).filter(Boolean).join(' | ') || '-';

    recordsToSync.push({
      prn: v.prn || '',
      fullName: v.prn || 'Patient',
      phone: '-',
      age: '-',
      gender: '-',
      city: '-',
      address: '-',
      bloodGroup: '-',
      occupation: '-',
      maritalStatus: '-',
      refBy: 'SELF',
      visitNo: vNum,
      isNew: isInitial,
      dateTime: v.date ? `${v.date} ${v.time || ''}`.trim() : null,
      opdNo: v.opdNo || '',
      chiefComplaints: v.caseHistory?.chiefComplaints || '-',
      associatedComplaints: v.caseHistory?.associatedComplaints || '-',
      familyHistory: v.caseHistory?.familyHistory || '-',
      diseaseHistoryAndPattern: v.caseHistory?.diseaseHistoryAndPattern || '-',
      ongoingMedicine: v.caseHistory?.ongoingMedicine || '-',
      sexualAndSurgicalHistory: v.caseHistory?.sexualAndSurgicalHistory || '-',
      turningAndTriggeringPoints: v.caseHistory?.turningAndTriggeringPoints || '-',
      physicalGenerals: formatPhysicalGenerals(v.physicalGenerals),
      mindLanguages: formatMindLanguages(v.mindLanguages),
      prescriptions: rxSummary,
      dosageInstructions: dosageSummary,
      vitals: formatVitals(v.vitals),
      investigationDietAdvised: v.caseHistory?.investigationDietAdvised || '-',
      doctorNotes: v.doctorNotes || v.caseHistory?.remediesAndReviewCase || '-',
      summaryOfTheCase: v.caseHistory?.summaryOfTheCase || (v.symptoms || []).map(s => s.rubricName || s.symptom).join(', ') || '-',
      feesCharged: v.feesCharged !== undefined ? v.feesCharged : 600,
      audioTranscript: v.audioTranscript || v.caseHistory?.audioTranscript || v.voiceTranscript || '-',
      patientBehavior: formatPatientBehavior(v.vitals) !== '-' ? formatPatientBehavior(v.vitals) : (v.patientBehavior || v.caseBeforeTaking || '-'),
      afterCaseTaking: v.caseHistory?.afterCaseTaking || v.afterCaseTaking || '-',
      instructionsToFollow: v.caseHistory?.instructionsToFollow || v.instructionsToFollow || '-'
    });
  }

  // Match records against existingRows and upsert
  const rowsToAppend = [];
  const duplicateRowIndices = [];
  const updatedRowIndices = new Set();
  let updatedCount = 0;

  for (const rec of recordsToSync) {
    const normTargetPrn = normalizePrn(rec.prn);
    const normTargetName = normalizeName(rec.fullName);
    const normTargetPhone = normalizePhone(rec.phone);
    const isNew = rec.isNew;
    const visitNum = rec.visitNo;

    let matchedRowIndex = -1;
    const allMatchingRows = [];

    for (let i = 0; i < existingRows.length; i++) {
      const sheetRowIndex = i + 2;
      const r = existingRows[i];
      const rVisitType = (r[1] || '').trim().toLowerCase();
      const rPrn = normalizePrn(r[2]);
      const rName = normalizeName(r[3]);
      const rPhone = normalizePhone(r[6]);
      const rVisitRaw = (r[13] || '').trim();
      const rVisitNum = parseInt(rVisitRaw, 10) || 1;
      const rIsInitial = rVisitNum <= 1;

      const prnMatches = Boolean(normTargetPrn && rPrn && normTargetPrn === rPrn);
      const phoneMatches = Boolean(normTargetPhone && rPhone && normTargetPhone === rPhone);
      const nameMatches = Boolean(normTargetName && rName && (
        normTargetName === rName ||
        normTargetName.includes(rName) ||
        rName.includes(normTargetName)
      ));

      const prnConflict = Boolean(normTargetPrn && rPrn && normTargetPrn !== rPrn);
      const phoneConflict = Boolean(normTargetPhone && rPhone && normTargetPhone !== rPhone);

      const isPatientMatch = prnMatches || (!prnConflict && !phoneConflict && (phoneMatches || nameMatches));
      const isVisitMatch = isNew ? rIsInitial : (rVisitNum === visitNum);

      if (isPatientMatch && isVisitMatch) {
        allMatchingRows.push({ rowIndex: sheetRowIndex, data: r });
        if (matchedRowIndex === -1) {
          matchedRowIndex = sheetRowIndex;
        } else if (matchedRowIndex !== sheetRowIndex) {
          duplicateRowIndices.push(sheetRowIndex);
        }
      }
    }

    const mergeVal = (colIndex, newVal, fallbackVal = '-') => {
      if (newVal !== undefined && newVal !== null) {
        const str = String(newVal).trim();
        if (str !== '' && str !== '-' && str !== '--' && str !== 'null' && str !== 'undefined') {
          return str;
        }
      }
      for (const m of allMatchingRows) {
        if (m.data && m.data[colIndex] !== undefined && m.data[colIndex] !== null) {
          const str = String(m.data[colIndex]).trim();
          if (str !== '' && str !== '-' && str !== '--' && str !== 'null' && str !== 'undefined') {
            return str;
          }
        }
      }
      return fallbackVal;
    };

    const timestamp = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
    const visitTypeStr = isNew ? 'New Client' : `Follow-up (Visit #${visitNum})`;

    const rowValues = [
      rec.dateTime || timestamp,
      visitTypeStr,
      mergeVal(2, rec.prn, ''),
      mergeVal(3, rec.fullName, 'Patient'),
      mergeVal(4, rec.age, '-'),
      mergeVal(5, rec.gender, '-'),
      mergeVal(6, rec.phone, '-'),
      mergeVal(7, rec.city, '-'),
      mergeVal(8, rec.address, '-'),
      mergeVal(9, rec.bloodGroup, '-'),
      mergeVal(10, rec.occupation, '-'),
      mergeVal(11, rec.maritalStatus, '-'),
      mergeVal(12, rec.refBy, 'SELF'),
      isNew ? '1 (Initial)' : String(visitNum),
      mergeVal(14, rec.opdNo, '-'),
      mergeVal(15, rec.chiefComplaints, '-'),
      mergeVal(16, rec.associatedComplaints, '-'),
      mergeVal(17, rec.familyHistory, '-'),
      mergeVal(18, rec.diseaseHistoryAndPattern, '-'),
      mergeVal(19, rec.ongoingMedicine, '-'),
      mergeVal(20, rec.sexualAndSurgicalHistory, '-'),
      mergeVal(21, rec.turningAndTriggeringPoints, '-'),
      mergeVal(22, rec.physicalGenerals, '-'),
      mergeVal(23, rec.mindLanguages, '-'),
      mergeVal(24, rec.prescriptions, '-'),
      mergeVal(25, rec.dosageInstructions, '-'),
      mergeVal(26, rec.vitals, '-'),
      mergeVal(27, rec.investigationDietAdvised, '-'),
      mergeVal(28, rec.doctorNotes, '-'),
      mergeVal(29, rec.summaryOfTheCase, '-'),
      mergeVal(30, rec.feesCharged, 600),
      mergeVal(31, rec.audioTranscript, '-'),
      mergeVal(32, rec.patientBehavior, '-'),
      mergeVal(33, rec.afterCaseTaking, '-'),
      mergeVal(34, rec.instructionsToFollow, '-')
    ];

    if (matchedRowIndex > 0) {
      const pendingIndex = matchedRowIndex - 2 - (existingRows.length - rowsToAppend.length);
      if (pendingIndex >= 0) rowsToAppend[pendingIndex] = rowValues;
      else await updateRow(spreadsheetId, docTabName, matchedRowIndex, rowValues);
      updatedRowIndices.add(matchedRowIndex);
      updatedCount++;
    } else {
      rowsToAppend.push(rowValues);
      existingRows.push(rowValues);
    }
  }

  // 1. Append truly new records
  if (rowsToAppend.length > 0) {
    await appendRows(spreadsheetId, docTabName, rowsToAppend);
  }

  // 2. Clean up detected duplicate rows
  if (duplicateRowIndices.length > 0) {
    console.log(`[syncDoctorDataToGoogleSheets] 🧹 Cleaning up ${duplicateRowIndices.length} duplicate rows in ${docTabName}`);
    try {
      await deleteMultipleRows(spreadsheetId, docTabName, duplicateRowIndices);
    } catch (e) {
      console.warn('[syncDoctorDataToGoogleSheets] Warning deleting duplicate rows:', e.message);
    }
  }

  return { 
    success: true, 
    updatedCount, 
    appendedCount: rowsToAppend.length, 
    deduplicatedCount: duplicateRowIndices.length 
  };
}

/**
 * Syncs doctor data to Google Sheets via non-blocking in-memory queue.
 * Returns immediately so caller does not block.
 */
export async function syncDoctorDataToGoogleSheets(doctorName, patients = [], visits = [], customSpreadsheetId = null, userEmail = '', options = { async: true }) {
  const activeDoc = doctorName || 'Dr. Ekram Qureshi';
  const cleanEmail = (userEmail || '').toLowerCase().trim();
  const OWNER_EMAILS = [
    'ikrammpvt@gmail.com',
    'ekramqureshi@gmail.com',
    'ekramqureshi2001@gmail.com'
  ];
  const isOwner = cleanEmail ? OWNER_EMAILS.includes(cleanEmail) : (activeDoc === 'Dr. Ekram Qureshi' || activeDoc === 'Dr. ikramm pvt');
  
  const spreadsheetId = customSpreadsheetId || (isOwner ? DEFAULT_SPREADSHEET_ID : null);
  if (!spreadsheetId) {
    return { success: true, skipped: true, message: 'No target spreadsheet configured for external doctor' };
  }

  if (options && options.async === false) {
    return await executeSyncDoctorData(activeDoc, patients, visits, spreadsheetId, cleanEmail);
  }

  const jobId = enqueueDoctorSync(activeDoc, patients, visits, spreadsheetId, cleanEmail);
  return {
    success: true,
    queued: true,
    jobId,
    timestamp: new Date().toISOString()
  };
}

/**
 * Returns the direct Google Sheet URL and tab details for a specific doctor.
 */
export async function getDoctorSheetLink(doctorName, email, customSpreadsheetId) {
  const cleanEmail = (email || '').toLowerCase().trim();
  const OWNER_EMAILS = [
    'ikrammpvt@gmail.com',
    'ekramqureshi@gmail.com',
    'ekramqureshi2001@gmail.com'
  ];
  const isOwner = OWNER_EMAILS.includes(cleanEmail);

  const spreadsheetId = customSpreadsheetId || (isOwner ? DEFAULT_SPREADSHEET_ID : null);
  if (!spreadsheetId) {
    return {
      success: true,
      hasConnectedSheet: false,
      directUrl: null,
      message: 'No private Google Sheet connected for this doctor.'
    };
  }

  const activeDoc = isOwner
    ? (cleanEmail === 'ikrammpvt@gmail.com' ? 'Dr. ikramm pvt' : 'Dr. Ekram Qureshi')
    : (doctorName || (cleanEmail ? `Dr. ${cleanEmail.split('@')[0]}` : 'Doctor'));

  const docTabName = await ensureDoctorTab(spreadsheetId, activeDoc);
  const token = await getGoogleAccessToken();
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  const data = await res.json();
  if (data.error) {
    throw new Error(data.error.message || 'Could not fetch spreadsheet metadata');
  }

  // If a specific doctor tab exists, link directly to it; otherwise link to the spreadsheet root
  const tab = docTabName ? (data.sheets || []).find(s => s.properties?.title === docTabName) : null;
  const sheetId = tab ? tab.properties.sheetId : (data.sheets?.[0]?.properties?.sheetId || 0);
  const directUrl = sheetId ? `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit#gid=${sheetId}` : `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;

  return {
    success: true,
    spreadsheetId,
    sheetTitle: data.properties?.title || 'HomeoOS Live Google Sheet',
    tabName: docTabName,
    sheetId,
    directUrl
  };
}
