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
export async function ensureSheetStructure(spreadsheetId) {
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
    { title: 'Doctor_Logins', headers: ['Timestamp (IST)', 'Doctor Name', 'Google Email', 'Clinic Code', 'Login Type'] },
    { title: 'Clients_Master', headers: ['Registered Date', 'PRN', 'Full Name', 'Age', 'Gender', 'Phone', 'City', 'Address', 'Referred By'] },
    { title: 'Consultations_CRM', headers: ['Date & Time', 'Visit #', 'Token', 'PRN', 'Patient Name', 'Chief Complaints', 'Prescribed Remedies', 'Vitals', 'Fees (INR)', 'Doctor Notes'] },
    { title: 'Voice_Transcripts', headers: ['Date & Time', 'PRN', 'Patient Name', 'Audio Duration', 'Hindi/English Transcript', 'Clinical Summary', 'Top Remedies'] }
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

  // Populate headers for each tab
  for (const req of requiredSheets) {
    // Check if row 1 already has headers
    const checkHeader = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(req.title)}!A1:Z1`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const headerData = await checkHeader.json();
    if (!headerData.values || headerData.values.length === 0) {
      await appendRow(spreadsheetId, req.title, req.headers);
    }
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

/**
 * Ensures a dedicated tab exists for the specific doctor
 */
export async function ensureDoctorTab(spreadsheetId, doctorName) {
  const tabName = formatDoctorTabName(doctorName);
  if (!tabName) return null;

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
  }

  // Check if row 1 already has headers
  const checkHeader = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(tabName)}!A1:Z1`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  const headerData = await checkHeader.json();
  if (!headerData.values || headerData.values.length === 0) {
    const headers = [
      'Date & Time (IST)',
      'Record Type',
      'PRN',
      'Client Full Name',
      'Age',
      'Gender',
      'Phone',
      'City',
      'Visit #',
      'OPD Token',
      'Chief Complaints',
      'Prescribed Medicines',
      'Vitals',
      'Fees (INR)',
      'Doctor Notes / Review',
      'Audio Transcript & Totality'
    ];
    await appendRow(spreadsheetId, tabName, headers);
  }

  return tabName;
}

/**
 * Dispatches a clinical event to the appropriate Google Sheet tab and doctor's personal tab
 */
export async function syncClinicEvent(spreadsheetId, eventType, payload) {
  if (!spreadsheetId) return { error: 'Spreadsheet ID not configured' };

  await ensureSheetStructure(spreadsheetId);

  const timestamp = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
  const doctorName = payload.doctorName;
  const docTabName = doctorName ? await ensureDoctorTab(spreadsheetId, doctorName) : null;

  let masterResult = null;

  if (eventType === 'login') {
    masterResult = await appendRow(spreadsheetId, 'Doctor_Logins', [
      timestamp,
      payload.doctorName || 'Attending Physician',
      payload.email || '',
      payload.clinicCode || 'PEACE',
      payload.loginType || 'Google Auth'
    ]);
    return masterResult;
  }

  if (eventType === 'patient') {
    masterResult = await appendRow(spreadsheetId, 'Clients_Master', [
      payload.registeredDate || timestamp,
      payload.prn || '',
      payload.fullName || '',
      payload.age || '',
      payload.gender || '',
      payload.phone || '',
      payload.city || '',
      payload.address || '',
      payload.refBy || 'SELF'
    ]);

    // Simultaneously save to Doctor's dedicated tab
    if (docTabName) {
      try {
        await appendRow(spreadsheetId, docTabName, [
          payload.registeredDate || timestamp,
          'New Client Registration',
          payload.prn || '',
          payload.fullName || '',
          payload.age || '',
          payload.gender || '',
          payload.phone || '',
          payload.city || '',
          '1 (Initial)',
          '-',
          '-',
          '-',
          '-',
          '-',
          payload.refBy ? `Ref By: ${payload.refBy}` : 'Self Registration',
          ''
        ]);
      } catch (err) {
        console.warn(`[Sync Doctor Tab Warning] ${docTabName}:`, err.message);
      }
    }

    return masterResult;
  }

  if (eventType === 'consultation') {
    masterResult = await appendRow(spreadsheetId, 'Consultations_CRM', [
      payload.dateTime || timestamp,
      payload.visitNo || 1,
      payload.opdNo || '',
      payload.prn || '',
      payload.patientName || '',
      payload.chiefComplaints || '',
      payload.prescriptions || '',
      payload.vitals || '',
      payload.feesCharged || 600,
      payload.doctorNotes || ''
    ]);

    // Simultaneously save to Doctor's dedicated tab
    if (docTabName) {
      try {
        await appendRow(spreadsheetId, docTabName, [
          payload.dateTime || timestamp,
          'Consultation & Prescription',
          payload.prn || '',
          payload.patientName || '',
          payload.age || '-',
          payload.gender || '-',
          payload.phone || '-',
          payload.city || '-',
          payload.visitNo || 1,
          payload.opdNo || '',
          payload.chiefComplaints || '',
          payload.prescriptions || '',
          payload.vitals || '',
          payload.feesCharged || 600,
          payload.doctorNotes || '',
          ''
        ]);
      } catch (err) {
        console.warn(`[Sync Doctor Tab Warning] ${docTabName}:`, err.message);
      }
    }

    return masterResult;
  }

  if (eventType === 'transcript') {
    masterResult = await appendRow(spreadsheetId, 'Voice_Transcripts', [
      payload.dateTime || timestamp,
      payload.prn || '',
      payload.patientName || '',
      payload.duration || '',
      payload.transcript || '',
      payload.summary || '',
      payload.topRemedies || ''
    ]);

    // Simultaneously save to Doctor's dedicated tab
    if (docTabName) {
      try {
        await appendRow(spreadsheetId, docTabName, [
          payload.dateTime || timestamp,
          'AI Voice Consultation Intake',
          payload.prn || '',
          payload.patientName || '',
          '-',
          '-',
          '-',
          '-',
          '-',
          '-',
          payload.summary || '',
          payload.topRemedies || '',
          '-',
          '-',
          `Duration: ${payload.duration || 'N/A'}`,
          payload.transcript || ''
        ]);
      } catch (err) {
        console.warn(`[Sync Doctor Tab Warning] ${docTabName}:`, err.message);
      }
    }

    return masterResult;
  }

  throw new Error(`Unknown eventType: ${eventType}`);
}
