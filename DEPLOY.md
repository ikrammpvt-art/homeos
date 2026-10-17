# HomeoOS go-live guide (new stack: Cloudflare + Cloud Run + Supabase)

Written for the owner, step by step. **Nothing in this file has been run yet.** The commands come from my knowledge of Google Cloud, Cloudflare and GitHub; their dashboards and options change, so if a command or a menu is different, stop and ask. Never paste keys, passwords or patient data into chat.

**The safety rule for the whole guide:** the live Railway app and the `main` branch are never touched until Part 9, and even then Railway keeps running as your way back.

## Part 0. Check readiness (any time, free, changes nothing)

```
set -a; . ./.env; set +a
npm run preflight
```
It lists what is OK, what to FIX, and what only a person can confirm (TODO). Do not go past Part 1 until the five launch blockers are green or ticked:
1. **O-01** old keys revoked (and later purged from git history)
2. **O-02** 2-step verification on the admin Gmail accounts and the Supabase account
3. **O-03** Supabase login settings (Google on, email confirmation on, real email sender)
4. **O-04** backups: a green Nightly backup run, a second copy saved elsewhere, private key stored offline in two places
5. **O-17** the Sheets mirror tested once with real Google

## Part 1. Accounts you need

- **Google Cloud** with billing turned on (Cloud Run needs it). Check current prices yourself; set a **budget alert** (Billing, Budgets & alerts) before anything else so a mistake cannot become a big bill.
- **Cloudflare** (free plan is enough to start).
- **GitHub** repo (you have it).

## Part 2. Put the secrets in Google Secret Manager

Secret Manager is Google's locked cupboard for passwords. The server reads from it at start; the values are never in code or in the image.

1. Create a Google Cloud project, for example `homeos-prod`. Note its id.
2. `gcloud auth login`, then `export PROJECT_ID=homeos-prod`
3. `bash deploy/cloudrun/deploy.sh enable` (switches on the Google services we need)
4. Create each secret **once**, typing the value in your own terminal:
   ```
   printf %s "THE-VALUE" | gcloud secrets create SUPABASE_A_SECRET_KEY --data-file=-
   ```
   Repeat for: `SUPABASE_A_PUBLISHABLE_KEY`, `GOOGLE_SERVICE_ACCOUNT_JSON` (the new key, base64 as in `.env`), `CRON_SECRET` (make a long random one: `openssl rand -hex 24`), `GROQ_API_KEY`, `GEMINI_API_KEY`.
   Use **new** Groq, Gemini and Google keys here, not the old leaked ones (Part 10 revokes the old ones).
5. Let the server read them: in Google Cloud, IAM, give the Cloud Run service account the role **Secret Manager Secret Accessor**. (If `deploy` says it cannot read a secret, this is why.)

## Part 3. Deploy the server (Cloud Run, Mumbai)

```
export PROJECT_ID=homeos-prod
export SUPABASE_URL=https://YOUR-PROJECT.supabase.co
bash deploy/cloudrun/deploy.sh deploy
```
- It builds the `Dockerfile` in Google's cloud (the first build of that file ever, so expect to fix something) and prints the server address, like `https://homeos-api-xxxx-el.a.run.app`.
- `MIN_INSTANCES=0` is cheapest; the first visit after a quiet period is slow because the 150 MB repertory unpacks. `MIN_INSTANCES=1` keeps one copy ready but costs every hour. Your decision.
- Check it: `npm run preflight -- --api https://homeos-api-xxxx-el.a.run.app`
  It checks that the server answers, refuses requests with no login, allows only `https://homeos.in` (CORS), and refuses the cron route without the secret.

## Part 4. Schedulers (the sheet copy and the keep-alive)

1. `bash deploy/cloudrun/deploy.sh scheduler` creates a Cloud Scheduler job that calls the sheet-copy route every minute.
2. Second scheduler (so one failure cannot stop everything): the Cloudflare Worker in `deploy/cloudflare-worker`.
   ```
   cd deploy/cloudflare-worker
   npx wrangler login
   npx wrangler secret put CRON_SECRET                 (same value as in Secret Manager)
   npx wrangler secret put SUPABASE_PUBLISHABLE_KEY
   npx wrangler deploy
   ```
   Edit `API_BASE_URL` in `wrangler.toml` to the real server address first.
   It copies sheets every 5 minutes and touches the database every 12 hours. Running next to Cloud Scheduler is safe: the server hands each visit to one worker at a time. `node scripts/worker-check.mjs` tests its logic.

## Part 5. The site on Cloudflare Pages (test address first)

1. Cloudflare, Workers & Pages, Create, Pages, connect the GitHub repo, branch **jkexp**.
2. Build command `npm run build`, output folder `dist`.
3. Environment variables (these are public values, not secrets): `NODE_VERSION=22`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_API_BASE_URL` = the server address from Part 3 (no slash at the end).
4. Cloudflare gives you a test address like `https://homeos-xxxx.pages.dev`. **Use it for all testing; `homeos.in` is untouched.**
5. Two places must learn the server address, together:
   - `server/securityHeaders.js` (`API_ORIGIN`) and `public/_headers` (the `connect-src` line). Until they match the real address, the browser will refuse to talk to the server. A test (`npm run auth-gate-check`) fails if the two files differ. Ask me to make this edit once you have the address.
   - On Cloud Run, `ALLOWED_ORIGINS` must include the pages.dev address while you test (`SITE_ORIGINS` in `deploy.sh`), then go back to `https://homeos.in,https://www.homeos.in`.
6. Supabase, Authentication, URL Configuration: add the pages.dev address to Redirect URLs while testing.

## Part 6. Test the whole thing on the test address

Sign in with email, sign in with Google, create a patient and a visit, reload, check the photo, connect a Sheet and watch the row appear, open the admin panel as an admin, add a front desk user and sign in as them. Then run `npm run preflight -- --api <server address>` again.

## Part 7. Import the live data

```
npm run import-legacy -- /private/PEACE-export.json --clinic PEACE --dry-run
npm run import-legacy -- /private/PEACE-export.json --clinic PEACE
```
The clinic must exist (its owner signed up first). Compare the counts with the live app. Safe to run twice. Do one clinic at a time.

## Part 8. A real backup and a restore drill

Run **Nightly backup** by hand, download the file, then restore it into a separate test Supabase project with `scripts/restore-backup.mjs` (`--dry-run` first). Until a restore has worked, you do not have backups.

## Part 9. Cutover (only when Parts 0 to 8 are done)

1. Choose a quiet time. Tell your doctors.
2. Take a last export of the live data and import again (Part 7 skips what already exists).
3. Point `homeos.in` at Cloudflare Pages (Pages, Custom domains). **Be careful with DNS:** if the domain's nameservers are not yet on Cloudflare, moving them replaces all DNS records; first copy every existing record (especially email/MX records). When unsure, stop and ask me.
4. Supabase: Site URL `https://homeos.in`; remove the pages.dev redirect.
5. Cloud Run `SITE_ORIGINS` back to `https://homeos.in,https://www.homeos.in`.
6. Make `jkexp` the default branch on GitHub **or** merge it deliberately. This is the point where the scheduled workflows (nightly backup, keep-alive) start running by themselves. Decide this with me, because `main` is what Railway deploys from; do it only when you are ready for Railway to stop being the live site.
7. **Rollback if something is wrong:** point `homeos.in` back at Railway (it is still running and unchanged). Nothing from the new stack wrote to Railway.
8. Keep Railway running for an agreed time (suggest 2 weeks of normal use) before turning it off.

## Part 10. Revoke the old keys and clean git history

1. In each provider's dashboard, **revoke** (not just replace) the old: Groq key, Gemini key, Google service-account key, WhatsApp token and verify token, old Supabase keys/passwords. `node scripts/secret-scan.mjs --history` lists what leaked (kind and commit, never the value).
2. Revoking is what makes the leak harmless. Purging history is housekeeping:
   - do it on a **fresh copy** (`git clone --mirror`), with `git filter-repo`;
   - everyone must re-clone afterwards; old forks and cached GitHub pages may still hold the old text, which is why step 1 comes first;
   - never run it on `main` while Railway deploys from it.
3. Run `node scripts/secret-scan.mjs --history` again. It must say "No secrets found."

## Part 11. After launch

`npm run preflight -- --api https://api.homeos.in` weekly; check the Actions tab for red runs; review `admin_access_log`; once a quarter do a restore drill. Update `securityaudit.md` whenever something changes.
