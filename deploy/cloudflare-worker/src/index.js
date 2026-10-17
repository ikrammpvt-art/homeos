// HomeoOS scheduler on Cloudflare Workers. It is the SECOND scheduler: Cloud Scheduler is the first.
// Two independent schedulers mean one failing does not stop backups' keep-alive or the sheet copy.
//   every 5 minutes -> asks the server to copy changed visits into Google Sheets
//   every 12 hours  -> touches the database so the free Supabase project never pauses
// Safe to run next to Cloud Scheduler: the server hands each visit to one worker at a time.

const SHEETS_CRON = '*/5 * * * *';
const KEEPALIVE_CRON = '17 */12 * * *';

export async function runJob(cron, env, fetchImpl = fetch) {
  if (cron === SHEETS_CRON) {
    if (!env.API_BASE_URL || !env.CRON_SECRET) return { job: 'sheets', ok: false, skipped: 'API_BASE_URL or CRON_SECRET is not set' };
    const res = await fetchImpl(`${String(env.API_BASE_URL).replace(/\/+$/, '')}/api/cron/sheets-sync`, {
      method: 'POST',
      headers: { 'X-Cron-Secret': env.CRON_SECRET },
    });
    return { job: 'sheets', ok: res.ok, status: res.status };
  }
  if (cron === KEEPALIVE_CRON) {
    if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) return { job: 'keepalive', ok: false, skipped: 'SUPABASE_URL or SUPABASE_PUBLISHABLE_KEY is not set' };
    const res = await fetchImpl(`${String(env.SUPABASE_URL).replace(/\/+$/, '')}/rest/v1/rpc/heartbeat`, {
      method: 'POST',
      headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
      body: '{}',
    });
    return { job: 'keepalive', ok: res.ok, status: res.status };
  }
  return { job: 'unknown', ok: false, skipped: `no job for schedule "${cron}"` };
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      runJob(event.cron, env).then(r => {
        // The log shows the job and the HTTP status only, never a secret or a patient detail.
        console.log(JSON.stringify(r));
        if (!r.ok) throw new Error(`${r.job} failed: ${r.status || r.skipped}`);
      })
    );
  },
  async fetch() {
    return new Response('HomeoOS scheduler', { status: 200 });
  },
};
