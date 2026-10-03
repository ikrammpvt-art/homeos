#!/usr/bin/env node
/**
 * Migration Script: Local JSON Storage -> Supabase Cloud PostgreSQL
 * Usage: node scripts/migrate_to_supabase.js
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

// Load local .env if present
const envPath = path.join(ROOT, '.env');
if (fs.existsSync(envPath)) {
  const envLines = fs.readFileSync(envPath, 'utf8').split('\n');
  for (const line of envLines) {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith('#') && trimmed.includes('=')) {
      const idx = trimmed.indexOf('=');
      const k = trimmed.slice(0, idx).trim();
      const v = trimmed.slice(idx + 1).trim();
      if (!process.env[k]) process.env[k] = v;
    }
  }
}

import { isSupabaseConfigured, getSupabaseClient, saveClinicDataToSupabase, saveAuditLogToSupabase } from '../server/supabaseClient.js';

const TENANTS_DIR = path.join(ROOT, 'data/tenants');
const PEACE_FILE = path.join(TENANTS_DIR, 'peace.json');
const CLINIC_FILE = path.join(ROOT, 'data/clinic_data.json');
const AUDIT_FILE = path.join(ROOT, 'data/audit_logs.json');

async function runMigration() {
  console.log('========================================================');
  console.log('🚀 Sanjeevani HomeoCare: Supabase Migration Utility');
  console.log('========================================================');

  if (!isSupabaseConfigured()) {
    console.error('❌ Supabase is not configured!');
    console.error('Please set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_ANON_KEY)');
    console.error('in your .env file or Railway environment variables.');
    process.exit(1);
  }

  const client = getSupabaseClient();
  console.log('📡 Connected to Supabase instance:', process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL);

  // 1. Migrate PEACE Master Clinic Data
  let peaceData = null;
  if (fs.existsSync(PEACE_FILE)) {
    try {
      const raw = fs.readFileSync(PEACE_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.patients) && parsed.patients.length > 0) {
        peaceData = parsed;
        console.log(`📦 Loaded ${peaceData.patients.length} patients and ${peaceData.visits?.length || 0} consultations from data/tenants/peace.json`);
      }
    } catch (e) {
      console.warn('⚠️ Error reading peace.json:', e.message);
    }
  }

  if (!peaceData && fs.existsSync(CLINIC_FILE)) {
    try {
      const raw = fs.readFileSync(CLINIC_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.patients) && parsed.patients.length > 0) {
        peaceData = {
          clinicCode: 'PEACE',
          patients: (parsed.patients || []).filter(p => !p.clinicCode || p.clinicCode === 'PEACE'),
          visits: parsed.visits || [],
          certificates: parsed.certificates || [],
          lastSavedAt: parsed.lastSavedAt || new Date().toISOString(),
          version: '1.0'
        };
        console.log(`📦 Loaded ${peaceData.patients.length} patients and ${peaceData.visits?.length || 0} consultations from legacy data/clinic_data.json`);
      }
    } catch (e) {
      console.warn('⚠️ Error reading clinic_data.json:', e.message);
    }
  }

  if (peaceData && peaceData.patients && peaceData.patients.length > 0) {
    console.log(`⏳ Uploading ${peaceData.patients.length} PEACE patients and ${peaceData.visits?.length || 0} visits into Supabase...`);
    const result = await saveClinicDataToSupabase(peaceData, 'PEACE', 15000);
    if (result.success) {
      console.log(`✅ Successfully migrated ${peaceData.patients.length} PEACE patients and ${peaceData.visits?.length || 0} consultations to Supabase!`);
    } else {
      console.error(`❌ PEACE Migration failed:`, result.error);
    }
  } else {
    console.warn(`⚠️ No PEACE patient data found in peace.json or clinic_data.json`);
  }

  // 2. Migrate Other Tenant Files (e.g. Sanjeevani)
  if (fs.existsSync(TENANTS_DIR)) {
    const tenantFiles = fs.readdirSync(TENANTS_DIR).filter(f => f.endsWith('.json') && f !== 'peace.json' && f !== 'media.json');
    for (const tFile of tenantFiles) {
      try {
        const tPath = path.join(TENANTS_DIR, tFile);
        const tRaw = fs.readFileSync(tPath, 'utf8');
        const tData = JSON.parse(tRaw);
        const tCode = (tData.clinicCode || path.basename(tFile, '.json')).toUpperCase();
        if (Array.isArray(tData.patients) && tData.patients.length > 0) {
          console.log(`⏳ Uploading ${tData.patients.length} patients for tenant [${tCode}]...`);
          const tRes = await saveClinicDataToSupabase(tData, tCode, 15000);
          if (tRes.success) {
            console.log(`✅ Successfully migrated tenant [${tCode}] data!`);
          } else {
            console.warn(`⚠️ Failed to migrate tenant [${tCode}]:`, tRes.error);
          }
        }
      } catch (err) {
        console.warn(`⚠️ Error processing tenant ${tFile}:`, err.message);
      }
    }
  }

  // 3. Migrate Audit Logs
  if (fs.existsSync(AUDIT_FILE)) {
    try {
      const raw = fs.readFileSync(AUDIT_FILE, 'utf8');
      const auditLogs = JSON.parse(raw);
      console.log(`📜 Found ${auditLogs.length} audit logs. Uploading to Supabase table \`audit_logs\`...`);

      let logCount = 0;
      for (const log of auditLogs) {
        const res = await saveAuditLogToSupabase(log);
        if (res?.success) logCount++;
      }
      console.log(`✅ Successfully synced ${logCount} audit logs to Supabase!`);
    } catch (err) {
      console.error('❌ Error processing audit logs:', err.message);
    }
  } else {
    console.warn(`⚠️ No ${AUDIT_FILE} found. Skipping audit logs.`);
  }

  console.log('========================================================');
  console.log('🎉 Supabase Cloud Migration Completed!');
  console.log('========================================================');
}

runMigration().catch(err => {
  console.error('Fatal Migration Error:', err);
  process.exit(1);
});
