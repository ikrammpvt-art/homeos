// Go-live checklist that checks itself. It reads settings and asks the services; it changes nothing
// and never prints a secret.
//
//   set -a; . ./.env; set +a
//   npm run preflight                                   (before deploying)
//   npm run preflight -- --api https://api.homeos.in    (after the server is deployed)
//   npm run preflight -- --admins a@x.com,b@x.com,c@x.com
//
// Each line is OK, FAIL (fix before launch), WARN (look at it) or TODO (only a person can confirm it).
import { execFileSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';

const args = process.argv.slice(2);
const opt = name => (args.includes(name) ? args[args.indexOf(name) + 1] : '');
const apiBase = opt('--api').replace(/\/+$/, '');
const expectedAdmins = (opt('--admins') || 'penguin123ai@gmail.com,ikrammpvt@gmail.com,ekramqureshi@gmail.com')
  .split(',').map(s => s.trim().toLowerCase()).filter(Boolean);

const { SUPABASE_A_URL: URL_, SUPABASE_A_PUBLISHABLE_KEY: PUB, SUPABASE_A_SECRET_KEY: SECRET } = process.env;

const rows = [];
const add = (status, area, text) => rows.push({ status, area, text });
const ok = (a, t) => add('OK', a, t);
const fail = (a, t) => add('FAIL', a, t);
const warn = (a, t) => add('WARN', a, t);
const todo = (a, t) => add('TODO', a, t);

// ---------- environment ----------
if (!URL_ || !PUB || !SECRET) {
  fail('Settings', 'SUPABASE_A_URL, SUPABASE_A_PUBLISHABLE_KEY or SUPABASE_A_SECRET_KEY is missing');
} else {
  ok('Settings', 'Supabase address and keys are set');
}
(process.env.CRON_SECRET || '').length >= 16
  ? ok('Settings', 'CRON_SECRET is set (16+ characters)')
  : fail('Settings', 'CRON_SECRET is missing or shorter than 16 characters (the sheet copy cannot be triggered)');
const origins = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
origins.length === 0 || origins.includes('https://homeos.in')
  ? ok('Settings', origins.length ? 'ALLOWED_ORIGINS includes https://homeos.in' : 'ALLOWED_ORIGINS not set: defaults to https://homeos.in')
  : fail('Settings', 'ALLOWED_ORIGINS is set but does not include https://homeos.in');
process.env.TRUST_PROXY === '1'
  ? ok('Settings', 'TRUST_PROXY=1 (correct behind Cloudflare)')
  : warn('Settings', 'TRUST_PROXY is not 1. On Cloud Run behind Cloudflare it must be 1, or every visitor shares one rate-limit bucket');
process.env.OPENAI_API_KEY ? ok('Settings', 'OPENAI_API_KEY is set') : warn('Settings', 'OPENAI_API_KEY not set: the legacy GPT transcript path will not work');
process.env.ASSEMBLYAI_API_KEY ? ok('Settings', 'ASSEMBLYAI_API_KEY is set') : warn('Settings', 'ASSEMBLYAI_API_KEY not set: the new AssemblyAI speech path will not work');
process.env.GEMINI_API_KEY ? ok('Settings', 'GEMINI_API_KEY is set') : warn('Settings', 'GEMINI_API_KEY not set: AI case analysis will not work');

// ---------- Supabase ----------
if (URL_ && PUB && SECRET) {
  const db = createClient(URL_, SECRET, { auth: { persistSession: false, autoRefreshToken: false } });

  try {
    const res = await fetch(`${URL_}/auth/v1/settings`, { headers: { apikey: PUB }, signal: AbortSignal.timeout(10000) });
    const s = await res.json();
    s.external?.email ? ok('Login (O-03)', 'Email sign-in is on') : fail('Login (O-03)', 'Email sign-in is off');
    s.external?.google ? ok('Login (O-03)', 'Google sign-in is on') : fail('Login (O-03)', 'Google sign-in is off (Supabase, Authentication, Providers, Google)');
    s.mailer_autoconfirm === false
      ? ok('Login (O-03)', 'Email confirmation is required')
      : fail('Login (O-03)', 'Email confirmation is OFF. Turn "Confirm email" on before real patients use the app');
    if (s.disable_signup) warn('Login (O-03)', 'New sign-ups are disabled in Supabase');
  } catch (e) {
    warn('Login (O-03)', `Could not read the login settings (${e.message})`);
  }

  const mustExist = ['clinics', 'clinic_members', 'patients', 'visits', 'certificates', 'platform_admins', 'admin_access_log', 'clinic_sheets', 'access_pins', 'suspended_users'];
  const missing = [];
  for (const t of mustExist) {
    const { error } = await db.from(t).select('*', { head: true, count: 'exact' }).limit(1);
    if (error) missing.push(t);
  }
  missing.length === 0
    ? ok('Database', 'All tables from migrations 0001 to 0011 exist')
    : fail('Database', `Missing tables: ${missing.join(', ')}. Apply the migrations in supabase/migrations`);
  const gate = await db.rpc('is_activated');
  gate.error
    ? fail('Database', 'is_activated() is missing (migration 0010, the activation PIN gate)')
    : ok('Database', 'Activation PIN gate is installed (non-admins need a PIN)');
  const susp = await db.rpc('is_suspended');
  susp.error
    ? fail('Database', 'is_suspended() is missing (migration 0011, suspension that keeps all data)')
    : ok('Database', 'Suspension is installed (suspended people are refused, nothing is deleted)');
  const hb = await fetch(`${URL_}/rest/v1/rpc/heartbeat`, { method: 'POST', headers: { apikey: PUB, 'Content-Type': 'application/json' }, body: '{}' }).catch(() => null);
  hb?.ok ? ok('Database', 'Keep-alive function answers') : fail('Database', 'heartbeat() does not answer (migration 0009)');

  // admins (O-02 is the second factor, which only a person can confirm)
  const { data: admins } = await db.from('platform_admins').select('email');
  const have = new Set((admins || []).map(a => String(a.email).toLowerCase()));
  const absent = expectedAdmins.filter(e => !have.has(e));
  absent.length === 0
    ? ok('Admins', `All ${expectedAdmins.length} expected platform admins exist`)
    : fail('Admins', `Not yet platform admins: ${absent.join(', ')} (create the users, then npm run seed-admins)`);
  const extra = [...have].filter(e => !expectedAdmins.includes(e));
  if (extra.length) warn('Admins', `Platform admins that are not on the expected list: ${extra.join(', ')}`);
  todo('Admins (O-02)', '2-step verification on the three Gmail accounts and on the Supabase account: only you can confirm this');

  // leftovers from testing
  const leftovers = [];
  for (let page = 1; ; page++) {
    const { data } = await db.auth.admin.listUsers({ page, perPage: 200 });
    if (!data) break;
    data.users.filter(u => /\.invalid$/i.test(u.email || '')).forEach(u => leftovers.push(u.id));
    if (data.users.length < 200) break;
  }
  leftovers.length === 0 ? ok('Cleanliness', 'No leftover test users') : warn('Cleanliness', `${leftovers.length} leftover test user(s) ending in .invalid`);
  const { data: clinics } = await db.from('clinics').select('code,name');
  if ((clinics || []).length) ok('Cleanliness', `${clinics.length} clinic(s) exist: ${clinics.map(c => c.code).join(', ')}. Delete any test clinics you do not want`);
}

// ---------- Google Sheets ----------
if (process.env.GOOGLE_SERVICE_ACCOUNT_JSON) {
  try {
    const { getGoogleAccessToken, serviceAccountEmail } = await import('../server/sheetsMirror.js');
    await getGoogleAccessToken();
    ok('Sheets (O-17)', `Google accepted the service account ${serviceAccountEmail()}`);
    todo('Sheets (O-17)', 'Connect a throwaway sheet, save a visit, run npm run sheets-sync, and look at the row');
  } catch (e) {
    fail('Sheets (O-17)', `Google did not accept GOOGLE_SERVICE_ACCOUNT_JSON: ${e.message}`);
  }
} else {
  fail('Sheets (O-17)', 'GOOGLE_SERVICE_ACCOUNT_JSON is not set');
}

// ---------- git history (O-01) ----------
const scan = (extra = []) => {
  try {
    execFileSync('node', ['scripts/secret-scan.mjs', ...extra], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { clean: true, text: '' };
  } catch (e) {
    return { clean: false, text: String(e.stdout || '').split('\n').filter(l => l.startsWith('- ')).join(' ') };
  }
};
const now = scan();
now.clean ? ok('Secrets', 'No secrets in the files git tracks today') : fail('Secrets', `Secrets in current files: ${now.text}`);
const hist = scan(['--history']);
hist.clean
  ? ok('Secrets (O-01)', 'No secrets in git history')
  : fail('Secrets (O-01)', `Old secrets are still in git history (revoke them, then purge history): ${hist.text}`);
todo('Secrets (O-01)', 'Revoke every old key (Groq, Gemini, Google service account, WhatsApp, old Supabase) in each provider\'s dashboard');

// ---------- backups (O-04) ----------
todo('Backups (O-04)', 'GitHub, Actions, Nightly backup: a green run exists, and you saved a copy of its file somewhere else');
todo('Backups (O-04)', 'The private backup key is saved offline in two places, and a restore drill into a test project worked');

// ---------- deployed server ----------
if (apiBase) {
  const get = async (path, init = {}) => fetch(apiBase + path, { ...init, signal: AbortSignal.timeout(15000), redirect: 'manual' });
  try {
    const h = await get('/api/health');
    h.ok ? ok('Server', `${apiBase}/api/health answers`) : fail('Server', `/api/health returned ${h.status}`);
    const s = await get('/api/stats');
    s.status === 401 ? ok('Server', 'A request with no login is refused (401)') : fail('Server', `/api/stats without a login returned ${s.status}, expected 401`);
    const pre = await get('/api/stats', { method: 'OPTIONS', headers: { Origin: 'https://homeos.in', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' } });
    pre.headers.get('access-control-allow-origin') === 'https://homeos.in'
      ? ok('Server', 'The site https://homeos.in is allowed to call the server (CORS)')
      : fail('Server', 'CORS does not allow https://homeos.in: check ALLOWED_ORIGINS');
    const evil = await get('/api/stats', { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'GET' } });
    !evil.headers.get('access-control-allow-origin') ? ok('Server', 'Other websites are not allowed (CORS)') : fail('Server', 'CORS allows a stranger\'s website');
    const cron = await get('/api/cron/sheets-sync', { method: 'POST' });
    cron.status === 401 ? ok('Server', 'The sheet-copy route refuses callers without the secret') : fail('Server', `/api/cron/sheets-sync without the secret returned ${cron.status}`);
  } catch (e) {
    fail('Server', `Could not reach ${apiBase}: ${e.message}`);
  }
} else {
  todo('Server', 'After deploying, run: npm run preflight -- --api https://api.homeos.in');
}

// ---------- report ----------
const order = { FAIL: 0, TODO: 1, WARN: 2, OK: 3 };
console.log('\nHomeoOS go-live check\n');
for (const r of rows.sort((a, b) => order[a.status] - order[b.status])) {
  console.log(`${r.status.padEnd(5)} ${r.area.padEnd(18)} ${r.text}`);
}
const n = s => rows.filter(r => r.status === s).length;
console.log(`\n${n('OK')} OK, ${n('WARN')} warnings, ${n('TODO')} for a person to confirm, ${n('FAIL')} to fix`);
console.log(n('FAIL') === 0 ? 'No automatic blockers. Go through the TODO lines yourself.' : 'Not ready: fix the FAIL lines first.');
process.exit(n('FAIL') ? 1 : 0);
