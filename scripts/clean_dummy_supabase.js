#!/usr/bin/env node
/**
 * Permanently deletes dummy patients (Rajesh Sharma, Pooja Patil, Aarav Kulkarni)
 * from Supabase PostgreSQL cloud database.
 * 
 * Usage: node scripts/clean_dummy_supabase.js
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

import { isSupabaseConfigured, getSupabaseClient, purgeDummyPatientsFromSupabase } from '../server/supabaseClient.js';

async function run() {
  console.log('========================================================');
  console.log('🧹 Purging Dummy Patients from Supabase PostgreSQL...');
  console.log('========================================================');

  if (!isSupabaseConfigured()) {
    console.warn('⚠️ Supabase is not configured in this local environment.');
    process.exit(0);
  }

  const client = getSupabaseClient();
  if (!client) {
    console.error('❌ Failed to initialize Supabase client.');
    process.exit(1);
  }

  const result = await purgeDummyPatientsFromSupabase();
  if (result.success) {
    console.log('✅ Successfully purged all dummy records from Supabase.');
  } else {
    console.error('❌ Failed to purge records:', result.error);
  }
}

run();
