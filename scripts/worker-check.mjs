// Checks the Cloudflare scheduler's logic with a pretend network. Every check must pass.
//   node scripts/worker-check.mjs
import worker, { runJob } from '../deploy/cloudflare-worker/src/index.js';

let passed = 0;
let failed = 0;
const check = (name, ok, detail = '') => { ok ? (passed++, console.log(`  PASS  ${name}`)) : (failed++, console.log(`  FAIL  ${name} ${detail}`)); };

const calls = [];
const fakeFetch = status => async (url, init) => { calls.push({ url, init }); return { ok: status < 400, status }; };
const env = { API_BASE_URL: 'https://api.example.test/', CRON_SECRET: 'secret-secret-secret-1', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'pub' };

const r1 = await runJob('*/5 * * * *', env, fakeFetch(200));
check('every 5 minutes it calls the sheet-copy route with POST and the secret header',
  r1.ok && calls[0].url === 'https://api.example.test/api/cron/sheets-sync' && calls[0].init.method === 'POST' && calls[0].init.headers['X-Cron-Secret'] === env.CRON_SECRET);
const r2 = await runJob('17 */12 * * *', env, fakeFetch(200));
check('every 12 hours it calls the database heartbeat', r2.ok && calls[1].url === 'https://x.supabase.co/rest/v1/rpc/heartbeat' && calls[1].init.headers.apikey === 'pub');
const r3 = await runJob('*/5 * * * *', env, fakeFetch(401));
check('a refused call is reported as failed', r3.ok === false && r3.status === 401);
const r4 = await runJob('*/5 * * * *', { API_BASE_URL: 'https://a.test' }, fakeFetch(200));
check('missing secret: it does not call anything and says why', r4.ok === false && r4.skipped && calls.length === 3);
const r5 = await runJob('0 0 * * *', env, fakeFetch(200));
check('an unknown schedule does nothing', r5.job === 'unknown' && calls.length === 3);
let waited;
await worker.scheduled({ cron: '*/5 * * * *' }, { ...env, API_BASE_URL: '' }, { waitUntil: p => { waited = p; } });
let failedLoudly = false;
try { await waited; } catch { failedLoudly = true; }
check('a failed run makes the Worker run show as failed in Cloudflare', failedLoudly);
const page = await worker.fetch();
check('visiting the Worker address shows nothing useful to an outsider', (await page.text()) === 'HomeoOS scheduler');
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
