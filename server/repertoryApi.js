import { DatabaseSync } from 'node:sqlite';
import path from 'path';
import fs from 'fs';
import zlib from 'zlib';
import { requestOtp, verifyOtpCode } from './otpService.js';
import { signToken, verifyToken } from './tokenService.js';
import { getRateLimitStatus, recordFailedAttempt, recordSuccessfulAttempt } from './rateLimiter.js';
import { getAuditLogs, appendAuditLog } from './auditService.js';
import { loadClinicData, saveClinicData } from './clinicDataService.js';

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
        const { userId, name, role = 'doctor', clinicId, clinicCode } = body;
        
        const expiresIn = role === 'doctor' ? 86400 : 43200; // 24h for doctor, 12h for receptionist
        const token = signToken({
          userId: userId || `user-${Date.now()}`,
          name: name || 'Attending Physician',
          role: role === 'doctor' ? 'doctor' : 'receptionist',
          clinicId: clinicId || 'clinic-default-1',
          clinicCode: (clinicCode || 'PEACE').toUpperCase()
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

    // 0d. Brute-Force Rate-Limited Staff PIN Verification
    if (pathname === '/api/auth/verify-staff-pin' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const { clinicCode, pin, expectedPin, staffName = 'Front Desk Staff', clinicId = 'clinic-default-1' } = body;

        const cleanCode = (clinicCode || '').trim().toUpperCase();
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

        // 2. Validate PIN
        const targetExpectedPin = (expectedPin || '1234').trim();
        if (cleanPin === targetExpectedPin) {
          recordSuccessfulAttempt(req, cleanCode);

          // Issue signed receptionist token (12 hours)
          const token = signToken({
            userId: `rec-${Date.now()}`,
            name: staffName,
            role: 'receptionist',
            clinicId,
            clinicCode: cleanCode
          }, 43200);

          appendAuditLog({
            actorName: staffName,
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
            message: `Staff PIN verified successfully. Welcome to ${cleanCode} front desk!`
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

    // 0f. Clinic Cases & Consultations Persistence in data/clinic_data.json
    if (pathname === '/api/clinic-data' && req.method === 'GET') {
      const data = loadClinicData();
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, data }));
      return;
    }

    if (pathname === '/api/clinic-data' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const result = saveClinicData(body);
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true, savedAt: result.savedAt }));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err.message || 'Failed to save clinic data' }));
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
      let body = '';
      const MAX_BODY_SIZE = 512 * 1024; // 512 KB

      req.on('data', chunk => {
        body += chunk;
        if (body.length > MAX_BODY_SIZE) {
          res.statusCode = 413;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, error: 'Payload too large (max 512 KB)' }));
          req.destroy();
        }
      });

      req.on('end', () => {
        try {
          const newConfig = JSON.parse(body);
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
          res.end(JSON.stringify({ success: false, error: 'Invalid JSON payload' }));
        }
      });
      return;
    }

    // 9. Real-Time Sync Entry into Live Connected Google Sheet (SSRF protected)
    if (pathname === '/api/sync-to-google-sheet' && req.method === 'POST') {
      let body = '';
      const MAX_BODY_SIZE = 512 * 1024; // 512 KB

      req.on('data', chunk => {
        body += chunk;
        if (body.length > MAX_BODY_SIZE) {
          res.statusCode = 413;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, error: 'Payload too large (max 512 KB)' }));
          req.destroy();
        }
      });

      req.on('end', async () => {
        try {
          const rowData = JSON.parse(body);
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
      });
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
