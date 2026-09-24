import fs from 'fs';
import path from 'path';
import { isSupabaseConfigured, saveAuditLogToSupabase } from './supabaseClient.js';

const AUDIT_FILE = path.resolve(process.cwd(), 'data/audit_logs.json');

// Default initial audit entries
const INITIAL_LOGS = [
  {
    id: 'log-init-001',
    timestamp: '2026-09-10T14:25:00.000Z',
    timeFormatted: '07:55 PM',
    dateFormatted: '10-09-2026',
    actorName: 'Pooja (Front Desk)',
    role: 'receptionist',
    clinicCode: 'PEACE',
    action: 'PATIENT_REGISTERED',
    details: 'New patient intake registered with Form22. Assigned PRN PEACE2609/00019 (Rajesh Sharma).',
    prn: 'PEACE2609/00019',
    patientName: 'Rajesh Sharma',
    severity: 'info',
  },
  {
    id: 'log-init-002',
    timestamp: '2026-09-10T14:28:10.000Z',
    timeFormatted: '07:58 PM',
    dateFormatted: '10-09-2026',
    actorName: 'Pooja (Front Desk)',
    role: 'receptionist',
    clinicCode: 'PEACE',
    action: 'VITALS_RECORDED',
    details: 'Recorded initial vitals: BP 120/80 mmHg, Pulse 72 bpm, SpO2 99%, Weight 68 kg.',
    prn: 'PEACE2609/00019',
    patientName: 'Rajesh Sharma',
    severity: 'info',
  },
  {
    id: 'log-init-003',
    timestamp: '2026-09-10T14:35:00.000Z',
    timeFormatted: '08:05 PM',
    dateFormatted: '10-09-2026',
    actorName: 'Dr. Ekram Qureshi',
    role: 'doctor',
    clinicCode: 'PEACE',
    action: 'CASE_PAPER_ACCESSED',
    details: 'Opened consultation case paper, mind language analysis, and audio case recording.',
    prn: 'PEACE2609/00019',
    patientName: 'Rajesh Sharma',
    severity: 'info',
  },
  {
    id: 'log-init-004',
    timestamp: '2026-09-10T14:48:30.000Z',
    timeFormatted: '08:18 PM',
    dateFormatted: '10-09-2026',
    actorName: 'Dr. Ekram Qureshi',
    role: 'doctor',
    clinicCode: 'PEACE',
    action: 'PRESCRIPTION_MODIFIED',
    details: 'Prescribed Lycopodium Clavatum 200C (4 pills bd x 15 days) and Syzygium Jambolanum Q.',
    prn: 'PEACE2609/00019',
    patientName: 'Rajesh Sharma',
    severity: 'info',
  },
  {
    id: 'log-init-005',
    timestamp: '2026-09-23T06:10:00.000Z',
    timeFormatted: '11:40 AM',
    dateFormatted: '23-09-2026',
    actorName: 'System Security Watchdog',
    role: 'doctor',
    clinicCode: 'PEACE',
    action: 'SECURITY_ENFORCEMENT',
    details: 'HTTP 403 Forbidden applied on /api/rubrics request from unverified receptionist session.',
    severity: 'security',
  }
];

function ensureFile() {
  if (!fs.existsSync(AUDIT_FILE)) {
    const dir = path.dirname(AUDIT_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(AUDIT_FILE, JSON.stringify(INITIAL_LOGS, null, 2), 'utf8');
  }
}

export function getAuditLogs(clinicCode, limit = 100) {
  ensureFile();
  try {
    const raw = fs.readFileSync(AUDIT_FILE, 'utf8');
    const logs = JSON.parse(raw);
    const cleanCode = (clinicCode || '').toUpperCase();
    
    // Multi-tenant isolation: filter logs strictly by clinic
    const filtered = logs.filter(l => !cleanCode || l.clinicCode?.toUpperCase() === cleanCode);
    return filtered.slice(0, limit);
  } catch (err) {
    console.error('Error reading audit logs:', err);
    return INITIAL_LOGS;
  }
}

export function appendAuditLog(entry) {
  ensureFile();
  try {
    const raw = fs.readFileSync(AUDIT_FILE, 'utf8');
    const logs = JSON.parse(raw);

    const now = new Date();
    const newEntry = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: now.toISOString(),
      timeFormatted: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }),
      dateFormatted: `${String(now.getDate()).padStart(2, '0')}-${String(now.getMonth() + 1).padStart(2, '0')}-${now.getFullYear()}`,
      severity: entry.severity || 'info',
      ...entry,
    };

    // Prepend new entry to maintain newest first
    const updated = [newEntry, ...logs].slice(0, 1000); // Keep last 1000 logs
    fs.writeFileSync(AUDIT_FILE, JSON.stringify(updated, null, 2), 'utf8');

    // Async write to Supabase if provisioned
    if (isSupabaseConfigured()) {
      saveAuditLogToSupabase(newEntry).catch(e => console.warn('[Supabase Audit Log Sync Warn]', e.message));
    }

    return newEntry;
  } catch (err) {
    console.error('Error writing audit log:', err);
    return null;
  }
}
