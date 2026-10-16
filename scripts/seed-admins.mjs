// Makes people platform admins. They must have signed up in the app first (so a login exists).
// Run: set -a; . ./.env; set +a; node scripts/seed-admins.mjs a@gmail.com b@gmail.com
// Needs SUPABASE_A_URL and SUPABASE_A_SECRET_KEY. Safe to run again.
import { createClient } from '@supabase/supabase-js';

const URL_ = process.env.SUPABASE_A_URL;
const SECRET = process.env.SUPABASE_A_SECRET_KEY;
const emails = process.argv.slice(2).map(e => e.trim().toLowerCase()).filter(Boolean);
if (!URL_ || !SECRET) { console.error('Missing SUPABASE_A_URL / SUPABASE_A_SECRET_KEY'); process.exit(1); }
if (!emails.length) { console.error('Usage: node scripts/seed-admins.mjs email1 [email2 ...]'); process.exit(1); }

const admin = createClient(URL_, SECRET, { auth: { persistSession: false, autoRefreshToken: false } });

const users = [];
for (let page = 1; ; page++) {
  const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
  if (error) { console.error('Could not list users:', error.message); process.exit(1); }
  users.push(...data.users);
  if (data.users.length < 200) break;
}

let missing = 0;
for (const email of emails) {
  const user = users.find(u => (u.email || '').toLowerCase() === email);
  if (!user) {
    console.log(`NOT FOUND  ${email} (sign up in the app first, then run this again)`);
    missing++;
    continue;
  }
  const { error } = await admin.from('platform_admins').upsert({ user_id: user.id, email }, { onConflict: 'user_id' });
  console.log(error ? `FAILED     ${email}: ${error.message}` : `ADMIN      ${email}`);
  if (error) missing++;
}
process.exit(missing ? 1 : 0);
