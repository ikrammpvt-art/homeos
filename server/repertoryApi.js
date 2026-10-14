import { CLINICAL_DATA_DIR } from './dataPaths.js';
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import path from 'path';
import fs from 'fs';
import zlib from 'zlib';
import { requestOtp, verifyOtpCode } from './otpService.js';
import { verifyToken } from './tokenService.js';
import { publicClinic, sessionForClinic, clinicForVerifiedEmail, verifyGoogleIdentity } from './authService.js';
import { allowExternalProcessing, hasConsent, vendorApproved, scrubForAI } from './privacyService.js';
import { acceptRightsRequest, listRightsRequests, resolveRightsRequest } from './patientRightsService.js';
import { getRateLimitStatus, recordFailedAttempt, recordSuccessfulAttempt } from './rateLimiter.js';
import { getAuditLogs, appendAuditLog } from './auditService.js';
import {
  loadClinicData,
  loadClinicDataAsync,
  saveClinicData,
  getClinics,
  updateClinicStaff,
  registerOrUpdateDoctor,
  resolveClinicCode,
  saveClinicsList,
  getNextAtomicPrn,
  upsertSinglePatient,
  upsertSingleVisit,
  OWNER_EMAILS,
  isClinicOwner
} from './clinicDataService.js';
import { ensureSheetStructure, syncClinicEvent, getDoctorSheetLink, DEFAULT_SPREADSHEET_ID } from './googleSheetsService.js';
import { analyzeVoiceConsultationDynamically, analyzeVoiceWithGemini } from './aiVoiceSynthesizer.js';
import { transcribeVoiceAudio, retainedVoiceTranscript } from './voiceIntakeService.js';
import {
  getWhatsAppConfig,
  sendWhatsAppTextMessage,
  sendNewPatientWelcome,
  sendFollowupCheckin,
  generateAiDoctorReply,
  getClinicWhatsAppMessages,
  saveClinicWhatsAppMessage,
  getClinicWhatsAppThreads,
  handleIncomingMetaWebhook,
  processIncomingPatientMessage,
  runDailyFollowupCheck,
  sendConsultationSummary,
  scheduleConsultationSummaryQueue,
  cancelConsultationSummaryQueue,
  getQueuedConsultationSummaries,
  scanAndSendMissedFollowups
} from './whatsappCloudService.js';

let db = null;

export function getDatabase() {
  if (!db) {
    const dbPath = path.resolve(process.cwd(), 'data/homeopathy_master.db');
    const gzPath = path.resolve(process.cwd(), 'data/homeopathy_master.db.gz');
    if (!fs.existsSync(dbPath) && fs.existsSync(gzPath)) {
      console.log('Decompressing master repertory database (37 MB gz -> 143 MB db)...');
      const compressed = fs.readFileSync(gzPath);
      const decompressed = zlib.gunzipSync(compressed);
      fs.writeFileSync(dbPath, decompressed);
      console.log('Decompression complete.');
    }
    db = new DatabaseSync(dbPath);
  }
  return db;
}

// Security: Validate external webhook URLs against SSRF
function isValidExternalWebhook(targetUrl) {
  try {
    const parsed = new URL(targetUrl);
    if (parsed.protocol !== 'https:') {
      return false; // Disallow non-HTTPS
    }
    const host = parsed.hostname.toLowerCase();
    // Block loopback, localhost, and private IPv4/IPv6 ranges
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host) ||
      /^169\.254\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function readJsonBody(req, maxSize = 128 * 1024) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > maxSize) {
        req.destroy();
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      try {
        const parsed = body ? JSON.parse(body) : {};
        resolve(parsed);
      } catch (err) {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', err => reject(err));
  });
}

/**
 * Asserts that the authenticated caller has permission to access the requested clinic tenant.
 * Rejects cross-tenant spoofing attempts with HTTP 403 Forbidden.
 * Owner emails retain administrative clearance across tenants.
 * @param {Object} req
 * @param {Object} res
 * @param {string} targetClinicCode
 * @returns {boolean} true if authorized, false if 403 response was sent
 */
function assertTenantAccess(req, res, targetClinicCode) {
  if (!req.auth) {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: false, error: 'AUTH_REQUIRED' }));
    return false;
  }
  const authEmail = (req.auth.email || '').toLowerCase().trim();
  const isOwner = req.auth.role === 'doctor' && authEmail && OWNER_EMAILS.includes(authEmail);
  if (isOwner) return true; // System owner has master administrative access

  const authCode = (req.auth.clinicCode || '').toUpperCase().trim();
  const cleanTarget = (targetClinicCode || '').toUpperCase().trim().replace(/[^A-Z0-9_-]/g, '');

  // If no specific code was requested or matches caller's clinic, allow
  if (!cleanTarget || cleanTarget === 'DEFAULT' || cleanTarget === authCode) {
    return true;
  }

  console.warn(`[Security IDOR Shield] 🛑 Rejected cross-tenant access attempt by "${req.auth.name}" (${authEmail || authCode}) targeting clinic "${cleanTarget}".`);
  res.statusCode = 403;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({
    success: false,
    error: 'FORBIDDEN_TENANT_ACCESS',
    message: `Access Denied: You do not have clearance to access or modify records for clinic "${cleanTarget}". Your account is strictly bound to "${authCode}".`
  }));
  return false;
}

function restrictClinicRecords(data, auth) {
  if (auth.role !== 'receptionist') return data;
  return { ...data, certificates: [], visits: (data.visits || []).map(visit => ({
    id: visit.id, patientId: visit.patientId, prn: visit.prn, clinicCode: visit.clinicCode,
    opdNo: visit.opdNo, visitNo: visit.visitNo, date: visit.date, time: visit.time,
    status: visit.status, isNewPatient: visit.isNewPatient, vitals: visit.vitals,
    feesCharged: visit.feesCharged, followUpDate: visit.followUpDate,
    symptoms: [], prescriptions: [], caseHistory: {}, physicalGenerals: {}, mindLanguages: {}, functionalMatrix: {}, doctorNotes: ''
  })) };
}

function isOwnerSession(auth) {
  return auth?.role === 'doctor' && isClinicOwner(auth.email);
}

function assertSheetConnection(auth, spreadsheetId, clinicCode) {
  if (!/^[A-Za-z0-9_-]+$/.test(spreadsheetId)) throw new Error('Invalid spreadsheet ID.');
  if (isOwnerSession(auth)) return;
  const ownerSheets = new Set([DEFAULT_SPREADSHEET_ID, ...getClinics()
    .filter(c => c.clinicCode !== clinicCode).map(c => c.googleSpreadsheetId).filter(Boolean)]);
  if (ownerSheets.has(spreadsheetId)) throw new Error('This spreadsheet belongs to another clinic.');
}

export async function handleRepertoryApi(req, res, next) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  if (!pathname.startsWith('/api/')) {
    return next();
  }

  // Security Headers
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Range, X-User-Role, X-User-Id');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  // Cryptographic JWT Token Verification
  let authPayload = null;
  const authHeader = req.headers['authorization'] || req.headers['x-auth-token'];
  if (authHeader) {
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : authHeader.trim();
    if (token) {
      const verifyRes = verifyToken(token);
      if (!verifyRes.valid || verifyRes.payload?.sessionVersion !== 2) {
        res.statusCode = 401;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({
          success: false,
          error: 'INVALID_TOKEN',
          message: `Cryptographic token verification failed: ${verifyRes.error}. Please re-authenticate.`
        }));
        return;
      }
      authPayload = verifyRes.payload;
      req.auth = authPayload;
    }
  }

  const publicRoutes = new Set(['/api/auth/send-otp', '/api/auth/verify-otp', '/api/auth/config',
    '/api/auth/google', '/api/auth/unified-login', '/api/auth/verify-staff-pin', '/api/clinics', '/api/whatsapp/webhook', '/api/patient-rights']);
  if (!publicRoutes.has(pathname) && !req.auth) {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: false, error: 'AUTH_REQUIRED', message: 'Please sign in again.' }));
    return;
  }
  const staffRoutes = new Set(['/api/clinic-data', '/api/patients/next-prn', '/api/patients/upsert',
    '/api/visits/upsert', '/api/audit-logs', '/api/auth/session']);
  if (req.auth?.role === 'receptionist' && (!publicRoutes.has(pathname) && !staffRoutes.has(pathname) || pathname === '/api/audit-logs' && req.method === 'GET')) {
    res.writeHead(403, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: false, error: 'FORBIDDEN_ROLE' }));
    return;
  }
  if (pathname === '/api/auth/session' && req.method === 'GET') {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ success: true, user: req.auth }));
    return;
  }
  if (pathname === '/api/patient-rights' && req.method === 'POST' || pathname === '/api/privacy/requests') {
    try {
      let result;
      if (pathname === '/api/patient-rights') {
        const body = await readJsonBody(req, 8 * 1024);
        const code = String(body.clinicCode || '').trim().toUpperCase();
        if (!getClinics().some(clinic => clinic.clinicCode === code)) throw new Error('Check your clinic code or contact the clinic directly.');
        result = acceptRightsRequest({ ...body, clinicCode: code }, req.socket.remoteAddress);
      } else if (req.auth?.role !== 'doctor') {
        throw Object.assign(new Error('A doctor session is required.'), { statusCode: 403 });
      } else if (req.method === 'GET') {
        result = { requests: listRightsRequests(req.auth.clinicCode) };
      } else if (req.method === 'POST') {
        result = { request: resolveRightsRequest(req.auth.clinicCode, await readJsonBody(req, 8 * 1024), req.auth) };
        appendAuditLog({ clinicCode: req.auth.clinicCode, userId: req.auth.userId || req.auth.id, actorName: req.auth.name, role: req.auth.role,
          action: 'privacy_request_closed', details: `Request ${result.request.id}: ${result.request.status}` });
      } else throw Object.assign(new Error('Method not supported.'), { statusCode: 405 });
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ success: true, ...result }));
    } catch (error) {
      res.writeHead(error.statusCode || 400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: error.message }));
    }
    return;
  }

  // Role Enforcement: Front-Desk Receptionists have strict OPD Intake access and cannot access the Master Repertory Database or Clinical Audio
  const effectiveRole = (authPayload?.role || req.headers['x-user-role'] || '').toLowerCase();
  if (effectiveRole === 'receptionist' && (
    pathname.startsWith('/api/rubrics') ||
    pathname.startsWith('/api/rubric-details') ||
    pathname.startsWith('/api/tree-') ||
    pathname.startsWith('/api/materia-medica') ||
    pathname.startsWith('/api/audio')
  )) {
    res.statusCode = 403;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({
      success: false,
      error: 'FORBIDDEN_ROLE',
      message: 'Access Denied: Front-Desk Receptionists do not have clearance for the Master Repertory Database (178,000 rubrics) or Clinical Audio Recordings. Attending Doctor authorization required.'
    }));
    return;
  }

  try {
    // 0a. Auth Endpoints: Send OTP, Verify OTP, Auth Config
    if (pathname === '/api/auth/send-otp' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const { email, purpose, doctorName, clinicName } = body;
        const result = await requestOtp({ email, purpose, metadata: { doctorName, clinicName } });
        res.statusCode = result.success ? 200 : 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(result));
      } catch (e) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, message: e.message || 'Invalid request' }));
      }
      return;
    }

    if (pathname === '/api/auth/verify-otp' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const { email, otp, purpose } = body;
        const result = verifyOtpCode({ email, otp, purpose });
        if (result.success) {
          const clinic = clinicForVerifiedEmail(email, result.metadata);
          result.user = sessionForClinic(clinic);
          result.token = result.user.token;
        }
        res.statusCode = result.success ? 200 : 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(result));
      } catch (e) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, message: e.message || 'Invalid request' }));
      }
      return;
    }

    if (pathname === '/api/auth/config' && req.method === 'GET') {
      const hasGmailConfig = Boolean(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        success: true,
        hasGmailConfig,
        configuredEmail: process.env.GMAIL_USER ? process.env.GMAIL_USER.replace(/(.{2})(.*)(@.*)/, '$1***$3') : null
      }));
      return;
    }

    if (pathname === '/api/auth/google' && req.method === 'POST') {
      try {
        const identity = await verifyGoogleIdentity(await readJsonBody(req));
        const user = sessionForClinic(clinicForVerifiedEmail(identity.email, identity), 'doctor', identity);
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true, user, token: user.token }));
      } catch (err) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, message: err.message }));
      }
      return;
    }
    if (pathname === '/api/auth/token') {
      res.writeHead(410, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, message: 'Sign in with verified credentials.' }));
      return;
    }

    // 0c-2. Unified Auto-Detecting Login (Doctor vs Receptionist)
    if (pathname === '/api/auth/unified-login' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const identifier = String(body.identifier || '').trim().toLowerCase();
        const password = String(body.password || '').trim();
        const rateKey = 'LOGIN';
        const status = getRateLimitStatus(req, rateKey);
        if (status.isLocked) {
          res.writeHead(429, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, message: 'Too many attempts. Please try again later.', ...status }));
          return;
        }
        const clinics = getClinics();
        const code = String(body.clinicCode || '').toUpperCase();
        const receptionist = clinics.find(c => (!code || c.clinicCode === code) &&
          (c.receptionLoginId?.toLowerCase() === identifier || c.clinicCode?.toLowerCase() === identifier || (identifier === 'reception' && code)) &&
          password && (c.receptionPassword === password || c.receptionPin === password));
        const doctor = clinics.find(c => (c.email?.toLowerCase() === identifier || c.clinicCode?.toLowerCase() === identifier) &&
          password && c.doctorPassword && c.doctorPassword === password);
        const clinic = receptionist || doctor;
        if (!clinic) {
          const failure = recordFailedAttempt(req, rateKey);
          res.writeHead(failure.isLocked ? 429 : 401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, message: 'Invalid credentials. Use Google or email OTP if no password is set.', ...failure }));
          return;
        }
        recordSuccessfulAttempt(req, rateKey);
        const role = receptionist ? 'receptionist' : 'doctor';
        const user = sessionForClinic(clinic, role);
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true, ...user, user, message: 'Signed in successfully.' }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, message: err.message }));
      }
      return;
    }

    // 0c-3. Doctor updates Receptionist Staff credentials & Doctor Password
    if (pathname === '/api/clinics/update-staff' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const { clinicCode, newClinicCode, staffName, loginId, password, pin, doctorPassword, clinicId } = body;
        const cleanCode = (clinicCode || 'PEACE').trim().toUpperCase();

        if (!assertTenantAccess(req, res, cleanCode)) return;
        if (newClinicCode && newClinicCode !== cleanCode) throw new Error('Clinic codes cannot be changed after registration.');
        const updated = updateClinicStaff(cleanCode, { newClinicCode, staffName, loginId, password, pin, doctorPassword, clinicId });

        appendAuditLog({
          actorName: req.auth?.name || 'Attending Doctor',
          role: 'doctor',
          clinicCode: cleanCode,
          action: 'STAFF_PIN_CHANGED',
          details: `Doctor updated credentials for ${cleanCode} (Staff: "${staffName}", Login: "${loginId}", DocPass: ${doctorPassword ? 'updated' : 'unchanged'}).`,
          severity: 'info'
        });

        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({
          success: true,
          message: `Credentials for ${cleanCode} updated successfully.`,
          clinic: publicClinic(updated)
        }));
      } catch (err) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err.message || 'Failed to update staff credentials' }));
      }
      return;
    }

    // 0c-4. Get Clinic List or Lookup by Code
    if (pathname === '/api/clinics' && req.method === 'GET') {
      const code = String(url.searchParams.get('code') || '').trim().toUpperCase();
      const clinics = getClinics().map(publicClinic);
      if (code) {
        const clinic = clinics.find(c => c.clinicCode === code || c.id.toUpperCase() === code);
        res.writeHead(clinic ? 200 : 404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: Boolean(clinic), clinic }));
      } else {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true, clinics }));
      }
      return;
    }

    // 0d. Brute-Force Rate-Limited Staff PIN Verification
    if (pathname === '/api/auth/verify-staff-pin' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const code = String(body.clinicCode || '').trim().toUpperCase();
      const rateKey = 'STAFF_LOGIN';
      const status = getRateLimitStatus(req, rateKey);
      if (status.isLocked) {
        res.writeHead(429, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, message: 'Too many attempts. Please try again later.', ...status }));
        return;
      }
      const clinic = getClinics().find(c => c.clinicCode === code);
      if (!clinic || !body.pin || String(body.pin).trim() !== clinic.receptionPin) {
        const failure = recordFailedAttempt(req, rateKey);
        res.writeHead(failure.isLocked ? 429 : 401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, message: 'Incorrect clinic code or staff PIN.', ...failure }));
        return;
      }
      recordSuccessfulAttempt(req, rateKey);
      const user = sessionForClinic(clinic, 'receptionist');
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, ...user, user, receptionStaffName: user.name, message: 'Staff verified.' }));
      return;
    }

    // 0e. Medical Audit Trail Endpoints
    if (pathname === '/api/audit-logs' && req.method === 'GET') {
      const clinicCode = url.searchParams.get('clinicCode') || req.auth?.clinicCode || '';
      const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit') || '100', 10), 1), 500);
      if (!assertTenantAccess(req, res, clinicCode)) return;
      const logs = getAuditLogs(resolveClinicCode(clinicCode, req.auth.email, req.auth), limit);

      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, count: logs.length, logs }));
      return;
    }

    if (pathname === '/api/audit-logs' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const saved = appendAuditLog({ ...body, actorName: req.auth.name, role: req.auth.role, clinicCode: req.auth.clinicCode });
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true, log: saved }));
      } catch (err) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err.message || 'Failed to append audit log' }));
      }
      return;
    }

    // 0c-5. Register or update clinic on server
    if (pathname === '/api/clinics/register' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const { email, doctorName, clinicName, clinicCode, password } = body;
        if (String(email || '').toLowerCase() !== req.auth.email?.toLowerCase()) throw new Error('Cannot update another doctor account.');
        if (!assertTenantAccess(req, res, clinicCode)) return;
        if (clinicCode && clinicCode !== req.auth.clinicCode) throw new Error('Clinic code cannot be changed.');
        const clinic = registerOrUpdateDoctor(req.auth.email, password, doctorName, clinicName, req.auth.clinicCode);
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true, clinic: publicClinic(clinic) }));
      } catch (err) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err.message || 'Failed to register clinic' }));
      }
      return;
    }

    // 0f. Multi-Tenant Clinic Cases & Consultations Persistence (Isolated by clinicCode / email)
    if (pathname === '/api/clinic-data' && req.method === 'GET') {
      const requestedCode = url.searchParams.get('clinicCode') || req.headers['x-clinic-code'] || req.auth?.clinicCode || '';
      if (!assertTenantAccess(req, res, requestedCode)) return;
      const userEmail = req.auth.email || '';
      const clinicCode = resolveClinicCode(requestedCode, userEmail, req.auth);
      const data = restrictClinicRecords(await loadClinicDataAsync(clinicCode, userEmail, req.auth), req.auth);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, clinicCode: data.clinicCode || clinicCode, data }));
      return;
    }

    if (pathname === '/api/clinic-data' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 15 * 1024 * 1024);
        const requestedCode = body.clinicCode || url.searchParams.get('clinicCode') || req.headers['x-clinic-code'] || req.auth?.clinicCode || '';
        if (!assertTenantAccess(req, res, requestedCode)) return;
        const userEmail = req.auth.email || '';
        const clinicCode = resolveClinicCode(requestedCode, userEmail, req.auth);
        if (body.allowDeletions || body.allowEmptyOverwrite) throw new Error('Bulk deletion is not supported.');
        const result = saveClinicData(body, clinicCode, userEmail, req.auth);
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ ...result, data: restrictClinicRecords(result.data, req.auth) }));
      } catch (err) {
        res.statusCode = err.statusCode || 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err.message, code: err.code }));
      }
      return;
    }

    // 0f-2. Atomic Patient Sequence Generator (Server-authoritative)
    if (pathname === '/api/patients/next-prn' && (req.method === 'GET' || req.method === 'POST')) {
      try {
        const requestedCode = url.searchParams.get('clinicCode') || req.headers['x-clinic-code'] || req.auth?.clinicCode || '';
        if (!assertTenantAccess(req, res, requestedCode)) return;
        const clinicCode = resolveClinicCode(requestedCode, req.auth?.email || '', req.auth);
        const nextPrn = await getNextAtomicPrn(clinicCode, req.auth?.email || '', req.auth);
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true, clinicCode, nextPrn }));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err.message || 'Failed to generate PRN' }));
      }
      return;
    }

    // 0f-3. Atomic Single Patient Upsert
    if (pathname === '/api/patients/upsert' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 2 * 1024 * 1024);
        const requestedCode = body.clinicCode || url.searchParams.get('clinicCode') || req.headers['x-clinic-code'] || req.auth?.clinicCode || '';
        if (!assertTenantAccess(req, res, requestedCode)) return;
        const userEmail = req.auth.email || '';
        const result = await upsertSinglePatient(body, requestedCode, userEmail, req.auth);
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ ...result, data: restrictClinicRecords(result.data, req.auth) }));
      } catch (err) {
        res.statusCode = err.statusCode || 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err.message || 'Failed to upsert patient' }));
      }
      return;
    }

    // 0f-4. Atomic Single Visit Upsert
    if (pathname === '/api/visits/upsert' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 5 * 1024 * 1024);
        const requestedCode = body.clinicCode || url.searchParams.get('clinicCode') || req.headers['x-clinic-code'] || req.auth?.clinicCode || '';
        if (!assertTenantAccess(req, res, requestedCode)) return;
        const userEmail = req.auth.email || '';
        const result = await upsertSingleVisit(body, requestedCode, userEmail, req.auth);
        res.setHeader('Content-Type', 'application/json');
        const safeData = restrictClinicRecords(result.data, req.auth);
        res.end(JSON.stringify({ ...result, data: safeData, visit: safeData.visits.find(v => v.id === result.visit.id) }));
      } catch (err) {
        res.statusCode = err.statusCode || 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err.message || 'Failed to upsert visit' }));
      }
      return;
    }

    // 0w. Official Meta WhatsApp Cloud API Webhook Verification & Message Ingestion
    if (pathname === '/api/whatsapp/webhook') {
      const config = getWhatsAppConfig();
      const VERIFY_TOKEN = config.verifyToken;

      // Meta Webhook Verification Challenge (GET)
      if (req.method === 'GET') {
        const mode = url.searchParams.get('hub.mode');
        const token = url.searchParams.get('hub.verify_token');
        const challenge = url.searchParams.get('hub.challenge');

        if (mode === 'subscribe' && token === VERIFY_TOKEN) {
          console.log('[WhatsApp Webhook] Meta Webhook verified successfully!');
          res.statusCode = 200;
          res.setHeader('Content-Type', 'text/plain');
          res.end(challenge);
          return;
        } else {
          console.warn('[WhatsApp Webhook] Verification token mismatch. Received:', token);
          res.statusCode = 403;
          res.end('Forbidden');
          return;
        }
      }

      // Meta Incoming Message Ingestion (POST) with HMAC SHA-256 Signature Verification
      if (req.method === 'POST') {
        try {
          const rawPayload = await new Promise((resolve, reject) => {
            let data = '';
            req.on('data', chunk => {
              data += chunk;
              if (data.length > 5 * 1024 * 1024) {
                req.destroy();
                reject(new Error('Payload too large'));
              }
            });
            req.on('end', () => resolve(data));
            req.on('error', reject);
          });

          // HMAC-SHA256 Signature Verification against Meta App Secret
          const appSecret = process.env.WHATSAPP_APP_SECRET || process.env.META_APP_SECRET;
          const signatureHeader = req.headers['x-hub-signature-256'];
          if (!appSecret) {
            res.writeHead(503, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'WEBHOOK_SIGNATURE_NOT_CONFIGURED' }));
            return;
          }
          if (appSecret) {
            if (!signatureHeader) {
              console.warn('[WhatsApp Webhook] 🛑 Rejected payload: Missing x-hub-signature-256 header.');
              res.statusCode = 401;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'UNAUTHORIZED_MISSING_SIGNATURE' }));
              return;
            }
            const expectedSig = 'sha256=' + crypto.createHmac('sha256', appSecret).update(rawPayload).digest('hex');
            const sigBuf = Buffer.from(signatureHeader);
            const expBuf = Buffer.from(expectedSig);
            if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
              console.warn('[WhatsApp Webhook] 🛑 Rejected payload: Invalid HMAC SHA-256 signature.');
              res.statusCode = 401;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'UNAUTHORIZED_INVALID_SIGNATURE' }));
              return;
            }
          }

          const body = rawPayload ? JSON.parse(rawPayload) : {};
          console.log('[WhatsApp Webhook] Received a verified event.');
          // Always return 200 OK fast to acknowledge Meta
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ status: 'received' }));

          // Process incoming message asynchronously
          handleIncomingMetaWebhook(body).catch(err => {
            console.error('[WhatsApp Webhook] Async message processing error:', err);
          });
        } catch (webhookErr) {
          console.error('[WhatsApp Webhook] Error processing incoming payload:', webhookErr);
          res.statusCode = 200;
          res.end(JSON.stringify({ status: 'error_logged' }));
        }
        return;
      }
    }

    // 0w-1. WhatsApp Configuration Status Endpoint
    if (pathname === '/api/whatsapp/config' && req.method === 'GET') {
      const config = getWhatsAppConfig();
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        success: true,
        phoneNumberId: config.phoneNumberId,
        wabaId: config.wabaId,
        isConfigured: Boolean(config.accessToken),
        webhookConfigured: Boolean(process.env.WHATSAPP_APP_SECRET || process.env.META_APP_SECRET)
      }));
      return;
    }

    // 0w-2. WhatsApp Messages List for Clinic Desk
    if (pathname === '/api/whatsapp/messages' && req.method === 'GET') {
      const requestedCode = url.searchParams.get('clinicCode') || req.headers['x-clinic-code'] || req.auth?.clinicCode || '';
      if (!assertTenantAccess(req, res, requestedCode)) return;
      const clinicCode = resolveClinicCode(
        requestedCode,
        url.searchParams.get('email') || req.headers['x-user-email'] || req.auth?.email || '',
        req.auth
      );
      const prn = url.searchParams.get('prn');
      const phone = url.searchParams.get('phone');
      const messages = getClinicWhatsAppMessages(clinicCode, { patientPrn: prn, phone });

      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, clinicCode, messages }));
      return;
    }

    // 0w-3. WhatsApp Conversation Threads for Clinic Desk
    if (pathname === '/api/whatsapp/threads' && req.method === 'GET') {
      const requestedCode = url.searchParams.get('clinicCode') || req.headers['x-clinic-code'] || req.auth?.clinicCode || '';
      if (!assertTenantAccess(req, res, requestedCode)) return;
      const clinicCode = resolveClinicCode(
        requestedCode,
        url.searchParams.get('email') || req.headers['x-user-email'] || req.auth?.email || '',
        req.auth
      );
      const threads = getClinicWhatsAppThreads(clinicCode);

      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, clinicCode, threads }));
      return;
    }

    // 0w-4. Send Manual WhatsApp Message / Prescription from Doctor
    if (pathname === '/api/whatsapp/send' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const { toPhone, messageText, prn, patientId, patientName } = body;
        const requestedCode = body.clinicCode || req.headers['x-clinic-code'] || req.auth?.clinicCode || '';
        if (!assertTenantAccess(req, res, requestedCode)) return;
        const clinicCode = resolveClinicCode(
          requestedCode,
          body.email || req.headers['x-user-email'] || req.auth?.email || '',
          req.auth
        );

        if (!toPhone || !messageText) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, error: 'Phone number and message text are required' }));
          return;
        }

        const patient = loadClinicData(clinicCode, req.auth.email, req.auth).patients.find(p => p.id === patientId);
        if (!allowExternalProcessing(patient, 'whatsapp_communication', 'meta') || String(patient.phone).replace(/\D/g, '').slice(-10) !== String(toPhone).replace(/\D/g, '').slice(-10)) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'Recorded patient WhatsApp consent and an approved vendor are required.' }));
          return;
        }
        const sendResult = await sendWhatsAppTextMessage(patient.phone, messageText);
        const savedMessage = saveClinicWhatsAppMessage(clinicCode, {
          patientPrn: prn || '',
          patientId: patientId || '',
          patientName: patientName || 'Patient',
          phone: toPhone,
          direction: 'outbound',
          senderType: 'doctor',
          messageText,
          status: sendResult.success ? 'sent' : 'failed',
          metaMessageId: sendResult.data?.messages?.[0]?.id || ''
        });

        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true, sendResult, message: savedMessage }));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
      return;
    }

    // 0w-5. Trigger New Patient Registration Welcome Message
    if (pathname === '/api/whatsapp/send-welcome' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const { patient, doctorName, clinicName, contactPhone } = body;
        const requestedCode = body.clinicCode || req.headers['x-clinic-code'] || req.auth?.clinicCode || '';
        if (!assertTenantAccess(req, res, requestedCode)) return;
        const clinicCode = resolveClinicCode(
          requestedCode,
          body.email || req.headers['x-user-email'] || req.auth?.email || '',
          req.auth
        );

        const result = await sendNewPatientWelcome({
          patient,
          clinicCode,
          doctorName,
          clinicName,
          contactPhone
        });

        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true, result }));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
      return;
    }

    // 0w-6. Trigger 14-Day Automated Health Follow-Up Check-in for a Patient
    if (pathname === '/api/whatsapp/send-followup' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const { patient, doctorName, clinicName } = body;
        const requestedCode = body.clinicCode || req.headers['x-clinic-code'] || req.auth?.clinicCode || '';
        if (!assertTenantAccess(req, res, requestedCode)) return;
        const clinicCode = resolveClinicCode(
          requestedCode,
          body.email || req.headers['x-user-email'] || req.auth?.email || '',
          req.auth
        );

        const result = await sendFollowupCheckin({
          patient,
          clinicCode,
          doctorName,
          clinicName
        });

        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true, result }));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
      return;
    }

    // 0w-7. Run Batch 14-Day Follow-Up Check Across Due Patients
    if (pathname === '/api/whatsapp/run-followups' && (req.method === 'POST' || req.method === 'GET')) {
      try {
        const clinicCode = url.searchParams.get('clinicCode') || '';
        if (!assertTenantAccess(req, res, clinicCode)) return;
        const resolvedCode = resolveClinicCode(clinicCode || req.auth.clinicCode, req.auth.email, req.auth);
        const report = await runDailyFollowupCheck({ clinicCode: resolvedCode });

        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true, report }));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
      return;
    }

    // 0w-8. Simulate Incoming Patient Message (Test AI Bot & Classical Modality Extraction)
    if (pathname === '/api/whatsapp/simulate-incoming' && req.method === 'POST') {
      res.writeHead(410, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Use the verified WhatsApp webhook for incoming messages.' }));
      return;

      try {
        const body = await readJsonBody(req);
        const { fromPhone, messageText, senderName } = body;
        if (!fromPhone || !messageText) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, error: 'fromPhone and messageText are required' }));
          return;
        }

        const result = await processIncomingPatientMessage({
          fromPhone,
          incomingText: messageText,
          senderName
        });

        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(result));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
      return;
    }

    // 0w-9. AUTOMATION #1: Schedule Post-Consultation Summary (5-min delayed queue with clinical instructions & website)
    if (pathname === '/api/whatsapp/schedule-summary' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const { visit, patient, delayMs, doctorName, clinicName, website, contactPhone } = body;
        const requestedCode = body.clinicCode || req.headers['x-clinic-code'] || req.auth?.clinicCode || '';
        if (!assertTenantAccess(req, res, requestedCode)) return;
        const clinicCode = resolveClinicCode(
          requestedCode,
          body.email || req.headers['x-user-email'] || req.auth?.email || '',
          req.auth
        );

        if (!patient || !patient.phone) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, error: 'Patient phone number is required' }));
          return;
        }

        const queueResult = scheduleConsultationSummaryQueue({
          visit,
          patient,
          clinicCode,
          delayMs: typeof delayMs === 'number' ? delayMs : 300000,
          doctorName,
          clinicName,
          website,
          contactPhone
        });

        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(queueResult));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
      return;
    }

    // 0w-10. Cancel Queued Post-Consultation Summary
    if (pathname === '/api/whatsapp/cancel-summary' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const { identifier } = body;
        const requestedCode = body.clinicCode || req.headers['x-clinic-code'] || req.auth?.clinicCode || '';
        if (!assertTenantAccess(req, res, requestedCode)) return;
        const clinicCode = resolveClinicCode(
          requestedCode,
          body.email || req.headers['x-user-email'] || req.auth?.email || '',
          req.auth
        );

        const result = cancelConsultationSummaryQueue(clinicCode, identifier);
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(result));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
      return;
    }

    // 0w-11. View Queued Summaries for Clinic Desk
    if (pathname === '/api/whatsapp/scheduled-summaries' && req.method === 'GET') {
      try {
        const requestedCode = url.searchParams.get('clinicCode') || req.headers['x-clinic-code'] || req.auth?.clinicCode || '';
        if (!assertTenantAccess(req, res, requestedCode)) return;
        const clinicCode = resolveClinicCode(
          requestedCode,
          url.searchParams.get('email') || req.headers['x-user-email'] || req.auth?.email || '',
          req.auth
        );

        const list = getQueuedConsultationSummaries(clinicCode);
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true, clinicCode, summaries: list }));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
      return;
    }

    // 0w-12. Immediate Post-Consultation Summary (Manual bypass of 5-min timer)
    if (pathname === '/api/whatsapp/send-summary' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const { visit, patient, doctorName, clinicName, website, contactPhone } = body;
        const requestedCode = body.clinicCode || req.headers['x-clinic-code'] || req.auth?.clinicCode || '';
        if (!assertTenantAccess(req, res, requestedCode)) return;
        const clinicCode = resolveClinicCode(
          requestedCode,
          body.email || req.headers['x-user-email'] || req.auth?.email || '',
          req.auth
        );

        const result = await sendConsultationSummary({
          visit,
          patient,
          clinicCode,
          doctorName,
          clinicName,
          website,
          contactPhone
        });

        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(result));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
      return;
    }

    // 0w-13. AUTOMATION #2: Trigger Missed Follow-up Scanner (+2 Days Overdue)
    if (pathname === '/api/whatsapp/run-missed-followups' && (req.method === 'POST' || req.method === 'GET')) {
      try {
        const requestedCode = url.searchParams.get('clinicCode') || req.headers['x-clinic-code'] || req.auth?.clinicCode || '';
        let resolvedCode = req.auth.clinicCode;
        if (requestedCode) {
          if (!assertTenantAccess(req, res, requestedCode)) return;
          resolvedCode = resolveClinicCode(
            requestedCode,
            url.searchParams.get('email') || req.headers['x-user-email'] || req.auth?.email || '',
            req.auth
          );
        }

        const report = await scanAndSendMissedFollowups(resolvedCode);
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true, report }));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
      return;
    }

    // 0b. Audio streaming for Voice Recording 16 (Hardened with RFC 7233 range bounds checking)
    if (pathname === '/api/audio/recording-16') {
      if (!isOwnerSession(req.auth)) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'This recording is restricted to its owner.' }));
        return;
      }
      const audioPath = path.resolve(process.cwd(), 'Standard recording 16.mp3');
      if (!fs.existsSync(audioPath)) {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'text/plain');
        res.end('Audio file not found');
        return;
      }

      const stat = fs.statSync(audioPath);
      const total = stat.size;
      const range = req.headers.range;

      if (range) {
        const parts = range.replace(/bytes=/, "").split("-");
        const partialstart = parts[0];
        const partialend = parts[1];
        let start = parseInt(partialstart, 10);
        let end = partialend ? parseInt(partialend, 10) : total - 1;

        if (isNaN(start)) start = 0;
        if (isNaN(end) || end >= total) end = total - 1;

        // Validation against invalid or inverted ranges
        if (start < 0 || start > end || start >= total) {
          res.writeHead(416, {
            'Content-Range': `bytes */${total}`,
            'Content-Type': 'text/plain'
          });
          res.end('Requested Range Not Satisfiable');
          return;
        }

        const chunksize = (end - start) + 1;

        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${end}/${total}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': chunksize,
          'Content-Type': 'audio/mpeg'
        });

        const stream = fs.createReadStream(audioPath, { start, end });
        stream.on('error', (err) => {
          console.error('[Audio Stream Error]', err);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.end();
          }
        });
        stream.pipe(res);
      } else {
        res.writeHead(200, {
          'Content-Length': total,
          'Accept-Ranges': 'bytes',
          'Content-Type': 'audio/mpeg'
        });
        const stream = fs.createReadStream(audioPath);
        stream.on('error', (err) => {
          console.error('[Audio Stream Error]', err);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.end();
          }
        });
        stream.pipe(res);
      }
      return;
    }

    const database = getDatabase();

    // 1. Database Statistics
    if (pathname === '/api/stats') {
      const rubricsCount = database.prepare('SELECT COUNT(*) as count FROM rubrics').get().count;
      const remediesCount = database.prepare('SELECT COUNT(*) as count FROM remedies').get().count;
      const chaptersCount = database.prepare('SELECT COUNT(*) as count FROM chapters').get().count;
      const linksCount = database.prepare('SELECT COUNT(*) as count FROM rubric_remedies').get().count;
      const mmCount = database.prepare('SELECT COUNT(*) as count FROM materia_medica').get().count;

      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        success: true,
        stats: {
          rubrics: rubricsCount,
          remedies: remediesCount,
          chapters: chaptersCount,
          links: linksCount,
          materiaMedica: mmCount,
        }
      }));
      return;
    }

    // 2. Chapters List
    if (pathname === '/api/chapters') {
      const chapters = database.prepare('SELECT name, rubric_count FROM chapters ORDER BY rubric_count DESC').all();
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, chapters }));
      return;
    }

    // 3. Tree Main Topics for a Chapter
    if (pathname === '/api/tree-topics') {
      const chapter = url.searchParams.get('chapter') || 'Mind';
      const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit') || '60', 10), 1), 200);

      const sql = `
        SELECT
          CASE
            WHEN instr(rubric_name, ',') > 0 THEN trim(substr(rubric_name, 1, instr(rubric_name, ',') - 1))
            ELSE trim(rubric_name)
          END AS topic,
          count(*) as sub_count,
          sum(remedy_count) as total_remedies,
          min(id) as sample_id
        FROM rubrics
        WHERE chapter = ?
        GROUP BY topic
        HAVING sub_count >= 1
        ORDER BY sub_count DESC
        LIMIT ?
      `;
      const topics = database.prepare(sql).all(chapter, limit);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, chapter, topics }));
      return;
    }

    // 4. Tree Sub-Rubrics for a Topic
    if (pathname === '/api/tree-subrubrics') {
      const chapter = url.searchParams.get('chapter') || 'Mind';
      const topic = url.searchParams.get('topic') || '';
      const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit') || '100', 10), 1), 300);

      const sql = `
        SELECT id, chapter, rubric_name, full_path, remedy_count, source
        FROM rubrics
        WHERE chapter = ? AND (
          rubric_name = ?
          OR rubric_name LIKE ?
        )
        ORDER BY rubric_name ASC
        LIMIT ?
      `;
      const subrubrics = database.prepare(sql).all(chapter, topic, `${topic},%`, limit);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, chapter, topic, subrubrics }));
      return;
    }

    // 5. Search Rubrics
    if (pathname === '/api/rubrics') {
      const q = url.searchParams.get('q') || '';
      const chapter = url.searchParams.get('chapter') || 'ALL';
      const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit') || '50', 10), 1), 200);

      let rows = [];
      if (q && q.trim()) {
        const cleanQuery = q.replace(/[^a-zA-Z0-9\s]/g, ' ').trim();
        if (cleanQuery) {
          const ftsTokens = cleanQuery.split(/\s+/).filter(Boolean).map(t => `${t}*`).join(' ');
          try {
            if (chapter && chapter !== 'ALL') {
              rows = database.prepare(`
                SELECT r.id, r.chapter, r.rubric_name, r.full_path, r.remedy_count, r.source
                FROM rubrics_fts f
                JOIN rubrics r ON f.rowid = r.id
                WHERE rubrics_fts MATCH ? AND r.chapter = ?
                LIMIT ?
              `).all(ftsTokens, chapter, limit);
            } else {
              rows = database.prepare(`
                SELECT r.id, r.chapter, r.rubric_name, r.full_path, r.remedy_count, r.source
                FROM rubrics_fts f
                JOIN rubrics r ON f.rowid = r.id
                WHERE rubrics_fts MATCH ?
                LIMIT ?
              `).all(ftsTokens, limit);
            }
          } catch (ftsErr) {
            const likePat = `%${cleanQuery}%`;
            if (chapter && chapter !== 'ALL') {
              rows = database.prepare(`
                SELECT id, chapter, rubric_name, full_path, remedy_count, source
                FROM rubrics
                WHERE full_path LIKE ? AND chapter = ?
                LIMIT ?
              `).all(likePat, chapter, limit);
            } else {
              rows = database.prepare(`
                SELECT id, chapter, rubric_name, full_path, remedy_count, source
                FROM rubrics
                WHERE full_path LIKE ?
                LIMIT ?
              `).all(likePat, limit);
            }
          }
        }
      } else if (chapter && chapter !== 'ALL') {
        rows = database.prepare(`
          SELECT id, chapter, rubric_name, full_path, remedy_count, source
          FROM rubrics
          WHERE chapter = ?
          LIMIT ?
        `).all(chapter, limit);
      } else {
        rows = database.prepare(`
          SELECT id, chapter, rubric_name, full_path, remedy_count, source
          FROM rubrics
          LIMIT ?
        `).all(limit);
      }

      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, count: rows.length, rubrics: rows }));
      return;
    }

    // 6. Batch Rubrics Details with Remedies & Grades (Capped at 100)
    if (pathname === '/api/rubric-details') {
      const idsParam = url.searchParams.get('ids') || '';
      const ids = idsParam
        .split(',')
        .map(s => parseInt(s.trim(), 10))
        .filter(n => !isNaN(n) && n > 0)
        .slice(0, 100); // Protection against SQLite variable limit

      if (ids.length === 0) {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true, rubrics: [] }));
        return;
      }

      const placeholders = ids.map(() => '?').join(',');
      const rubricMeta = database.prepare(`
        SELECT id, chapter, rubric_name, full_path, remedy_count, source
        FROM rubrics
        WHERE id IN (${placeholders})
      `).all(...ids);

      const links = database.prepare(`
        SELECT rr.rubric_id, rr.grade, rem.id as remedy_id, rem.abbrev, rem.name as remedy_name
        FROM rubric_remedies rr
        JOIN remedies rem ON rr.remedy_id = rem.id
        WHERE rr.rubric_id IN (${placeholders})
        ORDER BY rr.grade DESC
      `).all(...ids);

      const linksByRubric = {};
      for (const link of links) {
        if (!linksByRubric[link.rubric_id]) {
          linksByRubric[link.rubric_id] = {};
        }
        linksByRubric[link.rubric_id][link.abbrev] = {
          remedyId: link.remedy_id,
          remedyName: link.remedy_name,
          grade: link.grade
        };
      }

      const rubricsWithRemedies = rubricMeta.map(r => ({
        ...r,
        remedies: linksByRubric[r.id] || {}
      }));

      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, rubrics: rubricsWithRemedies }));
      return;
    }

    // 7. Materia Medica Monograph
    if (pathname.startsWith('/api/materia-medica/')) {
      const param = decodeURIComponent(pathname.replace('/api/materia-medica/', '')).slice(0, 80);
      let remedy = null;

      const numId = parseInt(param, 10);
      if (!isNaN(numId) && numId > 0) {
        remedy = database.prepare('SELECT id, abbrev, name FROM remedies WHERE id = ?').get(numId);
      } else {
        remedy = database.prepare('SELECT id, abbrev, name FROM remedies WHERE abbrev = ? OR name = ? OR abbrev LIKE ? LIMIT 1').get(param, param, `${param}%`);
      }

      if (!remedy) {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: 'Remedy not found' }));
        return;
      }

      const mm = database.prepare('SELECT heading, sections_json FROM materia_medica WHERE remedy_id = ?').get(remedy.id);

      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        success: true,
        remedy,
        materiaMedica: mm ? {
          heading: mm.heading,
          sections: JSON.parse(mm.sections_json)
        } : null
      }));
      return;
    }

    // 7b. Search Remedies (for tagging remedies in new research rubrics)
    if (pathname === '/api/remedies/search') {
      const q = (url.searchParams.get('q') || '').trim();
      if (!q) {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true, remedies: [] }));
        return;
      }
      const clean = q.replace(/[^a-zA-Z0-9_\-\s]/g, '').trim();
      const rows = database.prepare(`
        SELECT id, abbrev, name
        FROM remedies
        WHERE abbrev LIKE ? OR name LIKE ?
        ORDER BY
          CASE
            WHEN lower(abbrev) = lower(?) THEN 1
            WHEN lower(abbrev) LIKE lower(?) THEN 2
            ELSE 3
          END,
          name ASC
        LIMIT 30
      `).all(`${clean}%`, `%${clean}%`, clean, `${clean}%`);

      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, remedies: rows }));
      return;
    }

    // 7c. Add New Clinical Research Rubric with Remedies & Grades
    if (pathname === '/api/rubrics/add' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const { chapter, rubricName, source, remedies = [] } = body;
        if (!chapter || !rubricName) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, message: 'Chapter and rubric name are required.' }));
          return;
        }

        const trimmedChapter = chapter.trim();
        const trimmedRubricName = rubricName.trim();
        const fullPath = `${trimmedChapter}, ${trimmedRubricName}`;
        const sourceLabel = source ? source.trim() : 'Modern Clinical Research';

        // Insert into rubrics table
        const insertRubric = database.prepare(`
          INSERT INTO rubrics (chapter, rubric_name, full_path, source, remedy_count)
          VALUES (?, ?, ?, ?, ?)
        `);
        const result = insertRubric.run(
          trimmedChapter,
          trimmedRubricName,
          fullPath,
          sourceLabel,
          remedies.length
        );
        const newRubricId = Number(result.lastInsertRowid);

        // Index in FTS5 full-text search
        try {
          database.prepare(`
            INSERT INTO rubrics_fts (rowid, full_path, chapter, source)
            VALUES (?, ?, ?, ?)
          `).run(newRubricId, fullPath, trimmedChapter, sourceLabel);
        } catch (ftsErr) {
          console.warn('FTS5 index insertion warning:', ftsErr);
        }

        // Link remedies with grades (and auto-create new remedy if not exists)
        const insLink = database.prepare(`
          INSERT OR REPLACE INTO rubric_remedies (rubric_id, remedy_id, grade)
          VALUES (?, ?, ?)
        `);
        const findRem = database.prepare('SELECT id FROM remedies WHERE lower(abbrev) = lower(?) OR lower(name) = lower(?) LIMIT 1');
        const insRem = database.prepare('INSERT INTO remedies (abbrev, name) VALUES (?, ?)');

        const linkedRemedies = {};
        for (const rem of remedies) {
          if (!rem.abbrev) continue;
          const cleanAbbr = rem.abbrev.trim().toLowerCase();
          const cleanName = rem.name ? rem.name.trim() : cleanAbbr;
          const remRow = findRem.get(cleanAbbr, cleanName);
          let remId;
          if (remRow) {
            remId = remRow.id;
          } else {
            const rIns = insRem.run(cleanAbbr, cleanName);
            remId = Number(rIns.lastInsertRowid);
          }
          const gradeNum = Math.min(Math.max(parseInt(rem.grade || '1', 10), 1), 4);
          insLink.run(newRubricId, remId, gradeNum);
          linkedRemedies[cleanAbbr] = {
            remedyId: remId,
            remedyName: cleanName,
            grade: gradeNum,
          };
        }

        // Update chapter rubric count
        database.prepare(`
          INSERT INTO chapters (name, rubric_count) VALUES (?, 1)
          ON CONFLICT(name) DO UPDATE SET rubric_count = rubric_count + 1
        `).run(trimmedChapter);

        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({
          success: true,
          rubric: {
            id: newRubricId,
            chapter: trimmedChapter,
            rubric_name: trimmedRubricName,
            full_path: fullPath,
            source: sourceLabel,
            remedy_count: remedies.length,
            remedies: linkedRemedies
          },
          message: `Successfully added rubric "${trimmedRubricName}" with ${remedies.length} remedies!`
        }));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, message: err.message || 'Failed to add rubric' }));
      }
      return;
    }

    // 7d. Bulk Import Rubrics & Research (from RadarOpus export / CSV / JSON)
    if (pathname === '/api/rubrics/bulk-import' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 10 * 1024 * 1024);
        const { items = [] } = body;
        if (!Array.isArray(items) || items.length === 0) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, message: 'No items provided for import.' }));
          return;
        }

        let addedCount = 0;
        database.exec('BEGIN TRANSACTION');
        try {
          const insRubric = database.prepare(`
            INSERT INTO rubrics (chapter, rubric_name, full_path, source, remedy_count)
            VALUES (?, ?, ?, ?, ?)
          `);
          const insFts = database.prepare(`
            INSERT INTO rubrics_fts (rowid, full_path, chapter, source)
            VALUES (?, ?, ?, ?)
          `);
          const insLink = database.prepare(`
            INSERT OR REPLACE INTO rubric_remedies (rubric_id, remedy_id, grade)
            VALUES (?, ?, ?)
          `);
          const findRem = database.prepare('SELECT id FROM remedies WHERE lower(abbrev) = lower(?) OR lower(name) = lower(?) LIMIT 1');
          const insRem = database.prepare('INSERT INTO remedies (abbrev, name) VALUES (?, ?)');
          const updChap = database.prepare(`
            INSERT INTO chapters (name, rubric_count) VALUES (?, 1)
            ON CONFLICT(name) DO UPDATE SET rubric_count = rubric_count + 1
          `);

          for (const item of items) {
            if (!item.chapter || !item.rubricName) continue;
            const chap = item.chapter.trim();
            const rName = item.rubricName.trim();
            const fPath = `${chap}, ${rName}`;
            const src = item.source ? item.source.trim() : 'RadarOpus Import / Modern Proving';
            const remList = item.remedies || [];

            const rRes = insRubric.run(chap, rName, fPath, src, remList.length);
            const rubId = Number(rRes.lastInsertRowid);
            try {
              insFts.run(rubId, fPath, chap, src);
            } catch (e) {}

            for (const rem of remList) {
              if (!rem.abbrev) continue;
              const ab = rem.abbrev.trim().toLowerCase();
              const remRow = findRem.get(ab, rem.name || ab);
              let rId;
              if (remRow) {
                rId = remRow.id;
              } else {
                const rIns = insRem.run(ab, rem.name || ab);
                rId = Number(rIns.lastInsertRowid);
              }
              const gNum = Math.min(Math.max(parseInt(rem.grade || '1', 10), 1), 4);
              insLink.run(rubId, rId, gNum);
            }
            updChap.run(chap);
            addedCount++;
          }
          database.exec('COMMIT');
        } catch (txErr) {
          database.exec('ROLLBACK');
          throw txErr;
        }

        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({
          success: true,
          addedCount,
          message: `Successfully imported ${addedCount} rubrics into Master Repertory Database!`
        }));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, message: err.message || 'Bulk import failed' }));
      }
      return;
    }

    // 8. Google Sheet Live Connection Configuration
    if (pathname === '/api/sheet-config' && req.method === 'GET') {
      const configPath = path.join(CLINICAL_DATA_DIR, `sheet_config_${req.auth.clinicCode.toLowerCase()}.json`);
      let config = {
        sheetUrl: 'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit',
        webhookUrl: '',
        autoSyncEnabled: true,
        lastSyncedAt: new Date().toISOString(),
        totalSyncedRows: 18
      };
      if (fs.existsSync(configPath)) {
        try {
          config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        } catch (e) {}
      }
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, config }));
      return;
    }

    if (pathname === '/api/sheet-config' && req.method === 'POST') {
      try {
        const newConfig = await readJsonBody(req, 512 * 1024);
        if (newConfig.webhookUrl && !isValidExternalWebhook(newConfig.webhookUrl)) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, error: 'Invalid or restricted webhook URL. Must be a public HTTPS endpoint.' }));
          return;
        }

        const configPath = path.join(CLINICAL_DATA_DIR, `sheet_config_${req.auth.clinicCode.toLowerCase()}.json`);
        fs.writeFileSync(configPath, JSON.stringify(newConfig, null, 2));
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true, config: newConfig }));
      } catch (e) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: e.message || 'Invalid JSON payload' }));
      }
      return;
    }

    // 9. Real-Time Sync Entry into Live Connected Google Sheet (SSRF protected)
    if (pathname === '/api/sync-to-google-sheet' && req.method === 'POST') {
      res.statusCode = 410;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: false, error: 'Use the consent-checked clinic Sheets sync endpoint.' }));
      return;
    }

    // 10a. Google Sheets - Get Doctor's personal sheet link
    if (pathname === '/api/sheets/my-sheet' && req.method === 'GET') {
      try {
        const requestedCode = url.searchParams.get('clinicCode') || req.auth?.clinicCode || '';
        if (!assertTenantAccess(req, res, requestedCode)) return;

        const doctorName = url.searchParams.get('doctorName') || req.auth?.name || '';
        const email = url.searchParams.get('email') || req.auth?.email || '';
        let spreadsheetId = '';

        const cleanEmail = (req.auth.email || '').trim().toLowerCase();
        const cleanCode = resolveClinicCode(requestedCode, email, req.auth);
        const isOwner = cleanCode === 'PEACE' && OWNER_EMAILS.includes(cleanEmail);

        const clinics = getClinics();
        const clinic = clinics.find(c => c.clinicCode === cleanCode);

        if (!spreadsheetId && clinic?.googleSpreadsheetId) {
          spreadsheetId = clinic.googleSpreadsheetId;
        }

        // STRICT PRIVACY: If not owner and no custom sheet configured, DO NOT expose master sheet!
        if (!spreadsheetId && !isOwner) {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({
            success: true,
            hasConnectedSheet: false,
            directUrl: null,
            message: 'No private Google Sheet connected for this clinic.'
          }));
          return;
        }

        const targetSheetId = spreadsheetId || (isOwner ? DEFAULT_SPREADSHEET_ID : null);
        const result = await getDoctorSheetLink(doctorName, email, targetSheetId);
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ ...result, hasConnectedSheet: Boolean(result.directUrl) }));
      } catch (err) {
        console.error('[Google Sheets My-Sheet Error]:', err.message);
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err.message || 'Failed to get doctor sheet link' }));
      }
      return;
    }

    // 10b. Update Clinic Google Sheet Connection
    if (pathname === '/api/clinics/update-sheet' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const { clinicCode, email, spreadsheetId, doctorName } = body;
        const requestedCode = clinicCode || req.auth?.clinicCode || '';
        if (!assertTenantAccess(req, res, requestedCode)) return;

        if (!spreadsheetId) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, error: 'Spreadsheet ID is required' }));
          return;
        }
        const cleanCode = resolveClinicCode(requestedCode, email || req.auth?.email, req.auth);
        const clinics = getClinics();
        const idx = clinics.findIndex(c => c.clinicCode === cleanCode);
        assertSheetConnection(req.auth, spreadsheetId, cleanCode);
        const sheetUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
        if (idx >= 0) {
          clinics[idx].googleSpreadsheetId = spreadsheetId;
          clinics[idx].googleSpreadsheetUrl = sheetUrl;
          saveClinicsList(clinics);
        }
        // Ensure structure on doctor's private sheet
        ensureSheetStructure(spreadsheetId, doctorName).catch(e => console.warn('Background sheet structure error:', e));

        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true, clinicCode: cleanCode, spreadsheetId, directUrl: sheetUrl }));
      } catch (err) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
      return;
    }

    // 10. Google Sheets CRM - Verify connection and ensure tabs
    if (pathname === '/api/sheets/verify' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        if (!body.spreadsheetId) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, error: 'Spreadsheet ID is required' }));
          return;
        }
        const cleanCode = resolveClinicCode(body.clinicCode, req.auth.email, req.auth);
        if (!assertTenantAccess(req, res, body.clinicCode)) return;
        assertSheetConnection(req.auth, body.spreadsheetId, cleanCode);
        const result = await ensureSheetStructure(body.spreadsheetId, req.auth.name);

        // Auto-persist to clinic profile if clinicCode or email is supplied
        if (result.success && (body.clinicCode || body.email)) {
          const cleanCode = resolveClinicCode(body.clinicCode, req.auth.email, req.auth);
          const clinics = getClinics();
          const idx = clinics.findIndex(c => c.clinicCode === cleanCode);
          if (idx >= 0) {
            clinics[idx].googleSpreadsheetId = body.spreadsheetId;
            clinics[idx].googleSpreadsheetUrl = `https://docs.google.com/spreadsheets/d/${body.spreadsheetId}/edit`;
            saveClinicsList(clinics);
          }
        }

        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(result));
      } catch (err) {
        console.error('[Google Sheets Verify Error]:', err.message);
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err.message || 'Failed to verify Google Sheet' }));
      }
      return;
    }

    // 11. Google Sheets CRM - Sync clinical event (login, patient, consultation, transcript)
    if (pathname === '/api/sheets/sync-event' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 1024 * 1024);
        if (!body.spreadsheetId || !body.eventType || !body.payload) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, error: 'Missing spreadsheetId, eventType, or payload' }));
          return;
        }
        const clinic = getClinics().find(c => c.clinicCode === req.auth.clinicCode);
        const target = clinic?.googleSpreadsheetId || (isOwnerSession(req.auth) ? DEFAULT_SPREADSHEET_ID : null);
        if (!target || body.spreadsheetId !== target) throw new Error('Spreadsheet does not belong to this clinic.');
        if (body.eventType !== 'login') {
          const records = loadClinicData(req.auth.clinicCode, req.auth.email, req.auth);
          const patient = records.patients.find(p => p.id === body.payload.patientId || p.prn === body.payload.prn);
          if (!allowExternalProcessing(patient, 'google_sheet_sync', 'google')) throw new Error('Patient sheet-sync consent and approved vendor are required.');
        }
        const result = await syncClinicEvent(target, body.eventType, { ...body.payload, doctorName: clinic?.doctorName || req.auth.name, email: req.auth.email, clinicCode: req.auth.clinicCode });
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true, result }));
      } catch (err) {
        console.error('[Google Sheets Sync Error]:', err.message);
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err.message || 'Failed to sync event' }));
      }
      return;
    }

    if (pathname === '/api/ai-voice-analyze' && ['GET', 'POST', 'PUT'].includes(req.method)) {
      try {
        const body = req.method !== 'GET' ? await readJsonBody(req, req.method === 'PUT' ? 16 * 1024 : 20 * 1024 * 1024) : { patientId: url.searchParams.get('patientId') };
        const clinic = await loadClinicDataAsync(req.auth.clinicCode, req.auth.email, req.auth);
        const patient = clinic.patients.find(p => p.id === body.patientId);
        if (!patient) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'Select a patient from your clinic before recording.' }));
          return;
        }
        if (req.method === 'PUT') {
          const saved = saveClinicData({ patients: [{ ...patient, consent: body.consent }], baseData: clinic }, req.auth.clinicCode, req.auth.email, req.auth);
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: true, consent: saved.data.patients.find(p => p.id === patient.id).consent }));
          return;
        }
        if (!hasConsent(patient, 'ai_transcript_processing')) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'Record the patient’s choice using Patient Recording Permission before starting.' }));
          return;
        }
        if (!vendorApproved('google')) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'The clinic administrator must approve Google for voice processing before recording can start.' }));
          return;
        }
        if (!process.env.GEMINI_API_KEY) {
          res.writeHead(503, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'Voice processing is not configured. Contact the clinic administrator.' }));
          return;
        }
        if (req.method === 'GET') {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: true }));
          return;
        }
        let transcript = typeof body.transcript === 'string' ? body.transcript.trim() : '';
        let speakerSegments = [];
        let warning = '';
        if (body.audioBase64) {
          if (typeof body.audioBase64 !== 'string') throw new Error('Invalid recording payload.');
          const encoded = body.audioBase64.replace(/^data:[^,]*,/, '').trim();
          if (!encoded || encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw new Error('Invalid recording payload.');
          const audio = await transcribeVoiceAudio(Buffer.from(encoded, 'base64'), body.mimeType, body.language,
            allowExternalProcessing(patient, 'ai_transcript_processing', 'groq'));
          transcript = audio.transcript;
          speakerSegments = audio.speakerSegments;
          warning = audio.warning || '';
        }
        if (!transcript) {
          res.writeHead(422, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'No speech was captured. Check the microphone and record again.' }));
          return;
        }
        let result;
        try {
          result = await analyzeVoiceWithGemini(getDatabase(), scrubForAI(transcript, patient), process.env.GEMINI_API_KEY);
        } catch {
          result = retainedVoiceTranscript(transcript);
        }
        result = result || retainedVoiceTranscript(transcript);
        result.rawTranscript = transcript;
        result.speakerSegments = speakerSegments;
        if (warning) result.warning = [warning, result.warning].filter(Boolean).join(' ');
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true, result, transcript }));
      } catch (err) {
        console.error('[AI Voice Analyze Error]:', err.name);
        res.statusCode = req.method === 'PUT' ? 400 : 502;
        res.setHeader('Content-Type', 'application/json');
        const safeMessage = /^(The recording|This audio|Invalid recording|Speaker transcription|No intelligible speech|Transcription timed out|Record consent|Record the guardian|Another staff member)/.test(err.message)
          ? err.message : 'Voice processing failed. Your recording can be retried.';
        res.end(JSON.stringify({ success: false, error: safeMessage }));
      }
      return;
    }

    next();
  } catch (err) {
    console.error('[API Internal Error]:', err);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ success: false, error: 'Internal Server Error' }));
  }
}

// 0w-9. Schedule daily automated 14-day health follow-up check
let followupIntervalInitialized = false;
export function initWhatsAppScheduler() {
  if (followupIntervalInitialized) return;
  followupIntervalInitialized = true;
  const initTimer = setTimeout(() => {
    runDailyFollowupCheck().catch(e => console.warn('[WhatsApp Daily Follow-Up] Initial check notice:', e.message));
  }, 15000);
  initTimer.unref?.();

  // Every 24 hours
  const dailyInterval = setInterval(() => {
    runDailyFollowupCheck().catch(e => console.warn('[WhatsApp Daily Follow-Up] Cron error:', e.message));
  }, 24 * 60 * 60 * 1000);
  dailyInterval.unref?.();
}
initWhatsAppScheduler();
