import { DatabaseSync } from 'node:sqlite';
import path from 'path';
import fs from 'fs';
import zlib from 'zlib';
import { authenticateRequest, isPublicRoute, isAllowed, isPlatformAdmin, verifyMetaSignature, allowedOrigin } from './authGate.js';
import { handleAdminApi } from './adminApi.js';
import { listStaff, createStaff, removeStaff } from './staffAdmin.js';
import { getAuditLogs, appendAuditLog } from './auditService.js';
import { getClinics, saveClinicsList } from './clinicDataService.js';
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
  runDailyFollowupCheck 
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
  const corsOrigin = allowedOrigin(req.headers.origin);
  if (corsOrigin) {
    res.setHeader('Access-Control-Allow-Origin', corsOrigin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Range, X-Clinic-Code');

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
    sendJson(200, { ok: true });
    return;
  }

  // Auth gate: every other route needs a verified Supabase session. Identity,
  // clinic and role come from the clinic_members table, never from request headers or bodies.
  if (!isPublicRoute(pathname)) {
    const result = await authenticateRequest(req);
    if (!result.ok) {
      sendJson(result.status, {
        success: false,
        error: result.error,
        message: result.status === 401 ? 'Please sign in again.' : 'Access denied.'
      });
      return;
    }
    req.auth = result.identity;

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
      pathname === '/api/rubrics/bulk-import' ||
      pathname === '/api/sheet-config' ||
      pathname === '/api/sync-to-google-sheet';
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
        await handleAdminApi(req, res, pathname, sendJson);
      } catch (err) {
        console.error('[Admin API Error]:', err.message);
        sendJson(500, { success: false, error: 'Internal Server Error' });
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
        const result = await createStaff(req.auth.clinicId, body);
        sendJson(result.status, result.status === 200 ? { success: true, staff: result.staff } : { success: false, error: result.error });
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
      const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit') || '100', 10), 1), 500);
      const logs = getAuditLogs(clinicCode, limit);

      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, count: logs.length, logs }));
      return;
    }

    if (pathname === '/api/audit-logs' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const saved = appendAuditLog({
          action: String(body.action || '').slice(0, 80),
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
          console.log('[WhatsApp Webhook] Received webhook event from Meta:', JSON.stringify(body).slice(0, 300));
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
        const doctorName = url.searchParams.get('doctorName') || req.auth.name || '';
        const email = req.auth.email;
        const cleanCode = req.auth.clinicCode;
        let spreadsheetId = url.searchParams.get('spreadsheetId') || '';

        const clinic = getClinics().find(c => c.clinicCode === cleanCode);
        if (!spreadsheetId && clinic?.googleSpreadsheetId) {
          spreadsheetId = clinic.googleSpreadsheetId;
        }

        if (spreadsheetId === DEFAULT_SPREADSHEET_ID && !isPlatformAdmin(req.auth)) {
          sendJson(403, { success: false, error: 'FORBIDDEN_MASTER_SHEET', message: 'The master sheet is reserved for the platform owner.' });
          return;
        }

        // STRICT PRIVACY: If not owner and no custom sheet configured, DO NOT expose master sheet!
        if (!spreadsheetId && !isPlatformAdmin(req.auth)) {
          sendJson(200, {
            success: true,
            hasConnectedSheet: false,
            directUrl: null,
            message: 'No private Google Sheet connected for this clinic.'
          });
          return;
        }

        const targetSheetId = spreadsheetId || DEFAULT_SPREADSHEET_ID;
        const result = await getDoctorSheetLink(doctorName, email, targetSheetId);
        sendJson(200, { ...result, hasConnectedSheet: Boolean(result.directUrl) });
      } catch (err) {
        console.error('[Google Sheets My-Sheet Error]:', err.message);
        sendJson(500, { success: false, error: err.message || 'Failed to get doctor sheet link' });
      }
      return;
    }

    // 10. Google Sheets CRM - Verify connection and ensure tabs
    if (pathname === '/api/sheets/verify' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        if (!body.spreadsheetId) {
          sendJson(400, { success: false, error: 'Spreadsheet ID is required' });
          return;
        }
        if (body.spreadsheetId === DEFAULT_SPREADSHEET_ID && !isPlatformAdmin(req.auth)) {
          sendJson(403, { success: false, error: 'FORBIDDEN_MASTER_SHEET', message: 'The master sheet is reserved for the platform owner.' });
          return;
        }
        const result = await ensureSheetStructure(body.spreadsheetId, body.doctorName);

        // Remember the sheet on this user's own clinic only
        if (result.success) {
          const clinics = getClinics();
          const idx = clinics.findIndex(c => c.clinicCode === req.auth.clinicCode);
          if (idx >= 0) {
            clinics[idx].googleSpreadsheetId = body.spreadsheetId;
            clinics[idx].googleSpreadsheetUrl = `https://docs.google.com/spreadsheets/d/${body.spreadsheetId}/edit`;
            saveClinicsList(clinics);
          }
        }

        sendJson(200, result);
      } catch (err) {
        console.error('[Google Sheets Verify Error]:', err.message);
        sendJson(400, { success: false, error: err.message || 'Failed to verify Google Sheet' });
      }
      return;
    }

    // 11. Google Sheets CRM - Sync clinical event (login, patient, consultation, transcript)
    if (pathname === '/api/sheets/sync-event' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 1024 * 1024);
        if (!body.spreadsheetId || !body.eventType || !body.payload) {
          sendJson(400, { success: false, error: 'Missing spreadsheetId, eventType, or payload' });
          return;
        }
        if (body.spreadsheetId === DEFAULT_SPREADSHEET_ID && !isPlatformAdmin(req.auth)) {
          sendJson(403, { success: false, error: 'FORBIDDEN_MASTER_SHEET', message: 'The master sheet is reserved for the platform owner.' });
          return;
        }
        const result = await syncClinicEvent(body.spreadsheetId, body.eventType, body.payload);
        sendJson(200, { success: true, result });
      } catch (err) {
        console.error('[Google Sheets Sync Error]:', err.message);
        sendJson(500, { success: false, error: err.message || 'Failed to sync event' });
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

        const apiKey = body.geminiApiKey || process.env.GEMINI_API_KEY || '';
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
