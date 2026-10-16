// Imports a clinic's old data (the JSON export from the live app) into Supabase.
//
//   set -a; . ./.env; set +a
//   npx -p node@22 node --experimental-strip-types scripts/import-legacy.mjs <file.json> --clinic PEACE --dry-run
//   npx -p node@22 node --experimental-strip-types scripts/import-legacy.mjs <file.json> --clinic PEACE
//
// The file looks like data/clinic_data.json: { "patients": [...], "visits": [...], "certificates": [...] }.
// The clinic must already exist (its owner signs up and creates it first).
//
// Safe to run twice: every old record gets a fixed new id (a "v5 UUID" made from the clinic and
// the old id), and records that are already in the database are skipped, never overwritten, so
// edits made after the first import are never lost. Patient details are never printed.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { patientToRow, visitToRow, certToRow } from '../src/services/clinicMapping.ts';

const args = process.argv.slice(2);
const file = args.find(a => !a.startsWith('--'));
const clinicCode = (args[args.indexOf('--clinic') + 1] || '').toUpperCase();
const dryRun = args.includes('--dry-run');

const { SUPABASE_A_URL: URL_, SUPABASE_A_SECRET_KEY: SECRET } = process.env;
if (!file || !clinicCode || clinicCode.startsWith('--') || !URL_ || !SECRET) {
  console.error('Usage: import-legacy.mjs <file.json> --clinic CODE [--dry-run]   (needs SUPABASE_A_URL and SUPABASE_A_SECRET_KEY in the environment)');
  process.exit(1);
}

const db = createClient(URL_, SECRET, { auth: { persistSession: false, autoRefreshToken: false } });

// RFC 4122 version 5 UUID: same input always gives the same id.
const NAMESPACE = '6f1c2a9e-3b7d-5c41-9a0e-4d2b8c7e1f35';
function uuidv5(name) {
  const ns = Buffer.from(NAMESPACE.replace(/-/g, ''), 'hex');
  const h = crypto.createHash('sha1').update(ns).update(name).digest();
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

// Same test records the old app filtered out.
const isDummy = p => {
  const id = String(p?.id || '').toLowerCase();
  const prn = String(p?.prn || '').toLowerCase();
  return !p || ['pat-001', 'pat-002', 'pat-003'].includes(id) || prn.startsWith('peace2609/');
};

const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
const legacy = {
  patients: Array.isArray(raw.patients) ? raw.patients : [],
  visits: Array.isArray(raw.visits) ? raw.visits : [],
  certificates: Array.isArray(raw.certificates) ? raw.certificates : [],
};

const { data: clinic, error: ce } = await db.from('clinics').select('id, code').eq('code', clinicCode).maybeSingle();
if (ce || !clinic) {
  console.error(`Clinic ${clinicCode} was not found in Supabase. The owner must sign up and create it first.`);
  process.exit(1);
}
const clinicId = clinic.id;

async function existingIds(table) {
  const ids = new Set();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from(table).select('id').eq('clinic_id', clinicId).range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    data.forEach(r => ids.add(r.id));
    if (data.length < 1000) break;
  }
  return ids;
}

const report = {
  patients: { read: legacy.patients.length, skippedTest: 0, skippedBad: 0, alreadyThere: 0, toInsert: 0, duplicatePrn: 0 },
  visits: { read: legacy.visits.length, skippedNoPatient: 0, alreadyThere: 0, toInsert: 0 },
  certificates: { read: legacy.certificates.length, skippedBad: 0, alreadyThere: 0, toInsert: 0 },
};

const have = {
  patients: await existingIds('patients'),
  visits: await existingIds('visits'),
  certificates: await existingIds('certificates'),
};

// ---- patients ----
const patientIdMap = new Map(); // old id -> new id
const seenPrn = new Set();
const patientRows = [];
for (const p of legacy.patients) {
  if (isDummy(p)) { report.patients.skippedTest++; continue; }
  if (!p.id) { report.patients.skippedBad++; continue; }
  const id = uuidv5(`${clinicId}:patient:${p.id}`);
  patientIdMap.set(String(p.id), id);
  if (have.patients.has(id)) { report.patients.alreadyThere++; continue; }
  let prn = String(p.prn || '').trim();
  if (prn && seenPrn.has(prn.toLowerCase())) { report.patients.duplicatePrn++; prn = ''; } // database gives the next free one
  if (prn) seenPrn.add(prn.toLowerCase());
  patientRows.push(patientToRow({ ...p, id, prn }, clinicId));
  report.patients.toInsert++;
}

// ---- visits ----
const visitNoSeen = new Set();
const visitRows = [];
for (const v of legacy.visits) {
  const patientId = patientIdMap.get(String(v?.patientId));
  if (!v?.id || !patientId) { report.visits.skippedNoPatient++; continue; }
  const id = uuidv5(`${clinicId}:visit:${v.id}`);
  if (have.visits.has(id)) { report.visits.alreadyThere++; continue; }
  const safe = {
    symptoms: [], prescriptions: [], vitals: {}, caseHistory: {}, physicalGenerals: {}, mindLanguages: {}, functionalMatrix: {},
    prescriptionLanguage: 'English', followUpDate: '', doctorNotes: '', feesCharged: 0, time: '', status: 'Completed', date: '',
    ...v, id, patientId,
  };
  const row = visitToRow(safe, clinicId);
  const key = `${patientId}:${row.visit_no}`;
  if (!Number.isInteger(row.visit_no) || row.visit_no < 1 || visitNoSeen.has(key)) row.visit_no = null; // database numbers it
  else visitNoSeen.add(key);
  visitRows.push(row);
  report.visits.toInsert++;
}

// ---- certificates ----
const certRows = [];
for (const c of legacy.certificates) {
  if (!c?.id) { report.certificates.skippedBad++; continue; }
  const id = uuidv5(`${clinicId}:certificate:${c.id}`);
  if (have.certificates.has(id)) { report.certificates.alreadyThere++; continue; }
  certRows.push(certToRow({ ...c, id, patientId: patientIdMap.get(String(c.patientId)) || '' }, clinicId));
  report.certificates.toInsert++;
}

console.log(`Clinic ${clinicCode}${dryRun ? '  (dry run, nothing is written)' : ''}`);
console.table(report);

if (!dryRun) {
  async function insertAll(table, rows) {
    for (let i = 0; i < rows.length; i += 200) {
      const { error } = await db.from(table).insert(rows.slice(i, i + 200));
      if (error) throw new Error(`${table} (batch starting at ${i}): ${error.message}`);
    }
  }
  await insertAll('patients', patientRows);
  await insertAll('visits', visitRows);
  await insertAll('certificates', certRows);

  const count = async t => (await db.from(t).select('id', { count: 'exact', head: true }).eq('clinic_id', clinicId)).count;
  const expect = {
    patients: report.patients.alreadyThere + report.patients.toInsert,
    visits: report.visits.alreadyThere + report.visits.toInsert,
    certificates: report.certificates.alreadyThere + report.certificates.toInsert,
  };
  let ok = true;
  for (const t of ['patients', 'visits', 'certificates']) {
    const n = await count(t);
    const good = n >= expect[t];
    if (!good) ok = false;
    console.log(`${good ? 'OK  ' : 'FAIL'} ${t}: ${n} in the database, expected at least ${expect[t]}`);
  }
  process.exit(ok ? 0 : 1);
}
