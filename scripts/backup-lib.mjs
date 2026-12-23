// Backup and restore of everything the app keeps in Supabase: the tables, the sign-in users
// (without passwords), and the patient photos. Shared by backup-db.mjs, restore-backup.mjs and
// backup-restore-check.mjs.
//
// Why not just pg_dump? pg_dump must match the database version and needs a direct database
// connection; this works through the normal API with the secret key, runs anywhere Node runs,
// and is tested end to end (backup, wipe, restore, compare) by backup-restore-check.mjs.
//
// The file is encrypted with a PUBLIC key. Whoever runs the backup (a GitHub job) can create
// backups but can never read them. Only the private key, kept offline by the owner, can.
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { createClient } from '@supabase/supabase-js';

const MAGIC = Buffer.from('HOSBK1');
const PAGE = 1000;
const BUCKET = 'patient-photos';

// name, column that holds the clinic (null = not per clinic), order columns, conflict columns for a safe re-run
export const TABLES = [
  { name: 'clinics', clinicCol: 'id', order: ['id'], conflict: 'id' },
  { name: 'hosted_clinics', clinicCol: 'clinic_id', order: ['clinic_id'], conflict: 'clinic_id' },
  { name: 'clinic_members', clinicCol: 'clinic_id', order: ['clinic_id', 'user_id'], conflict: 'clinic_id,user_id' },
  { name: 'clinic_counters', clinicCol: 'clinic_id', order: ['clinic_id', 'kind'], conflict: 'clinic_id,kind' },
  { name: 'patients', clinicCol: 'clinic_id', order: ['id'], conflict: 'id' },
  { name: 'visits', clinicCol: 'clinic_id', order: ['id'], conflict: 'id' },
  { name: 'certificates', clinicCol: 'clinic_id', order: ['id'], conflict: 'id' },
  { name: 'whatsapp_messages', clinicCol: 'clinic_id', order: ['id'], conflict: 'id' },
  { name: 'clinic_sheets', clinicCol: 'clinic_id', order: ['clinic_id'], conflict: 'clinic_id' },
  { name: 'platform_admins', clinicCol: null, order: ['user_id'], conflict: 'user_id' },
  // Who has entered their activation PIN. Without this a restore would lock everyone out. Pending PINs
  // are stored only as hashes, and the whole backup file is encrypted.
  { name: 'access_pins', clinicCol: null, order: ['email'], conflict: 'email' },
  // Who an administrator suspended (migration 0011). Without this a restore would quietly let suspended people back in.
  { name: 'suspended_users', clinicCol: null, order: ['user_id'], conflict: 'user_id' },
  // Delete-visit sheet notes (0016) and the help desk (0017). "optional": a project that has not had
  // those migrations yet is still backed up instead of failing the whole night.
  { name: 'sheet_row_deletions', clinicCol: 'clinic_id', order: ['id'], conflict: 'id', optional: true },
  { name: 'helpdesk_tickets', clinicCol: 'clinic_id', order: ['id'], conflict: 'id', optional: true },
  { name: 'helpdesk_messages', clinicCol: 'clinic_id', order: ['id'], conflict: 'id', optional: true },
  { name: 'helpdesk_reads', clinicCol: null, order: ['ticket_id', 'user_id'], conflict: 'ticket_id,user_id', optional: true },
  // Which screenshot belongs to which message (0019). The pictures themselves stay in the private bucket and are not in the backup file.
  { name: 'helpdesk_attachments', clinicCol: 'clinic_id', order: ['id'], conflict: 'id', optional: true },
  // Letterhead details for printed prescriptions (0023). doctor_profiles is per person, not per clinic.
  { name: 'clinic_profiles', clinicCol: 'clinic_id', order: ['clinic_id'], conflict: 'clinic_id', optional: true },
  { name: 'doctor_profiles', clinicCol: null, order: ['user_id'], conflict: 'user_id', optional: true },
  // Saved WhatsApp message templates and reminder action tracking (2026-12-21 Messages migration).
  { name: 'message_templates', clinicCol: 'clinic_id', order: ['id'], conflict: 'id', optional: true },
  { name: 'message_reminders', clinicCol: 'clinic_id', order: ['id'], conflict: 'id', optional: true },
  // Structured voice transcript, reviewed speaker turns, analysis records and temporary diarization jobs
  // (2026-12-24 voice analysis migration). Optional so older projects still back up.
  { name: 'visit_voice_transcripts', clinicCol: 'clinic_id', order: ['id'], conflict: 'id', optional: true },
  { name: 'visit_voice_analyses', clinicCol: 'clinic_id', order: ['id'], conflict: 'id', optional: true },
  { name: 'voice_diarization_jobs', clinicCol: 'clinic_id', order: ['id'], conflict: 'id', optional: true },
  // These two have a counter-style id that the database hands out itself, so rows are added without it.
  { name: 'audit_logs', clinicCol: 'clinic_id', order: ['id'], generatedId: true },
  { name: 'admin_access_log', clinicCol: null, order: ['id'], generatedId: true },
];

// Columns the database works out by itself; they cannot be written back.
// helpdesk_tickets.ticket_no is numbered by the database, so a restored ticket may get a new number.
const GENERATED = { patients: ['phone_digits', 'full_name'], helpdesk_tickets: ['ticket_no'] };

const clientFor = (url, secret) => createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

// ---------- encryption (RSA public key wraps a random AES-256-GCM key) ----------

export function generateKeyPair() {
  return crypto.generateKeyPairSync('rsa', {
    modulusLength: 4096,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
}

export function encryptBackup(plain, publicKeyPem) {
  const compressed = zlib.gzipSync(plain);
  const key = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(compressed), cipher.final()]);
  const tag = cipher.getAuthTag();
  const wrapped = crypto.publicEncrypt(
    { key: publicKeyPem, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
    key
  );
  const len = Buffer.alloc(2);
  len.writeUInt16BE(wrapped.length);
  return Buffer.concat([MAGIC, len, wrapped, iv, tag, body]);
}

export function decryptBackup(file, privateKeyPem) {
  if (file.length < MAGIC.length + 2 || !file.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error('This is not a HomeoOS backup file');
  }
  let at = MAGIC.length;
  const wrappedLen = file.readUInt16BE(at);
  at += 2;
  const wrapped = file.subarray(at, at + wrappedLen);
  at += wrappedLen;
  const iv = file.subarray(at, at + 12);
  at += 12;
  const tag = file.subarray(at, at + 16);
  at += 16;
  const body = file.subarray(at);
  const key = crypto.privateDecrypt(
    { key: privateKeyPem, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
    wrapped
  );
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const compressed = Buffer.concat([decipher.update(body), decipher.final()]); // throws if the file was changed
  return zlib.gunzipSync(compressed);
}

// ---------- export ----------

async function readAll(db, table) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    let q = db.from(table.name).select('*');
    if (table.filter) q = q.in(table.filter.col, table.filter.values);
    for (const col of table.order) q = q.order(col);
    const { data, error } = await q.range(from, from + PAGE - 1);
    if (error && table.optional && ['PGRST205', '42P01'].includes(error.code)) return null; // table not created yet
    if (error) throw new Error(`${table.name}: ${error.message}`);
    rows.push(...data);
    if (data.length < PAGE) break;
  }
  return rows;
}

async function listPhotoPaths(db, folders) {
  const paths = [];
  for (const folder of folders) {
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await db.storage.from(BUCKET).list(folder, { limit: PAGE, offset });
      if (error) throw new Error(`photos: ${error.message}`);
      for (const f of data) if (f.id) paths.push(`${folder}/${f.name}`);
      if (data.length < PAGE) break;
    }
  }
  return paths;
}

/**
 * Reads everything (or one clinic's data when clinicId is given) into one object.
 * Returns { backup, counts }. Counts contain numbers only.
 */
export async function exportAll({ url, secret, clinicId = null }) {
  const db = clientFor(url, secret);
  const tables = {};
  for (const t of TABLES) {
    if (clinicId && !t.clinicCol) continue; // admin-wide tables are only in a full backup
    const spec = clinicId ? { ...t, filter: { col: t.clinicCol, values: [clinicId] } } : t;
    const rows = await readAll(db, spec);
    if (rows) tables[t.name] = rows;
  }

  // Sign-in users (id, email, metadata). Passwords are not readable by anyone, so people use
  // "forgot password" or Google after a restore.
  const wanted = clinicId ? new Set(tables.clinic_members.map(m => m.user_id)) : null;
  const authUsers = [];
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`auth users: ${error.message}`);
    for (const u of data.users) {
      if (wanted && !wanted.has(u.id)) continue;
      authUsers.push({
        id: u.id,
        email: u.email,
        phone: u.phone || undefined,
        user_metadata: u.user_metadata || {},
        app_metadata: u.app_metadata || {},
        created_at: u.created_at,
      });
    }
    if (data.users.length < 200) break;
  }

  const folders = clinicId ? [clinicId] : tables.clinics.map(c => c.id);
  const photos = [];
  for (const path of await listPhotoPaths(db, folders)) {
    const { data, error } = await db.storage.from(BUCKET).download(path);
    if (error) throw new Error(`photo ${path}: ${error.message}`);
    photos.push({ path, base64: Buffer.from(await data.arrayBuffer()).toString('base64') });
  }

  const backup = { format: 1, createdAt: new Date().toISOString(), partial: Boolean(clinicId), tables, authUsers, photos };
  const counts = Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length]));
  counts.authUsers = authUsers.length;
  counts.photos = photos.length;
  return { backup, counts };
}

// ---------- restore ----------

const chunk = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

/**
 * Puts a backup back. Safe to run again: rows that already exist are left alone, never overwritten.
 * dryRun only counts what would be added.
 */
export async function restoreBackup(backup, { url, secret, dryRun = false, log = () => {} }) {
  if (backup.format !== 1) throw new Error(`Unknown backup format ${backup.format}`);
  const db = clientFor(url, secret);
  const added = {};

  // 1. sign-in users, with their original ids (clinic_members points at them)
  let usersAdded = 0;
  for (const u of backup.authUsers) {
    const found = await db.auth.admin.getUserById(u.id);
    if (found.data?.user) continue;
    usersAdded++;
    if (dryRun) continue;
    const { error } = await db.auth.admin.createUser({
      id: u.id,
      email: u.email,
      phone: u.phone,
      email_confirm: true,
      user_metadata: u.user_metadata,
      app_metadata: u.app_metadata,
    });
    if (error) throw new Error(`user ${u.id}: ${error.message}`);
  }
  added.authUsers = usersAdded;
  log(`sign-in users to add: ${usersAdded}`);

  // Count existing audit rows BEFORE adding patients and visits: their triggers write new audit rows,
  // which would otherwise make the old history look "already restored" and skip it.
  const auditClinics = [...new Set((backup.tables.audit_logs || []).map(r => r.clinic_id).filter(Boolean))];
  let auditBefore = 0;
  if (auditClinics.length) {
    const { count } = await db.from('audit_logs').select('id', { count: 'exact', head: true }).in('clinic_id', auditClinics);
    auditBefore = count || 0;
  }

  // 2. tables, parents before children
  for (const t of TABLES) {
    const rows = backup.tables[t.name];
    if (!rows) continue;
    if (t.generatedId) {
      // Only when none of these rows exist yet, otherwise a second run would repeat them.
      const clinicIds = [...new Set(rows.map(r => r.clinic_id).filter(Boolean))];
      let existing = 0;
      if (t.name === 'audit_logs' && clinicIds.length) {
        existing = auditBefore;
      } else if (t.name === 'admin_access_log') {
        const { count } = await db.from(t.name).select('id', { count: 'exact', head: true });
        existing = count || 0;
      }
      const todo = existing === 0 ? rows : [];
      added[t.name] = todo.length;
      if (!dryRun) {
        for (const part of chunk(todo, 200)) {
          const { error } = await db.from(t.name).insert(part.map(({ id, ...rest }) => rest));
          if (error) throw new Error(`${t.name}: ${error.message}`);
        }
      }
      continue;
    }
    // count what is missing, then add only that
    const keyOf = r => t.conflict.split(',').map(c => r[c]).join('|');
    const have = new Set();
    for (let from = 0; ; from += PAGE) {
      let q = db.from(t.name).select(t.conflict);
      if (t.clinicCol && rows.length) q = q.in(t.clinicCol, [...new Set(rows.map(r => r[t.clinicCol]))]);
      const { data, error } = await q.range(from, from + PAGE - 1);
      if (error) throw new Error(`${t.name}: ${error.message}`);
      data.forEach(r => have.add(keyOf(r)));
      if (data.length < PAGE) break;
    }
    const todo = rows.filter(r => !have.has(keyOf(r)));
    added[t.name] = todo.length;
    if (!dryRun) {
      for (const part of chunk(todo, 200)) {
        const clean = part.map(r => {
          const row = { ...r };
          for (const c of GENERATED[t.name] || []) delete row[c];
          if (t.name === 'visits') row.sheet_claimed_until = null;
          return row;
        });
        const { error } = await db.from(t.name).upsert(clean, { onConflict: t.conflict, ignoreDuplicates: true });
        if (error) throw new Error(`${t.name}: ${error.message}`);
      }
    }
    log(`${t.name}: ${todo.length} to add`);
  }

  // 3. photos
  let photosAdded = 0;
  for (const p of backup.photos) {
    const folder = p.path.split('/')[0];
    const name = p.path.slice(folder.length + 1);
    const { data: existing } = await db.storage.from(BUCKET).list(folder, { search: name, limit: 5 });
    if (existing?.some(f => f.name === name)) continue;
    photosAdded++;
    if (dryRun) continue;
    const { error } = await db.storage.from(BUCKET).upload(p.path, Buffer.from(p.base64, 'base64'), { contentType: 'image/jpeg' });
    if (error) throw new Error(`photo ${p.path}: ${error.message}`);
  }
  added.photos = photosAdded;
  return added;
}
