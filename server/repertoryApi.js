import { DatabaseSync } from 'node:sqlite';
import path from 'path';
import crypto from 'node:crypto';
import fs from 'fs';
import zlib from 'zlib';
import { authenticateRequest, isPublicRoute, isAllowed, isPlatformAdmin, verifyMetaSignature, allowedOrigin, rateLimit, limitFor, clientIp, forgetUser } from './authGate.js';
import { activateWithPin } from './accessPins.js';
import { handleAdminApi } from './adminApi.js';
import { listStaff, createStaff, removeStaff, resetStaffPin } from './staffAdmin.js';
import { getAuditLogs, appendAuditLog } from './auditService.js';
import { handleSheetsApi, handleGoogleCallback } from './sheetsApi.js';
import { runSheetsSyncOnce } from './sheetsWorker.js';
import { analyzeVoiceConsultationDynamically, analyzeVoiceWithGemini } from './aiVoiceSynthesizer.js';
import { transcribeWithLemonfox, translateAudioToEnglish, speechServicesSet } from './lemonfoxSpeech.js';
import { transcribeToEnglish } from './geminiAudioTranscribe.js';
import { correctTranscript, MAX_TRANSCRIPT_CHARS } from './voiceCorrection.js';
import { transcribeChunk, MAX_CHUNK_BODY_BYTES } from './voiceChunkApi.js';
import { buildTranscript, isMeaningfulTranscript, voiceLabelMode, voiceTranscriber } from './voiceTranscript.js';
import { checkGeminiKey, geminiApiKey } from './geminiModels.js';
import { MAX_VOICE_DRAFT_CHARS, refineVoiceDraft } from './voiceDraftRefiner.js';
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
  runDailyFollowupCheck 
} from './whatsappCloudService.js';

let db = null;
// Owner decision, Step 197: voice is transcription and doctor review only. Re-enable only in a future,
// explicitly approved Gemini feature chunk; this is intentionally not controlled by an environment value.
const GEMINI_VOICE_WORK_ENABLED = false;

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
function readRawBody(req, maxSize = 128 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > maxSize) {
        req.destroy();
        reject(new Error('Payload too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', err => reject(err));
  });
}

function readJsonBody(req, maxSize = 128 * 1024) {
  return new Promise((resolve, reject) => {
    let body = '';
    let tooLarge = false;
    req.setEncoding('utf8');
    req.on('data', chunk => {
      if (tooLarge) return; // keep draining, but stop growing memory
      body += chunk;
      if (body.length > maxSize) {
        tooLarge = true;
        body = '';
        req.resume();
      }
    });
    req.on('end', () => {
      if (tooLarge) {
        const err = new Error('Payload too large');
        err.code = 'PAYLOAD_TOO_LARGE';
        err.status = 413;
        reject(err);
        return;
      }
      let parsed;
      try {
        parsed = body ? JSON.parse(body) : {};
      } catch {
        const err = new Error('Invalid JSON payload');
        err.code = 'BAD_BODY';
        err.status = 400;
        reject(err);
        return;
      }
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        const err = new Error('A JSON object is required');
        err.code = 'BAD_BODY';
        err.status = 400;
        reject(err);
        return;
      }
      resolve(parsed);
    });
    req.on('error', reject);
  });
}

/** A query-string number that is always usable: bad or missing values fall back to the default. */
function intParam(value, fallback, min, max) {
  const n = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(n, min), max);
}

/** Status for our own body-reading errors. Provider errors (Google, speech) must stay 500. */
function bodyErrorStatus(err) {
  if (err?.code === 'PAYLOAD_TOO_LARGE') return 413;
  if (err?.code === 'BAD_BODY') return 400;
  return 0;
}

export async function handleRepertoryApi(req, res, next) {
  try {
    return await handleRequest(req, res, next);
  } catch (err) {
    // Last line of defence: one bad request must never stop the whole server.
    console.error('[API] request failed:', err?.code || err?.name || 'error');
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ success: false, error: 'SERVER_ERROR' }));
    } else if (!res.writableEnded) {
      res.end();
    }
  }
}

async function handleRequest(req, res, next) {
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch {
    // For example a request for "//": not a valid address, so answer 400 instead of throwing.
    res.writeHead(400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ success: false, error: 'BAD_URL' }));
    return;
  }
  const pathname = url.pathname;

  if (!pathname.startsWith('/api/')) {
    return next();
  }

  // Security Headers
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  // Patient data must never be kept by a browser cache or a proxy.
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  const corsOrigin = allowedOrigin(req.headers.origin);
  if (corsOrigin) {
    res.setHeader('Access-Control-Allow-Origin', corsOrigin);
    res.setHeader('Vary', 'Origin');
    // Only an allowed site hears which methods and headers the API accepts.
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Range, X-Clinic-Code');
  }

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  const sendJson = (status, payload) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(payload));
  };

  if (pathname === '/api/health') {
    // The Cloud Run revision name (set by Google, e.g. homeos-api-00007-abc) shows from outside which
    // deploy is live. It names no secret and no data.
    sendJson(200, { ok: true, revision: process.env.K_REVISION || 'local' });
    return;
  }

  // Google sends the clinic owner back here after "Create my sheet" (no login header; see sheetsApi.js).
  if (pathname === '/api/sheets/google/callback') {
    if (req.method !== 'GET') { sendJson(405, { success: false, error: 'METHOD_NOT_ALLOWED' }); return; }
    const used = rateLimit(`google-callback:${clientIp(req)}`, 20);
    if (!used.ok) {
      res.setHeader('Retry-After', String(used.retryAfter));
      sendJson(429, { success: false, error: 'RATE_LIMITED', message: 'Too many attempts. Wait a moment.' });
      return;
    }
    try {
      await handleGoogleCallback(req, res, url.searchParams);
    } catch (err) {
      console.error('[Sheets Google callback]:', err.message);
      if (!res.headersSent) sendJson(500, { success: false, error: 'Internal Server Error' });
    }
    return;
  }

  // Called by our scheduler (Cloud Scheduler or GitHub Actions) every minute. No user is signed in,
  // so it proves itself with a shared secret. Without CRON_SECRET set, it refuses everyone.
  if (pathname === '/api/cron/sheets-sync') {
    const secret = process.env.CRON_SECRET || '';
    const given = String(req.headers['x-cron-secret'] || '');
    const a = Buffer.from(secret);
    const b = Buffer.from(given);
    const ok = secret.length >= 16 && a.length === b.length && crypto.timingSafeEqual(a, b);
    if (req.method !== 'POST' || !ok) {
      sendJson(401, { success: false, error: 'AUTH_REQUIRED' });
      return;
    }
    try {
      sendJson(200, { success: true, ...(await runSheetsSyncOnce()) });
    } catch (err) {
      console.error('[Sheets cron]:', err.message);
      sendJson(500, { success: false, error: 'SYNC_FAILED' });
    }
    return;
  }

  // Auth gate: every other route needs a verified Supabase session. Identity,
  // clinic and role come from the clinic_members table, never from request headers or bodies.
  if (!isPublicRoute(pathname)) {
    const result = await authenticateRequest(req, { allowUnactivated: pathname === '/api/access/activate', fresh: pathname.startsWith('/api/admin') || pathname.startsWith('/api/staff') });
    if (!result.ok) {
      // Many failed sign-ins from one address: slow them down (each one costs a Supabase call).
      const bad = result.status === 401 ? rateLimit(`bad-auth:${clientIp(req)}`, 30) : { ok: true };
      if (!bad.ok) {
        res.setHeader('Retry-After', String(bad.retryAfter));
        sendJson(429, { success: false, error: 'RATE_LIMITED', message: 'Too many attempts. Wait a moment.' });
        return;
      }
      sendJson(result.status, {
        success: false,
        error: result.error,
        message: result.status === 401 ? 'Please sign in again.' : 'Access denied.'
      });
      return;
    }
    req.auth = result.identity;

    const rl = limitFor(pathname, req.method);
    const used = rateLimit(`${rl.name}:${req.auth.userId}`, rl.limit);
    if (!used.ok) {
      res.setHeader('Retry-After', String(used.retryAfter));
      sendJson(429, { success: false, error: 'RATE_LIMITED', message: 'Too many requests. Wait a moment and try again.' });
      return;
    }

    // Activation PIN: the one route a signed-in person who is not let in yet may call.
    if (pathname === '/api/access/activate') {
      if (req.method !== 'POST') { sendJson(405, { success: false, error: 'METHOD_NOT_ALLOWED' }); return; }
      const ipUsed = rateLimit(`activate-ip:${clientIp(req)}`, 10);
      if (!ipUsed.ok) {
        res.setHeader('Retry-After', String(ipUsed.retryAfter));
        sendJson(429, { success: false, error: 'RATE_LIMITED', message: 'Too many attempts. Wait a moment.' });
        return;
      }
      try {
        const body = await readJsonBody(req, 4 * 1024);
        const out = await activateWithPin({
          userId: req.auth.userId,
          email: req.auth.email,
          pin: body?.pin,
          isPlatformAdmin: req.auth.isPlatformAdmin,
        });
        if (out.status === 200) forgetUser(req.auth.userId);
        sendJson(out.status, out.body);
      } catch {
        sendJson(400, { success: false, error: 'BAD_REQUEST' });
      }
      return;
    }

    if (!isAllowed(req.auth, pathname)) {
      sendJson(403, {
        success: false,
        error: 'FORBIDDEN_ROLE',
        message: 'Your role does not have access to this feature.'
      });
      return;
    }

    // Only platform admins may touch the master repertory and the master sheet.
    const platformOnly =
      pathname === '/api/rubrics/add' ||
      pathname === '/api/rubrics/bulk-import';
    if (platformOnly && !isPlatformAdmin(req.auth)) {
      sendJson(403, {
        success: false,
        error: 'FORBIDDEN_OWNER_ONLY',
        message: 'Only the platform owner can do this.'
      });
      return;
    }

    // Features that belong to one clinic need a clinic. A platform admin without one cannot use them.
    const needsClinic =
      pathname.startsWith('/api/whatsapp/') ||
      pathname.startsWith('/api/sheets/') ||
      pathname.startsWith('/api/staff') ||
      pathname === '/api/audit-logs';
    if (needsClinic && !req.auth.clinicCode) {
      sendJson(403, { success: false, error: 'NO_CLINIC', message: 'This feature needs a clinic.' });
      return;
    }

    if (pathname === '/api/admin' || pathname.startsWith('/api/admin/')) {
      try {
        await handleAdminApi(req, res, pathname, sendJson, url.searchParams, readJsonBody);
      } catch (err) {
        console.error('[Admin API Error]:', err.message);
        const bodyStatus = bodyErrorStatus(err);
        sendJson(bodyStatus || 500, { success: false, error: bodyStatus ? (err.code || 'BAD_REQUEST') : 'Internal Server Error' });
      }
      return;
    }

    // Staff accounts of the caller's own clinic (owner only; role checked in isAllowed)
    if (pathname === '/api/staff' && req.method === 'GET') {
      try {
        sendJson(200, { success: true, staff: await listStaff(req.auth.clinicId) });
      } catch (err) {
        sendJson(502, { success: false, error: err.message });
      }
      return;
    }
    if (pathname === '/api/staff' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const result = await createStaff(req.auth.clinicId, body, req.auth.userId);
        sendJson(result.status, result.status === 200 ? { success: true, staff: result.staff, pin: result.pin } : { success: false, error: result.error });
        if (result.status === 200) {
          appendAuditLog({
            action: 'STAFF_ADDED',
            details: `Added ${result.staff.role} account.`,
            severity: 'info',
            clinicCode: req.auth.clinicCode,
            actorName: req.auth.name || req.auth.email || 'Owner',
            role: req.auth.role
          });
        }
      } catch (err) {
        sendJson(400, { success: false, error: err.message || 'Invalid request' });
      }
      return;
    }
    // New PIN for a staff member of the owner's own clinic (also unlocks a locked one).
    if (pathname === '/api/staff/pin' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 4 * 1024);
        const result = await resetStaffPin(req.auth.clinicId, body?.userId, body?.pin, req.auth.userId);
        sendJson(result.status, result.status === 200 ? { success: true, pin: result.pin } : { success: false, error: result.error });
      } catch (err) {
        sendJson(400, { success: false, error: err.message || 'Invalid request' });
      }
      return;
    }
    if (pathname === '/api/staff/remove' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const result = await removeStaff(req.auth.clinicId, body.userId);
        sendJson(result.status, result.status === 200 ? { success: true } : { success: false, error: result.error });
      } catch (err) {
        sendJson(400, { success: false, error: err.message || 'Invalid request' });
      }
      return;
    }
  }

  try {
    // 0e. Medical Audit Trail Endpoints
    if (pathname === '/api/audit-logs' && req.method === 'GET') {
      const clinicCode = req.auth.clinicCode;
      const limit = intParam(url.searchParams.get('limit'), 100, 1, 500);
      const logs = getAuditLogs(clinicCode, limit);

      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, count: logs.length, logs }));
      return;
    }

    if (pathname === '/api/audit-logs' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        // The admin viewer expects a short machine action, not arbitrary text from a client.
        const action = String(body.action || '').trim().toUpperCase();
        if (!/^[A-Z][A-Z0-9_]{2,60}$/.test(action)) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, error: 'BAD_ACTION' }));
          return;
        }
        const saved = appendAuditLog({
          action,
          details: String(body.details || '').slice(0, 1000),
          severity: ['info', 'warning', 'security'].includes(body.severity) ? body.severity : 'info',
          clinicCode: req.auth.clinicCode,
          actorName: req.auth.name || req.auth.email || 'User',
          role: req.auth.role
        });
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true, log: saved }));
      } catch (err) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err.message || 'Failed to append audit log' }));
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

        if (VERIFY_TOKEN && mode === 'subscribe' && token === VERIFY_TOKEN) {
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

      // Meta Incoming Message Ingestion (POST)
      if (req.method === 'POST') {
        try {
          const rawBody = await readRawBody(req, 5 * 1024 * 1024);
          if (!verifyMetaSignature(rawBody, req.headers['x-hub-signature-256'])) {
            console.warn('[WhatsApp Webhook] Rejected: missing or invalid signature.');
            res.statusCode = 403;
            res.end('Forbidden');
            return;
          }
          const body = rawBody.length ? JSON.parse(rawBody.toString('utf8')) : {};
          // Do not log the body: it holds patients' phone numbers and message text.
          console.log('[WhatsApp Webhook] Received a signed event from Meta.');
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
        verifyToken: config.verifyToken ? 'set' : ""
      }));
      return;
    }

    // 0w-2. WhatsApp Messages List for Clinic Desk
    if (pathname === '/api/whatsapp/messages' && req.method === 'GET') {
      const clinicCode = req.auth.clinicCode;
      const prn = url.searchParams.get('prn');
      const phone = url.searchParams.get('phone');
      const messages = getClinicWhatsAppMessages(clinicCode, { patientPrn: prn, phone });

      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, clinicCode, messages }));
      return;
    }

    // 0w-3. WhatsApp Conversation Threads for Clinic Desk
    if (pathname === '/api/whatsapp/threads' && req.method === 'GET') {
      const clinicCode = req.auth.clinicCode;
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
        const clinicCode = req.auth.clinicCode;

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
        const clinicCode = req.auth.clinicCode;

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
        const clinicCode = req.auth.clinicCode;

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
    if (pathname === '/api/whatsapp/run-followups' && req.method === 'POST') {
      try {
        const report = await runDailyFollowupCheck({ clinicCode: req.auth.clinicCode });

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
      const limit = intParam(url.searchParams.get('limit'), 60, 1, 200);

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
      const limit = intParam(url.searchParams.get('limit'), 100, 1, 300);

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
      const limit = intParam(url.searchParams.get('limit'), 50, 1, 200);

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

    // 8. Google Sheets mirror: which sheet this clinic uses, status, resync (see server/sheetsApi.js)
    if (pathname.startsWith('/api/sheets/')) {
      try {
        const handled = await handleSheetsApi(req, res, pathname, sendJson, readJsonBody);
        if (handled) return;
      } catch (err) {
        console.error('[Sheets API Error]:', err.message);
        const bodyStatus = bodyErrorStatus(err);
        sendJson(bodyStatus || 500, { success: false, error: bodyStatus ? (err.code || 'BAD_REQUEST') : 'Internal Server Error' });
        return;
      }
    }

    // 11b. Which parts of the voice chain are switched on (yes/no only, never a key). Same role rule as the voice route.
    if (pathname === '/api/ai-voice/status' && req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json');
      const gemini = geminiApiKey();
      // ?check=1 asks Google once whether it accepts the key (status code and Google's short reason only).
      const geminiCheck = url.searchParams.get('check') === '1' ? await checkGeminiKey({ apiKey: gemini }) : undefined;
      res.end(JSON.stringify({
        success: true,
        lemonfoxKeySet: speechServicesSet().lemonfox,
        geminiKeySet: !!gemini && gemini !== 'OFFLINE',
        labelMode: voiceLabelMode(),
        transcriber: voiceTranscriber(),
        ...(geminiCheck ? { geminiCheck } : {}),
      }));
      return;
    }

    // 11c. One piece of a consultation, written out while recording continues (see voiceChunkApi.js).
    if (pathname === '/api/ai-voice/chunk' && req.method === 'POST') {
      res.setHeader('Content-Type', 'application/json');
      let body;
      try {
        body = await readJsonBody(req, MAX_CHUNK_BODY_BYTES);
      } catch (err) {
        res.statusCode = /too large/i.test(err.message) ? 413 : 400;
        res.end(JSON.stringify({ success: false, tooLarge: res.statusCode === 413, error: 'The audio piece could not be read.' }));
        return;
      }
      const { status, payload } = await transcribeChunk(body, { database: getDatabase() });
      res.statusCode = status;
      if (payload.retryAfter) res.setHeader('Retry-After', String(payload.retryAfter));
      res.end(JSON.stringify(payload));
      return;
    }

    // AI correction is intentionally disabled. The voice window keeps the raw transcript editable and
    // saves it directly; this guard also protects users running an older browser bundle.
    if (!GEMINI_VOICE_WORK_ENABLED && pathname === '/api/ai-voice/correct' && req.method === 'POST') {
      res.setHeader('Content-Type', 'application/json');
      res.statusCode = 410;
      res.end(JSON.stringify({ success: false, disabled: true, error: 'AI correction is disabled. Review and save the transcript directly.' }));
      return;
    }

    // A deliberate, doctor-triggered second stage. It receives text only (never the recording), has no
    // repertory/diagnostic behaviour, and does not store patient text as cross-visit "training" data.
    if (pathname === '/api/ai-voice/refine' && req.method === 'POST') {
      let body;
      try {
        body = await readJsonBody(req, 128 * 1024);
      } catch {
        sendJson(400, { success: false, error: 'BAD_REQUEST' });
        return;
      }
      const raw = typeof body?.transcript === 'string' ? body.transcript.trim() : '';
      if (!raw) { sendJson(400, { success: false, error: 'TRANSCRIPT_REQUIRED' }); return; }
      if (raw.length > MAX_VOICE_DRAFT_CHARS) { sendJson(413, { success: false, error: 'TRANSCRIPT_TOO_LONG' }); return; }
      const preferences = typeof body?.preferences === 'string' ? body.preferences.trim().slice(0, 2000) : '';
      const problems = [];
      const refined = await refineVoiceDraft(raw, {
        language: String(body?.language || '').slice(0, 20), preferences, problems,
      });
      if (!refined.ok) {
        const status = refined.reason === 'NO_KEY' ? 503 : 502;
        sendJson(status, { success: false, error: refined.reason, problems: [...new Set(problems)].slice(0, 8) });
        return;
      }
      console.log(`[AI Voice refine] chars=${raw.length} model=${refined.model} problems=${[...new Set(problems)].join(',') || '-'}`);
      sendJson(200, { success: true, draft: refined.text, model: `Google Gemini (${refined.model})` });
      return;
    }

    // Legacy correction implementation, kept dormant until the owner explicitly re-enables Gemini work.
    // 11d. Correction stage: the raw words back with spelling and punctuation fixed, for the doctor's review
    // (see voiceCorrection.js). Nothing is stored on the server.
    if (GEMINI_VOICE_WORK_ENABLED && pathname === '/api/ai-voice/correct' && req.method === 'POST') {
      res.setHeader('Content-Type', 'application/json');
      let body;
      try {
        body = await readJsonBody(req, 2 * 1024 * 1024);
      } catch (err) {
        res.statusCode = /too large/i.test(err.message) ? 413 : 400;
        res.end(JSON.stringify({ success: false, error: 'The transcript could not be read.' }));
        return;
      }
      const transcript = typeof body?.transcript === 'string' ? body.transcript : '';
      if (transcript.length > MAX_TRANSCRIPT_CHARS) {
        res.statusCode = 413;
        res.end(JSON.stringify({ success: false, error: 'The transcript is too long to correct in one go.' }));
        return;
      }
      if (!isMeaningfulTranscript(transcript)) {
        res.statusCode = 400;
        res.end(JSON.stringify({ success: false, error: 'Send the transcript to correct.' }));
        return;
      }
      const started = Date.now();
      const problems = [];
      const corrected = await correctTranscript(transcript, { apiKey: geminiApiKey(), language: String(body.language || '').slice(0, 12), problems });
      console.log(`[AI Voice correct] ${Date.now() - started}ms status=${corrected.aiStatus} problems=${[...new Set(problems)].join(',') || '-'}`);
      res.end(JSON.stringify({
        success: true,
        raw: corrected.raw,
        corrected: corrected.text,
        lines: corrected.lines,
        changedLines: corrected.changedLines,
        unsureLines: corrected.unsureLines,
        aiStatus: corrected.aiStatus,
        aiProblems: [...new Set(problems)].slice(0, 8),
      }));
      return;
    }

    if (pathname === '/api/ai-voice-analyze' && req.method === 'POST') {
      try {
        const timing = { started: Date.now() };
        const body = await readJsonBody(req, 60 * 1024 * 1024);
        timing.upload = Date.now() - timing.started;
        if (!GEMINI_VOICE_WORK_ENABLED && body.transcribeOnly !== true) {
          res.setHeader('Content-Type', 'application/json');
          res.statusCode = 410;
          res.end(JSON.stringify({ success: false, disabled: true, error: 'AI case analysis is disabled. Request transcription only, then save the reviewed transcript directly.' }));
          return;
        }
        let transcript = body.transcript || '';
        let whisperInfo = { detectedLanguage: '-', retriedAsHindi: false };

        // A whole recording from the one-file recorder: write it out first.
        if (body.audioBase64) {
          // Use split(',') to reliably strip the data URL prefix regardless of codecs or parameters
          const cleanBase64 = (body.audioBase64.includes(',') ? body.audioBase64.split(',')[1] : body.audioBase64).trim();
          const audioBuffer = Buffer.from(cleanBase64, 'base64');
          const magicBytes = audioBuffer.slice(0, 4).toString('hex');
          const mimeType = body.mimeType || 'audio/webm';
          const transcriber = voiceTranscriber();
          console.log(`[AI Voice] Writing out ${audioBuffer.length} bytes (magic: ${magicBytes}) with ${transcriber} (${body.language || 'auto'})...`);
          // Gemini way: English with speaker labels, Lemonfox's English translation as backup.
          const english = transcriber === 'gemini'
            ? await transcribeToEnglish(audioBuffer, mimeType, { language: body.language, budgetMs: 120000, timeoutMs: 90000 })
            : null;
          if (english) {
            transcript = english.lines.map(l => l.text).join('\n');
            whisperInfo = { detectedLanguage: 'english (gemini)', retriedAsHindi: false };
          } else if (transcriber !== 'lemonfox') {
            // "english", and the Gemini way's backup: Whisper's English translation, told the spoken language.
            transcript = (await translateAudioToEnglish(audioBuffer, mimeType, { language: body.language })).text;
            whisperInfo = { detectedLanguage: 'english (lemonfox)', retriedAsHindi: false };
          } else {
            // VOICE_TRANSCRIBER=lemonfox: word for word. A whole file over 30 s can lose a few words where
            // Whisper's 30 s windows meet; this one-file way is only used by browsers that cannot record in pieces.
            const heard = await transcribeWithLemonfox(audioBuffer, mimeType, { language: body.language });
            transcript = heard.text;
            whisperInfo = { detectedLanguage: `${heard.language} (lemonfox)`, retriedAsHindi: false };
          }
          console.log(`[AI Voice] Written out (${transcript.length} chars, by ${whisperInfo.detectedLanguage}).`);
        }
        timing.whisper = Date.now() - timing.started - timing.upload;

        // Silence or a stray "." must not be analysed into a made-up case.
        if (!isMeaningfulTranscript(transcript)) {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, noSpeech: true, error: 'No speech was heard in the recording.' }));
          return;
        }
        // The one-file recorder's first step: only the words, for the correction and review stage.
        if (body.transcribeOnly === true) {
          console.log(`[AI Voice] transcribeOnly upload=${timing.upload}ms whisper=${timing.whisper}ms chars=${transcript.length}`);
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: true, transcript, whisperLanguage: whisperInfo.detectedLanguage }));
          return;
        }

        if (!GEMINI_VOICE_WORK_ENABLED) {
          // The active product is transcription only. Do not allow an old browser bundle to trigger Gemini
          // analysis after its transcript was written out.
          res.setHeader('Content-Type', 'application/json');
          res.statusCode = 410;
          res.end(JSON.stringify({ success: false, disabled: true, error: 'AI case analysis is disabled. Save the reviewed transcript directly.' }));
          return;
        }

        // Only the server's own key is used; a key sent by the browser is ignored.
        const apiKey = geminiApiKey();
        const database = getDatabase();
        // Speakers first, then the case analysis on the labelled text, so the analysis can tell
        // the patient's own words from the doctor's questions.
        const mode = voiceLabelMode();
        let mark = Date.now();
        // Cloud Run ends a request at 5 minutes: labels get what is left after Whisper, keeping 90 s for the analysis.
        const labelBudgetMs = Math.max(30000, Math.min(120000, 280000 - (Date.now() - timing.started) - 90000));
        const full = await buildTranscript(transcript, { apiKey, budgetMs: labelBudgetMs });
        timing.labels = Date.now() - mark;
        mark = Date.now();
        // A transcript sent from the pieces skipped Whisper here, so the analysis may use the time that is left
        // (up to 4 minutes; Cloud Run stops the request at 5).
        const analysisBudgetMs = Math.max(90000, Math.min(240000, 285000 - (Date.now() - timing.started)));
        const analysisProblems = [];
        const result = await analyzeVoiceWithGemini(database, full.text || transcript, apiKey, { budgetMs: analysisBudgetMs, problems: analysisProblems });
        timing.analysis = Date.now() - mark;
        // Short reasons only (for example "http-429", "timeout"); never patient text.
        const aiProblems = [...new Set([...(full.problems || []), ...analysisProblems])].slice(0, 8);
        // Why the AI part did or did not help, so the screen can say the real reason instead of guessing.
        const keySet = !!apiKey && apiKey !== 'OFFLINE';
        const aiStatus = !keySet
          ? 'no-key'
          : (/offline/i.test(String(result?.aiModelUsed || '')) || full.speakerLabels === 'none' ? 'failed' : 'ok');
        // Durations and counts only; never patient text.
        console.log(`[AI Voice] mode=${mode} upload=${timing.upload}ms whisper=${timing.whisper}ms labels=${timing.labels}ms analysis=${timing.analysis}ms total=${Date.now() - timing.started}ms aiStatus=${aiStatus} speakers=${full.speakerLabels} unlabelledLines=${full.unlabelledLines ?? '-'} romanised=${full.romanised ?? '-'} aiProblems=${aiProblems.join(',') || '-'}`);
        if (result) {
          result.rawTranscript = full.text;
          result.reconstructedTranscript = full.text;
          result.speakerLabels = full.speakerLabels;
          result.aiStatus = aiStatus;
          result.aiProblems = aiProblems;
          result.whisperLanguage = whisperInfo.detectedLanguage;
          result.hindiSecondPass = whisperInfo.retriedAsHindi;
        }

        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true, result, transcript: full.text, aiStatus }));
      } catch (err) {
        console.error('[AI Voice Analyze Error]:', err.message);
        const tooLarge = err.code === 'AUDIO_TOO_LARGE' || err.code === 'PAYLOAD_TOO_LARGE';
        res.statusCode = tooLarge ? 413 : (bodyErrorStatus(err) || 500);
        res.setHeader('Content-Type', 'application/json');
        // Plain messages only: provider error bodies are logged above, not sent to the browser.
        res.end(JSON.stringify({
          success: false,
          tooLarge,
          error: tooLarge ? err.message : (err.code === 'BAD_BODY' ? 'Send a JSON object.' : 'The speech service or the AI could not process this recording.'),
        }));
      }
      return;
    }

    next();
  } catch (err) {
    console.error('[API Internal Error]:', err);
    const bodyStatus = bodyErrorStatus(err);
    res.statusCode = bodyStatus || 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ success: false, error: bodyStatus ? (err.code || 'BAD_REQUEST') : 'Internal Server Error' }));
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
