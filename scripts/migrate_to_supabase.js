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
  console.log('📡 Connected to Supabase instance:', process.env.SUPABASE_URL);

  // 1. Migrate Clinic Data (Patients & Visits)
  if (fs.existsSync(CLINIC_FILE)) {
    try {
      const raw = fs.readFileSync(CLINIC_FILE, 'utf8');
      const clinicData = JSON.parse(raw);
      const patients = clinicData.patients || [];
      const visits = clinicData.visits || [];

      console.log(`📦 Found ${patients.length} patients and ${visits.length} consultations in local JSON.`);
      console.log('⏳ Uploading and upserting into Supabase tables `patients` and `visits`...');

      const result = await saveClinicDataToSupabase(clinicData);
      if (result.success) {
        console.log(`✅ Successfully migrated ${patients.length} patients and ${visits.length} consultations!`);
      } else {
        console.error(`❌ Migration failed:`, result.error);
      }
    } catch (err) {
      console.error('❌ Error processing clinic data:', err.message);
    }
  } else {
    console.warn(`⚠️ No ${CLINIC_FILE} found. Skipping patient data migration.`);
  }

  // 2. Migrate Audit Logs
  if (fs.existsSync(AUDIT_FILE)) {
    try {
      const raw = fs.readFileSync(AUDIT_FILE, 'utf8');
      const auditLogs = JSON.parse(raw);
      console.log(`📜 Found ${auditLogs.length} audit logs. Uploading to Supabase table \`audit_logs\`...`);

      let logCount = 0;
      for (const log of auditLogs) {
        await saveAuditLogToSupabase(log);
        logCount++;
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
