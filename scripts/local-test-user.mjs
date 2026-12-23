// A throwaway account for trying the whole app on your own computer: an owner who is already let in
// (no PIN) with an empty clinic called LOCALTEST. The password is made up here and written to a file
// in your home folder (mode 600), never printed. Delete it all before real patients arrive.
//   create:  set -a; . ./.env; set +a; npx -p node@22 node scripts/local-test-user.mjs create
//   remove:  set -a; . ./.env; set +a; npx -p node@22 node scripts/local-test-user.mjs remove
import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { SUPABASE_A_URL: URL_, SUPABASE_A_SECRET_KEY: SECRET } = process.env;
if (!URL_ || !SECRET) { console.error('Load .env first (SUPABASE_A_URL, SUPABASE_A_SECRET_KEY).'); process.exit(1); }
const admin = createClient(URL_, SECRET, { auth: { persistSession: false, autoRefreshToken: false } });
const EMAIL = 'local-test@homeos-test.invalid';
const CODE = 'LOCALTEST';
const FILE = path.join(os.homedir(), 'homeos-local-test.txt');
const mode = process.argv[2];

async function findUser() {
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const u = data.users.find(x => (x.email || '').toLowerCase() === EMAIL);
    if (u) return u;
    if (data.users.length < 200) return null;
  }
}

async function removeAll() {
  const { data: c } = await admin.from('clinics').select('id').eq('code', CODE).maybeSingle();
  if (c) {
    for (const t of ['whatsapp_messages', 'certificates', 'visit_voice_analyses', 'visit_voice_transcripts', 'voice_diarization_jobs', 'message_reminders', 'visits', 'patients', 'message_templates', 'clinic_sheets', 'clinic_profiles', 'clinic_counters', 'audit_logs']) {
      await admin.from(t).delete().eq('clinic_id', c.id);
    }
    await admin.from('clinic_members').delete().eq('clinic_id', c.id);
    await admin.from('hosted_clinics').delete().eq('clinic_id', c.id);
    await admin.from('clinics').delete().eq('id', c.id);
  }
  await admin.from('access_pins').delete().eq('email', EMAIL);
  const u = await findUser();
  if (u) await admin.auth.admin.deleteUser(u.id);
  if (fs.existsSync(FILE)) fs.unlinkSync(FILE);
}

if (mode === 'remove') {
  await removeAll();
  console.log('Removed the local test account, its clinic and the password file.');
} else if (mode === 'create') {
  await removeAll(); // start clean
  const password = crypto.randomBytes(12).toString('hex') + 'Aa1!';
  const { data, error } = await admin.auth.admin.createUser({ email: EMAIL, password, email_confirm: true, user_metadata: { full_name: 'Local Tester' } });
  if (error) { console.error(error.message); process.exit(1); }
  const id = data.user.id;
  await admin.from('access_pins').upsert({ email: EMAIL, activated_user_id: id, activated_at: new Date().toISOString() }, { onConflict: 'email' });
  const { data: clinic, error: ce } = await admin.from('clinics').insert({ code: CODE, name: 'Local Test Clinic' }).select('id').single();
  if (ce) { console.error(ce.message); process.exit(1); }
  await admin.from('hosted_clinics').insert({ clinic_id: clinic.id });
  await admin.from('clinic_members').insert({ clinic_id: clinic.id, user_id: id, role: 'owner' });
  fs.writeFileSync(FILE, `Local test account (delete before real patients arrive)\nEmail: ${EMAIL}\nPassword: ${password}\nClinic code: ${CODE}\n`, { mode: 0o600 });
  console.log(`Created ${EMAIL} with clinic ${CODE}. Login details are in ${FILE}`);
} else {
  console.error('Usage: node scripts/local-test-user.mjs create | remove');
  process.exit(1);
}
