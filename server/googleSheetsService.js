import crypto from 'crypto';

// Service Account Credentials provided by clinic owner
const SERVICE_ACCOUNT = {
  type: "service_account",
  project_id: "yt-3-498422",
  private_key_id: "043d747853794fdb1a459733d9019c015feae36e",
  private_key: "-----BEGIN PRIVATE KEY-----\nMIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQCyZ3+bdW6kkx5+\nPOQX2D6Pu1lnv15udoBAI35w2SjTQ4WGH45+3HHvpwf2pJBcg+xQbHJd2f+Xtgwv\nKWuiVfCIZ1z48rrbCpT8i9/ix+/xBSVO3/PFNI2W96Ogyvo5NLX61wSA4T6izijA\nGjc5YcXjC7kjq/wirpXSvHmp3Xaeo/RnoCxe1WujjbX+rBDSVdQduu3xRfTs6GxQ\n3RIBkkeJP3IRAEOgGH8Qk1kmAHQdcncLbdx20b+uj0Bjul2DCX676SBUypDZKsGc\nTkyl6U3zWMX3CgUkWuroW1TS4+mMT+vkrP5B1fFiUd4645/I/6iwh/PKO4sgBSDM\n9Ia7kGmFAgMBAAECggEAJ4YEYDVw8KbjL4Zf5eRzX7ZaxUBBNGmuWgdDAM8rWzpv\nP1qIYBSIbVZszjiA/u3/EYYlBCPCmyKqqlwby1gMtLtpfoGP4e0DOrvmOsCeqJ/C\nNyooQD03TQXJy1qMetXxpwOxrLe5/6l6n6xvJZhCld1IA94bOrfA23ID5hz5JYXA\ncmrE/UZBY6U8kRhHZiqFpjJ/iyrmvmMi3LGnyICPgHpEvguODMztedjruoUn3xLP\nI1HPhXdxk9a5WqqfCNhsmfUkGoq9Zfs1VocZDU0xcRgUm7n2g39Z7kAGpg9hn1vp\nph3sotkyfaI7/5blS04U1NmGAGKkj+eZLuZ6sM+BIQKBgQDX6Z7xNhTT/v2Gwwwf\nmKO0MIXyxwkHZG2BNsocgP1g38SbmeAMBtmPIEvyoZ2NOO8+jjcINALR/9qrnkCd\nzyanamNrTawSVMA/c/DNnxYEY4kUo2Xb0od7H4hNddELmMgSrrwylpDCx191GDb7\nUgujXnF266K9BUu45it2PM6t3QKBgQDThxlhPmHuhIzLn55z1fzjT/8ws6wQeYxD\nkJ96aPdbwYQyTiTIPu9OU7d+t9s74AonuAAaHUUvmpBzGtm5t5kvHpH12VBSz/Du\nAAPuxYwO7hkwOmZSTlrTZSIlSJ62aDpWd+jiFVkDHCRVZADI45Pn7eDoEvhsuv81\nrTR8eASTyQKBgQDOkcA0TKaesK4EeaWmsRWmNmpg/RXhUa8G2dGCddJ1FYF30T8u\nonsRWTfwWblvvJIAinWSTpiIK74dRZnSobb8o2ec6MIBA76utpEjWNnqtwQWj8HL\nD1/5ZxCz801eR/zbCvwZdj3nbHIiiFlKF5P06E2sFgMrzt5Ed0oLpF+krQKBgGB1\nAcjLRqMahI2yGvJdiTUq3Iab2AGnO6Pvxhlu1iVcSGkcIz/BGyUPneRF+M4D6v2T\ntVAzOsJrbCVhABnlNBA9k3eVgkBRHF+bWC/Am46PWqMYbmJn4pj1TC3OQLmTK88U\nXPkDnRSC97qMoKL6zA599go95FTIrOoQMpfzrrqpAoGBAJqmgka5D+0rBnLOAJlG\nzCf+UxheriksyW5o3ODQweLFYIJ+OSJT1/tvHRgdk+avlrlT4N5Qqmy71FWDIif+\nKgZ3S6qvGZv9D6JXC93sPQqUrBqcx9aG5YKV44JtqUkqdUy0uTseNvX8QnKG5cp9\n/5J/86nwcMhHBNs/x2qE/4N8\n-----END PRIVATE KEY-----\n",
  client_email: "homeoos-sheets-sync@yt-3-498422.iam.gserviceaccount.com"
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
  if (data.error) {
    throw new Error(data.error.message || 'Failed to append row to Google Sheet');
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
  if (data.error) {
    throw new Error(data.error.message || 'Failed to update row in Google Sheet');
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
  return await res.json();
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
  'Voice Audio Transcript & Totality'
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
    // Check if row 1 needs upgrading to 32 columns
    const checkHeader = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(tabName)}!A1:AF1`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const headerData = await checkHeader.json();
    if (!headerData.values || headerData.values.length === 0 || headerData.values[0].length < 25) {
      await setRow1Headers(spreadsheetId, tabName, DOCTOR_TAB_HEADERS);
    }
  }

  return tabName;
}

/**
 * Dispatches a clinical event to the appropriate Google Sheet tab and doctor's personal tab
 */
/**
 * Dispatches a clinical event to the appropriate Google Sheet tab and doctor's personal tab.
 * Performs smart in-place upsert: If this patient and visit already exist, it updates the existing row in place
 * (preventing duplicate rows for intermediate edits or voice intakes). If it's a new client or follow-up visit, it appends a new row.
 */
export async function syncClinicEvent(spreadsheetId, eventType, payload) {
  if (!spreadsheetId) return { error: 'Spreadsheet ID not configured' };

  const timestamp = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
  const doctorName = payload.doctorName || 'Dr. Ekram Qureshi';
  await ensureSheetStructure(spreadsheetId, doctorName);
  const docTabName = await ensureDoctorTab(spreadsheetId, doctorName);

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
    const checkRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(docTabName)}!A2:AF500`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const checkData = await checkRes.json();
    const existingRows = checkData.values || [];

    const targetPrn = (payload.prn || '').trim();
    const targetName = (payload.fullName || payload.patientName || '').trim();
    const visitNum = parseInt(payload.visitNo, 10) || 1;
    const isNew = visitNum <= 1 || payload.isNewClient === true;
    const visitTypeStr = isNew ? 'New Client' : (payload.visitType || `Follow-up (Visit #${visitNum})`);

    // Match criteria:
    // A row matches if PRN matches and Visit # matches
    // Or if Client Name matches and Visit # matches
    let matchedRowIndex = -1;
    let existingRowData = null;

    for (let i = 0; i < existingRows.length; i++) {
      const r = existingRows[i];
      const rPrn = (r[2] || '').trim().toLowerCase();
      const rName = (r[3] || '').trim().toLowerCase();
      const rVisitRaw = (r[13] || '').trim(); // Col N is Visit #
      const rVisitNum = parseInt(rVisitRaw, 10) || 1;

      const isSameVisit = (rVisitNum === visitNum);
      const isPrnMatch = targetPrn && rPrn && (targetPrn.toLowerCase() === rPrn);
      const isNameMatch = targetName && rName && (targetName.toLowerCase() === rName);

      if ((isPrnMatch || isNameMatch) && isSameVisit) {
        matchedRowIndex = i + 2; // +2 for 1-based index and header row A1
        existingRowData = r;
        break;
      }
    }

    // Helper to merge existing row cell with incoming payload value
    const mergeVal = (colIndex, newVal, fallbackVal = '-') => {
      const v = (newVal !== undefined && newVal !== null && String(newVal).trim() !== '' && String(newVal).trim() !== '-') 
        ? String(newVal).trim() 
        : null;
      if (v !== null) return v;
      if (existingRowData && existingRowData[colIndex] !== undefined && String(existingRowData[colIndex]).trim() !== '' && String(existingRowData[colIndex]).trim() !== '-') {
        return existingRowData[colIndex];
      }
      return fallbackVal;
    };

    // Construct the canonical 32-column row
    const rowValues = [
      payload.dateTime || payload.registeredDate || timestamp,                                      // 0: Date & Time (IST)
      visitTypeStr,                                                                                 // 1: Visit Type (New / Follow-up)
      mergeVal(2, payload.prn, ''),                                                                // 2: PRN
      mergeVal(3, payload.fullName || payload.patientName, 'Patient'),                              // 3: Client Full Name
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
      mergeVal(31, payload.audioTranscript || payload.transcript, '-')                                                                              // 31: Voice Audio Transcript & Totality
    ];

    if (matchedRowIndex > 0) {
      console.log(`[Google Sheets Smart Sync] 🔄 Updating existing row ${matchedRowIndex} for ${payload.patientName || payload.fullName || targetPrn} (Visit ${visitNum}) in ${docTabName}`);
      return await updateRow(spreadsheetId, docTabName, matchedRowIndex, rowValues);
    } else {
      console.log(`[Google Sheets Smart Sync] ➕ Appending new row for ${payload.patientName || payload.fullName || targetPrn} (${visitTypeStr}) in ${docTabName}`);
      return await appendRow(spreadsheetId, docTabName, rowValues);
    }
  }

  throw new Error(`Unknown eventType: ${eventType}`);
}

export const DEFAULT_SPREADSHEET_ID = '1XUp8f_kVSGiicFnIU3l5R4US4hPIbkfD2PvfM2828Pg';

/**
 * Syncs all patients and consultations for a doctor to their personal tab in Google Sheets
 */
export async function syncDoctorDataToGoogleSheets(doctorName, patients = [], visits = [], customSpreadsheetId = null, userEmail = '') {
  const activeDoc = doctorName || 'Dr. Ekram Qureshi';
  const cleanEmail = (userEmail || '').toLowerCase().trim();
  const OWNER_EMAILS = ['ikrammpvt@gmail.com', 'ekramqureshi@gmail.com'];
  const isOwner = cleanEmail ? OWNER_EMAILS.includes(cleanEmail) : (activeDoc === 'Dr. Ekram Qureshi' || activeDoc === 'Dr. ikramm pvt');
  
  const spreadsheetId = customSpreadsheetId || (isOwner ? DEFAULT_SPREADSHEET_ID : null);
  if (!spreadsheetId) {
    // External doctor without custom spreadsheet: do NOT write to master sheet
    return { success: true, skipped: true, message: 'No target spreadsheet configured for external doctor' };
  }
  
  const docTabName = await ensureDoctorTab(spreadsheetId, activeDoc);
  if (!docTabName) return { success: false, error: 'Could not create doctor tab' };

  const token = await getGoogleAccessToken();

  // Fetch existing rows from doctor tab to avoid duplicate appends
  const checkRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(docTabName)}!A2:C5000`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  const checkData = await checkRes.json();
  const existingRows = checkData.values || [];
  const existingKeys = new Set(existingRows.map(r => `${r[1] || ''}_${r[2] || ''}`)); // RecordType_PRN

  const rowsToAppend = [];

  // 1. Process patients
  for (const p of patients) {
    const key = `New Client Registration_${p.prn}`;
    if (!existingKeys.has(key)) {
      const fullName = `${p.title || ''} ${p.firstName || ''} ${p.middleName || ''} ${p.surname || ''}`.trim();
      const address = [p.houseNo, p.streetBuilding, p.villageArea, p.city, p.state].filter(Boolean).join(', ') || p.address || '';
      rowsToAppend.push([
        p.registeredDate ? `${p.registeredDate} ${p.registeredTime || ''}`.trim() : new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
        'New Client Registration',
        p.prn || '',
        fullName || p.prn,
        p.age || '-',
        p.gender || '-',
        p.phone || '-',
        p.city || '-',
        address || '-',
        p.bloodGroup || '-',
        p.occupation || '-',
        p.maritalStatus || '-',
        p.refByDoctor || 'Self Registration',
        '1 (Initial)',
        '-',
        '-',
        '-',
        '-',
        '-',
        '-',
        '-',
        '-',
        '-',
        '-',
        '-',
        '-',
        '-',
        '-',
        p.refByDoctor ? `Ref By: ${p.refByDoctor}` : 'Self Registration',
        '-',
        '-',
        '-'
      ]);
      existingKeys.add(key);
    }
  }

  // 2. Process visits
  for (const v of visits) {
    const key = `Consultation & Prescription_${v.prn}_v${v.visitNo || 1}`;
    // If visit not yet in existing keys
    if (!existingKeys.has(key)) {
      const patient = patients.find(p => p.id === v.patientId || p.prn === v.prn);
      const fullName = patient ? `${patient.title || ''} ${patient.firstName || ''} ${patient.middleName || ''} ${patient.surname || ''}`.trim() : v.prn;
      const address = patient ? [patient.houseNo, patient.streetBuilding, patient.villageArea, patient.city, patient.state].filter(Boolean).join(', ') || patient.address || '-' : '-';

      const rxSummary = (v.prescriptions || []).map(r => `${r.medicineName || ''} ${r.potency || ''}`.trim()).filter(Boolean).join(', ') || '-';
      const dosageSummary = (v.prescriptions || []).map(r => `${r.medicineName || ''}: ${r.dosage || r.prescription || ''}`.trim()).filter(Boolean).join(' | ') || '-';

      rowsToAppend.push([
        v.date ? `${v.date} ${v.time || ''}`.trim() : new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
        'Consultation & Prescription',
        v.prn || '',
        fullName,
        patient?.age || '-',
        patient?.gender || '-',
        patient?.phone || '-',
        patient?.city || '-',
        address,
        patient?.bloodGroup || '-',
        patient?.occupation || '-',
        patient?.maritalStatus || '-',
        patient?.refByDoctor || 'SELF',
        v.visitNo || 1,
        v.opdNo || '',
        v.caseHistory?.chiefComplaints || '-',
        v.caseHistory?.associatedComplaints || '-',
        v.caseHistory?.familyHistory || '-',
        v.caseHistory?.diseaseHistoryAndPattern || '-',
        v.caseHistory?.ongoingMedicine || '-',
        v.caseHistory?.sexualAndSurgicalHistory || '-',
        v.caseHistory?.turningAndTriggeringPoints || '-',
        formatPhysicalGenerals(v.physicalGenerals),
        formatMindLanguages(v.mindLanguages),
        rxSummary,
        dosageSummary,
        formatVitals(v.vitals),
        v.caseHistory?.investigationDietAdvised || '-',
        v.doctorNotes || v.caseHistory?.remediesAndReviewCase || '-',
        v.caseHistory?.summaryOfTheCase || (v.symptoms || []).map(s => s.rubricName || s.symptom).join(', ') || '-',
        v.feesCharged !== undefined ? v.feesCharged : 600,
        v.voiceTranscript || '-'
      ]);
      existingKeys.add(key);
    }
  }

  if (rowsToAppend.length > 0) {
    const range = `${encodeURIComponent(docTabName)}!A:A`;
    const sanitizedRows = rowsToAppend.map(row => row.map(safeCell));

    await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}:append?valueInputOption=USER_ENTERED`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        values: sanitizedRows
      })
    });
  }

  return { success: true, appendedCount: rowsToAppend.length };
}

/**
 * Returns the direct Google Sheet URL and tab details for a specific doctor.
 */
export async function getDoctorSheetLink(doctorName, email, customSpreadsheetId) {
  const cleanEmail = (email || '').toLowerCase().trim();
  const OWNER_EMAILS = ['ikrammpvt@gmail.com', 'ekramqureshi@gmail.com'];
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
