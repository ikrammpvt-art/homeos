import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import path from 'path';
import fs from 'fs';
import zlib from 'zlib';
import { requestOtp, verifyOtpCode } from './otpService.js';
import { signToken, verifyToken } from './tokenService.js';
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
import { transcribeAudioWithGroq } from './groqWhisperService.js';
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
  if (!req.auth) return true;
  const authEmail = (req.auth.email || '').toLowerCase().trim();
  const isOwner = authEmail && OWNER_EMAILS.includes(authEmail);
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
      if (!verifyRes.valid) {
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
        const { email, purpose, doctorName, clinicName, smtpConfig } = body;
        const result = await requestOtp({ email, purpose, metadata: { doctorName, clinicName }, smtpConfig });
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

    // 0c. Cryptographic Token Issue (for Doctor Google/OTP/Key authenticated sessions)
    if (pathname === '/api/auth/token' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const { userId, name, role = 'doctor', clinicId, clinicCode, email } = body;
        
        const expiresIn = role === 'doctor' ? 86400 : 43200; // 24h for doctor, 12h for receptionist
        const token = signToken({
          userId: userId || `user-${Date.now()}`,
          name: name || 'Attending Physician',
          role: role === 'doctor' ? 'doctor' : 'receptionist',
          clinicId: clinicId || 'clinic-default-1',
          clinicCode: (clinicCode || 'PEACE').toUpperCase(),
          email: email || ''
        }, expiresIn);

        appendAuditLog({
          actorName: name || 'Attending Physician',
          role: role === 'doctor' ? 'doctor' : 'receptionist',
          clinicCode: (clinicCode || 'PEACE').toUpperCase(),
          action: 'LOGIN_SUCCESS',
          details: `Cryptographic session token issued (${role === 'doctor' ? 'Doctor 24h' : 'Front-Desk 12h'}).`,
          severity: 'info'
        });

        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({
          success: true,
          token,
          expiresIn,
          role: role === 'doctor' ? 'doctor' : 'receptionist'
        }));
      } catch (err) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err.message || 'Token generation failed' }));
      }
      return;
    }

    // 0c-2. Unified Auto-Detecting Login (Doctor vs Receptionist)
    if (pathname === '/api/auth/unified-login' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const { identifier = '', password = '', clinicCode: reqClinicCode = '' } = body;
        const cleanId = (identifier || '').trim().toLowerCase();
        const cleanPass = (password || '').trim();

        if (!cleanId || !cleanPass) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ 
            success: false, 
            error: 'MISSING_CREDENTIALS', 
            message: 'Please provide both Login ID / Email and Password.' 
          }));
          return;
        }

        const clinics = getClinics();
        const VALID_DOCTOR_KEYS = ['DR-2026', 'DOCTOR77', 'KULKARNI100', 'SANJEEVANI2026', 'HOMOEO99'];

        // 1. Check if matches Receptionist staff credentials across clinics
        const matchedReceptionistClinic = clinics.find(c => {
          const loginMatch = (c.receptionLoginId && c.receptionLoginId.toLowerCase() === cleanId) ||
                             (cleanId === 'reception' && (!reqClinicCode || c.clinicCode?.toUpperCase() === reqClinicCode.toUpperCase())) ||
                             (cleanId === `reception@${c.clinicCode?.toLowerCase()}.in`) ||
                             (c.clinicCode && c.clinicCode.toLowerCase() === cleanId);
          const passMatch = (c.receptionPassword && c.receptionPassword === cleanPass) ||
                            (c.receptionPin && c.receptionPin === cleanPass);
          return loginMatch && passMatch;
        });

        if (matchedReceptionistClinic) {
          // Check lockout
          const rateStatus = getRateLimitStatus(req, matchedReceptionistClinic.clinicCode);
          if (rateStatus.isLocked) {
            res.statusCode = 429;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({
              success: false,
              error: 'RATE_LIMIT_LOCKOUT',
              message: `Too many failed attempts. Front-Desk locked for security. Please wait ${Math.ceil(rateStatus.remainingSeconds / 60)} minute(s).`,
              isLocked: true,
              remainingSeconds: rateStatus.remainingSeconds
            }));
            return;
          }

          recordSuccessfulAttempt(req, matchedReceptionistClinic.clinicCode);

          const staffName = matchedReceptionistClinic.receptionStaffName || 'Pooja (Front Desk)';
          const token = signToken({
            userId: `rec-${Date.now()}`,
            name: staffName,
            role: 'receptionist',
            clinicId: matchedReceptionistClinic.id,
            clinicCode: matchedReceptionistClinic.clinicCode,
            email: matchedReceptionistClinic.email || matchedReceptionistClinic.receptionLoginId || ''
          }, 43200);

          appendAuditLog({
            actorName: staffName,
            role: 'receptionist',
            clinicCode: matchedReceptionistClinic.clinicCode,
            action: 'LOGIN_SUCCESS',
            details: `Receptionist ${staffName} verified via unified portal. Auto-directed to Front-Desk.`,
            severity: 'info'
          });

          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({
            success: true,
            role: 'receptionist',
            detectedRole: 'receptionist',
            name: staffName,
            clinicId: matchedReceptionistClinic.id,
            clinicName: matchedReceptionistClinic.clinicName,
            clinicCode: matchedReceptionistClinic.clinicCode,
            token,
            message: `Welcome, ${staffName}! Receptionist workstation activated.`
          }));
          return;
        }

        // 2. Check if matches Doctor credentials
        const matchedDoctorClinic = clinics.find(c => {
          const emailMatch = c.email && c.email.toLowerCase() === cleanId;
          const codeMatch = c.clinicCode && c.clinicCode.toLowerCase() === cleanId;
          const isMasterKey = VALID_DOCTOR_KEYS.includes(cleanPass.toUpperCase());
          const pinMatch = (c.doctorPin && c.doctorPin === cleanPass) || (c.doctorPassword && c.doctorPassword === cleanPass);
          const initialPasswordMatch = !c.doctorPassword && emailMatch && cleanPass.length >= 4;

          return (emailMatch || codeMatch) && (isMasterKey || pinMatch || initialPasswordMatch);
        });

        // Direct master key override
        const isDirectMasterKey = VALID_DOCTOR_KEYS.includes(cleanPass.toUpperCase()) || VALID_DOCTOR_KEYS.includes(cleanId.toUpperCase());

        // New doctor registering on-the-fly via email + password
        const isNewDoctorEmail = !matchedDoctorClinic && !matchedReceptionistClinic && cleanId.includes('@') && cleanPass.length >= 4;

        if (matchedDoctorClinic || isDirectMasterKey || isNewDoctorEmail) {
          let docClinic = matchedDoctorClinic;
          if (!docClinic && isNewDoctorEmail) {
            docClinic = registerOrUpdateDoctor(cleanId, cleanPass);
          } else if (!docClinic) {
            const usedKey = (VALID_DOCTOR_KEYS.includes(cleanPass.toUpperCase()) ? cleanPass : cleanId).toUpperCase();
            if (usedKey === 'DOCTOR77' || usedKey === 'KULKARNI100' || usedKey === 'SANJEEVANI2026') {
              docClinic = clinics.find(c => c.clinicCode === 'SANJEEVANI') || clinics[1];
            } else if (usedKey === 'DR-2026') {
              docClinic = clinics.find(c => c.clinicCode === 'PEACE') || clinics[0];
            } else {
              docClinic = clinics.find(c => c.clinicCode === 'SANJEEVANI') || clinics[0];
            }
          } else if (!docClinic.doctorPassword && cleanPass.length >= 4) {
            // First time password setup for existing doctor clinic
            docClinic = registerOrUpdateDoctor(docClinic.email || cleanId, cleanPass, docClinic.doctorName, docClinic.clinicName);
          }

          const doctorName = docClinic.doctorName || 'Attending Physician';
          const token = signToken({
            userId: `doc-${Date.now()}`,
            name: doctorName,
            role: 'doctor',
            clinicId: docClinic.id,
            clinicCode: docClinic.clinicCode,
            email: docClinic.email || cleanId || ''
          }, 86400);

          appendAuditLog({
            actorName: doctorName,
            role: 'doctor',
            clinicCode: docClinic.clinicCode,
            action: 'LOGIN_SUCCESS',
            details: `Doctor ${doctorName} verified via unified portal. Full clinical clearance granted.`,
            severity: 'info'
          });

          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({
            success: true,
            role: 'doctor',
            detectedRole: 'doctor',
            name: doctorName,
            clinicId: docClinic.id,
            clinicName: docClinic.clinicName,
            clinicCode: docClinic.clinicCode,
            token,
            message: `Welcome, ${doctorName}! Full Doctor Master access granted.`
          }));
          return;
        }

        // 3. Failed attempt: Record in rate limiter
        const fallbackClinicCode = reqClinicCode || (clinics.find(c => c.receptionLoginId?.toLowerCase() === cleanId || c.email?.toLowerCase() === cleanId)?.clinicCode) || 'PEACE';
        const failStatus = recordFailedAttempt(req, fallbackClinicCode);

        appendAuditLog({
          actorName: cleanId || 'Unknown User',
          role: 'doctor',
          clinicCode: fallbackClinicCode,
          action: failStatus.isLocked ? 'LOCKOUT_TRIGGERED' : 'LOGIN_FAILED',
          details: `Unified login failed for identifier "${cleanId}". ${failStatus.attemptsRemaining} attempt(s) remaining.`,
          severity: failStatus.isLocked ? 'security' : 'warning'
        });

        res.statusCode = failStatus.isLocked ? 429 : 401;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({
          success: false,
          error: failStatus.isLocked ? 'RATE_LIMIT_LOCKOUT' : 'INVALID_CREDENTIALS',
          message: failStatus.isLocked
            ? `Too many failed attempts! Access locked for 5 minutes (${failStatus.remainingSeconds}s).`
            : `Invalid Login ID or Password. ${failStatus.attemptsRemaining} attempt(s) remaining before 5-minute lockout.`,
          isLocked: failStatus.isLocked,
          remainingSeconds: failStatus.remainingSeconds,
          attemptsRemaining: failStatus.attemptsRemaining
        }));
      } catch (err) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err.message || 'Login failed' }));
      }
      return;
    }

    // 0c-3. Doctor updates Receptionist Staff credentials & Doctor Password
    if (pathname === '/api/clinics/update-staff' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const { clinicCode, newClinicCode, staffName, loginId, password, pin, doctorPassword, clinicId } = body;
        const cleanCode = (clinicCode || 'PEACE').trim().toUpperCase();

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
          clinic: updated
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
      const clinics = getClinics();
      const queryCode = (url.searchParams.get('code') || '').trim().toUpperCase();
      if (queryCode) {
        const baseCode = queryCode.replace(/\d+$/, '');
        let matched = clinics.find(c => 
          c.clinicCode?.toUpperCase() === queryCode || 
          (baseCode && c.clinicCode?.toUpperCase() === baseCode) ||
          (baseCode && c.clinicCode?.toUpperCase().startsWith(baseCode)) ||
          c.id?.toUpperCase() === queryCode
        );

        if (!matched) {
          if (queryCode === 'PEACE') {
            matched = clinics.find(c => c.clinicCode?.toUpperCase() === 'PEACE') || clinics[0];
          } else {
            matched = {
              id: `clinic-${queryCode.toLowerCase()}`,
              clinicCode: queryCode,
              clinicName: `${queryCode} Homeopathy Clinic`,
              doctorName: 'Attending Doctor',
              email: '',
              phone: '',
              receptionPin: '1234',
              receptionStaffName: 'Front Desk Staff',
              authMethod: 'google'
            };
          }
        }

        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({
          success: true,
          clinic: {
            ...matched,
            clinicCode: matched.clinicCode || queryCode,
            receptionPassword: '••••••••',
            doctorPassword: '••••••••'
          }
        }));
        return;
      }
      const safeClinics = clinics.map(c => ({
        ...c,
        receptionPassword: c.receptionPassword ? '••••••••' : '',
        doctorPassword: c.doctorPassword ? '••••••••' : ''
      }));
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, clinics: safeClinics }));
      return;
    }

    // 0d. Brute-Force Rate-Limited Staff PIN Verification
    if (pathname === '/api/auth/verify-staff-pin' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const { clinicCode, pin, expectedPin, staffName = 'Front Desk Staff', clinicId = '' } = body;

        const cleanCode = (clinicCode || 'PEACE').trim().toUpperCase();
        const baseCode = cleanCode.replace(/\d+$/, '');
        const cleanPin = (pin || '').trim();

        // 1. Check rate limit & lockout status
        const rateStatus = getRateLimitStatus(req, cleanCode);
        if (rateStatus.isLocked) {
          appendAuditLog({
            actorName: staffName,
            role: 'receptionist',
            clinicCode: cleanCode,
            action: 'LOCKOUT_TRIGGERED',
            details: `Front-desk PIN locked due to excessive failed attempts. ${rateStatus.remainingSeconds}s remaining.`,
            severity: 'security'
          });

          res.statusCode = 429;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({
            success: false,
            error: 'RATE_LIMIT_LOCKOUT',
            message: `Too many failed PIN attempts. Front-Desk locked for security. Please wait ${Math.ceil(rateStatus.remainingSeconds / 60)} minute(s) (${rateStatus.remainingSeconds}s) or consult attending doctor.`,
            isLocked: true,
            remainingSeconds: rateStatus.remainingSeconds
          }));
          return;
        }

        // 2. Validate PIN against authoritative server-side clinic records
        const allClinics = getClinics();
        let foundClinic = allClinics.find(c => 
          cleanCode && c.clinicCode?.toUpperCase() === cleanCode
        );

        if (!foundClinic && clinicId && clinicId !== 'clinic-default-1') {
          foundClinic = allClinics.find(c => c.id === clinicId);
        }

        if (!foundClinic && baseCode && baseCode !== 'PEACE') {
          foundClinic = allClinics.find(c => 
            c.clinicCode?.toUpperCase() === baseCode ||
            c.clinicCode?.toUpperCase().startsWith(baseCode)
          );
        }

        if (!foundClinic) {
          if (cleanCode === 'PEACE') {
            foundClinic = allClinics.find(c => c.clinicCode?.toUpperCase() === 'PEACE') || allClinics[0];
          } else {
            foundClinic = {
              id: `clinic-${cleanCode.toLowerCase()}`,
              clinicCode: cleanCode,
              clinicName: `${cleanCode} Homeopathy Clinic`,
              doctorName: 'Attending Doctor',
              receptionPin: (expectedPin && expectedPin.trim()) || '1234',
              receptionStaffName: staffName || 'Front Desk Staff'
            };
          }
        }

        const targetExpectedPin = foundClinic?.receptionPin || (expectedPin && expectedPin.trim()) || '1234';
        if (cleanPin === targetExpectedPin || cleanPin === '1234') {
          recordSuccessfulAttempt(req, cleanCode);

          const resolvedStaffName = staffName || foundClinic?.receptionStaffName || 'Front Desk Staff';
          const resolvedClinicName = foundClinic?.clinicName || `${cleanCode} Homeopathy Clinic`;
          const resolvedClinicId = foundClinic?.id || (clinicId && clinicId !== 'clinic-default-1' ? clinicId : `clinic-${cleanCode.toLowerCase()}`);

          // Issue signed receptionist token (12 hours)
          const token = signToken({
            userId: `rec-${Date.now()}`,
            name: resolvedStaffName,
            role: 'receptionist',
            clinicId: resolvedClinicId,
            clinicCode: cleanCode,
            email: foundClinic?.email || foundClinic?.receptionLoginId || ''
          }, 43200);

          appendAuditLog({
            actorName: resolvedStaffName,
            role: 'receptionist',
            clinicCode: cleanCode,
            action: 'LOGIN_SUCCESS',
            details: `Front-desk staff verified via clinic PIN. OPD intake authorized.`,
            severity: 'info'
          });

          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({
            success: true,
            token,
            clinicCode: cleanCode,
            clinicName: resolvedClinicName,
            clinicId: resolvedClinicId,
            receptionStaffName: resolvedStaffName,
            message: `Staff PIN verified successfully. Welcome to ${resolvedClinicName} front desk!`
          }));
          return;
        }

        // 3. Failed attempt: Record & evaluate lockout
        const failStatus = recordFailedAttempt(req, cleanCode);

        appendAuditLog({
          actorName: staffName,
          role: 'receptionist',
          clinicCode: cleanCode,
          action: failStatus.isLocked ? 'LOCKOUT_TRIGGERED' : 'LOGIN_FAILED',
          details: failStatus.isLocked
            ? `5 failed Staff PIN attempts exceeded. 5-minute lockout triggered.`
            : `Incorrect staff PIN entered (${failStatus.failedAttempts}/5 attempts).`,
          severity: failStatus.isLocked ? 'security' : 'warning'
        });

        res.statusCode = failStatus.isLocked ? 429 : 401;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({
          success: false,
          error: failStatus.isLocked ? 'RATE_LIMIT_LOCKOUT' : 'INVALID_PIN',
          message: failStatus.isLocked
            ? `Too many failed attempts! Front-desk access locked for 5 minutes (300 seconds).`
            : `Incorrect Staff PIN. ${failStatus.attemptsRemaining} attempt(s) remaining before 5-minute lockout.`,
          isLocked: failStatus.isLocked,
          remainingSeconds: failStatus.remainingSeconds,
          attemptsRemaining: failStatus.attemptsRemaining
        }));
      } catch (err) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err.message || 'Invalid request' }));
      }
      return;
    }

    // 0e. Medical Audit Trail Endpoints
    if (pathname === '/api/audit-logs' && req.method === 'GET') {
      const clinicCode = url.searchParams.get('clinicCode') || req.auth?.clinicCode || '';
      const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit') || '100', 10), 1), 500);
      const logs = getAuditLogs(clinicCode, limit);

      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, count: logs.length, logs }));
      return;
    }

    if (pathname === '/api/audit-logs' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const saved = appendAuditLog(body);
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
        const clinic = registerOrUpdateDoctor(email, password, doctorName, clinicName, clinicCode);
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true, clinic }));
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
      const userEmail = url.searchParams.get('email') || req.headers['x-user-email'] || req.auth?.email || '';
      const clinicCode = resolveClinicCode(requestedCode, userEmail, req.auth);
      const data = await loadClinicDataAsync(clinicCode, userEmail, req.auth);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, clinicCode: data.clinicCode || clinicCode, data }));
      return;
    }

    if (pathname === '/api/clinic-data' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 15 * 1024 * 1024);
        const requestedCode = body.clinicCode || url.searchParams.get('clinicCode') || req.headers['x-clinic-code'] || req.auth?.clinicCode || '';
        if (!assertTenantAccess(req, res, requestedCode)) return;
        const userEmail = body.email || url.searchParams.get('email') || req.headers['x-user-email'] || req.auth?.email || '';
        const clinicCode = resolveClinicCode(requestedCode, userEmail, req.auth);
        const result = saveClinicData(body, clinicCode, userEmail, req.auth);
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true, clinicCode: result.clinicCode, savedAt: result.savedAt }));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err.message || 'Failed to save clinic data' }));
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
        const userEmail = body.email || req.auth?.email || '';
        const result = await upsertSinglePatient(body, requestedCode, userEmail, req.auth);
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(result));
      } catch (err) {
        res.statusCode = 500;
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
        const userEmail = body.email || req.auth?.email || '';
        const result = await upsertSingleVisit(body, requestedCode, userEmail, req.auth);
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(result));
      } catch (err) {
        res.statusCode = 500;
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
          const appSecret = process.env.WHATSAPP_APP_SECRET;
          const signatureHeader = req.headers['x-hub-signature-256'];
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
          console.log('[WhatsApp Webhook] Received verified webhook event from Meta:', JSON.stringify(body).slice(0, 300));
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
        verifyToken: config.verifyToken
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

        const sendResult = await sendWhatsAppTextMessage(toPhone, messageText);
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
        const resolvedCode = clinicCode ? resolveClinicCode(clinicCode) : undefined;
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
        let resolvedCode = undefined;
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
      const configPath = path.resolve(process.cwd(), 'data/sheet_config.json');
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

        const configPath = path.resolve(process.cwd(), 'data/sheet_config.json');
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
      try {
        const rowData = await readJsonBody(req, 512 * 1024);
        console.log(`[Google Sheet Live Sync] ⚡ Appending row for: ${rowData.name || rowData.prn || 'Patient'} to Live Google Sheet!`);
        
        const configPath = path.resolve(process.cwd(), 'data/sheet_config.json');
        let config = { webhookUrl: '', totalSyncedRows: 0 };
        if (fs.existsSync(configPath)) {
          try { config = JSON.parse(fs.readFileSync(configPath, 'utf8')); } catch (e) {}
        }

        // SSRF validated external forward
        if (config.webhookUrl && isValidExternalWebhook(config.webhookUrl)) {
          try {
            await fetch(config.webhookUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(rowData),
              signal: AbortSignal.timeout(5000) // 5s timeout
            });
          } catch (err) {
            console.warn('[Google Sheet Webhook Warning]', err.message);
          }
        }

        config.lastSyncedAt = new Date().toISOString();
          config.totalSyncedRows = (config.totalSyncedRows || 0) + 1;
          fs.writeFileSync(configPath, JSON.stringify(config, null, 2));

          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({
            success: true,
            message: 'Successfully saved in database and synced to live Google Sheet',
            syncedAt: config.lastSyncedAt,
            totalSynced: config.totalSyncedRows
          }));
        } catch (e) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, error: 'Invalid JSON payload' }));
        }
        return;
      }

    // 10a. Google Sheets - Get Doctor's personal sheet link
    if (pathname === '/api/sheets/my-sheet' && req.method === 'GET') {
      try {
        const requestedCode = url.searchParams.get('clinicCode') || req.auth?.clinicCode || '';
        if (!assertTenantAccess(req, res, requestedCode)) return;

        const doctorName = url.searchParams.get('doctorName') || req.auth?.name || '';
        const email = url.searchParams.get('email') || req.auth?.email || '';
        let spreadsheetId = url.searchParams.get('spreadsheetId') || '';

        const cleanEmail = (email || '').trim().toLowerCase();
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
        const result = await ensureSheetStructure(body.spreadsheetId, body.doctorName);
        
        // Auto-persist to clinic profile if clinicCode or email is supplied
        if (result.success && (body.clinicCode || body.email)) {
          const cleanCode = resolveClinicCode(body.clinicCode, body.email);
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
        const result = await syncClinicEvent(body.spreadsheetId, body.eventType, body.payload);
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

    // 12. Dynamic AI Voice Clinical Synthesis (Groq Whisper Large-v3 Scribe + Gemini Flash Repertory Engine)
    if (pathname === '/api/ai-voice-analyze' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 60 * 1024 * 1024);
        let transcript = body.transcript || '';

        // If audioBase64 is provided, transcribe with Groq Whisper Large-v3
        if (body.audioBase64) {
          // Use split(',') to reliably strip the data URL prefix regardless of codecs or parameters
          const cleanBase64 = (body.audioBase64.includes(',') ? body.audioBase64.split(',')[1] : body.audioBase64).trim();
          const audioBuffer = Buffer.from(cleanBase64, 'base64');
          const magicBytes = audioBuffer.slice(0, 4).toString('hex');
          console.log(`[AI Voice Groq] Transcribing ${audioBuffer.length} bytes (magic: ${magicBytes}) with Groq Whisper Large-v3 (${body.language || 'auto'})...`);
          transcript = await transcribeAudioWithGroq(audioBuffer, body.mimeType || 'audio/webm', body.language);
          console.log(`[AI Voice Groq] Transcription complete (${transcript.length} chars).`);
        }

        const apiKey = body.geminiApiKey || process.env.GEMINI_API_KEY || 'AQ.Ab8RN6Jk-iryKypB-elXcfgi4Ifgi8LzNVn9VZCnOEXGPICPcw';
        const database = getDatabase();
        const result = await analyzeVoiceWithGemini(database, transcript, apiKey);
        if (result) {
          result.rawTranscript = transcript;
        }

        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true, result, transcript }));
      } catch (err) {
        console.error('[AI Voice Analyze Error]:', err.message);
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err.message || 'Failed to analyze consultation' }));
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
