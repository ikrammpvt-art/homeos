import { CLINICAL_DATA_DIR } from './dataPaths.js';
import fs from 'fs';
import path from 'path';
import { isSupabaseConfigured, saveAuditLogToSupabase } from './supabaseClient.js';

const AUDIT_FILE = path.join(CLINICAL_DATA_DIR, 'audit_logs.json');

// Default initial audit entries
const INITIAL_LOGS = [
  {
    id: 'log-init-001',
    timestamp: new Date().toISOString(),
    timeFormatted: '12:00 PM',
    dateFormatted: '01-10-2026',
    actorName: 'System Security Watchdog',
    role: 'doctor',
    clinicCode: 'PEACE',
    action: 'SYSTEM_INITIALIZED',
    details: 'HomeoOS multi-tenant clinical database initialized.',
    severity: 'info',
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
