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

## Part 1b. Costs and paying from India (read before you add a card anywhere)

Nothing here is verified against your own bill. Prices and limits change; check each page yourself.

**What can charge you, and what cannot**
- **No card attached, so no bill is possible:** Cloudflare Pages (site), Supabase free plan, Render free plan. Past their limits they slow down or stop; they do not bill.
- **Card attached, so a bill is possible:** Google Cloud Run. It has a monthly free allowance (2 million requests, about 240,000 vCPU-seconds, 450,000 GiB-seconds in Mumbai); beyond that it bills per use. The one-minute sheet copy alone is about 43,000 requests a month, which fits in the allowance, but real traffic is on top and has not been measured.
- Your domain renews yearly at GoDaddy, whatever hosting you use. Gemini and Lemonfox (voice and AI) bill for use past their free limits; Gemini needs billing on for real use (the free tier allows about 20 requests a day per model).

**Guards to set before the first deploy**
1. A **budget alert** at a very low amount (for example Rs 100): Google Cloud, Billing, Budgets & alerts. It sends an email; it does **not** stop spending.
2. `MAX_INSTANCES` is 2 in `deploy/cloudrun/deploy.sh`: Cloud Run never runs more than two copies at once.
3. `MIN_INSTANCES` stays 0 (no copy kept running all day). The first visit after a quiet period is slow.
4. Look at the Billing page once a month for the first three months.
5. If you create a new Google account with a trial credit, do not click Upgrade unless you mean to. I believe a trial account does not charge until upgraded; not verified for India.

**Paying from India (Google Cloud)**
- An Indian billing address is billed in rupees by Google Cloud India, with 18% GST on the invoice; a GSTIN can be added.
- Visa or Mastercard only (no American Express, Diners, Discover). The card must allow international or online recurring payments.
- RBI rules: automatic charges are limited (Rs 5,000 per charge unless extra set-up is done, and extra authentication above Rs 15,000). A larger bill may need a manual payment. If a bill goes unpaid, services can be suspended, so check the Billing page.
- Google may ask for one manual payment before it saves your card.
- There may be an India surcharge on the billing account; the amount was not found.

**Supabase**
- Free plan: 500 MB database, 1 GB files (about a thousand 1 MB photos in the worst case), no backups, a project pauses after 7 idle days (the keep-alive timer prevents that). Pro (about 25 USD a month) adds daily backups and removes the pause; I recommend it once real patients are in. Test that your Indian card works with it before relying on it.

**If you have no card at all: Render free plan (not prepared)**
The server could run on Render's free plan, deployed from the `Dockerfile`. It sleeps when idle (the first request takes about a minute), has 512 MB of memory (I have **not** tested whether the 150 MB repertory fits), and has small bandwidth limits. I have not written or tested a Render config. Say so if you need it.

## Part 2. Put the secrets in Google Secret Manager

Secret Manager is Google's locked cupboard for passwords. The server reads from it at start; the values are never in code or in the image.

1. Create a Google Cloud project, for example `homeos-prod`. Note its id.
2. `gcloud auth login`, then `export PROJECT_ID=homeos-prod`
3. `bash deploy/cloudrun/deploy.sh enable` (switches on the Google services we need)
4. Create each secret **once**, typing the value in your own terminal:
   ```
   printf %s "THE-VALUE" | gcloud secrets create SUPABASE_A_SECRET_KEY --data-file=-
   ```
   Repeat for: `SUPABASE_A_PUBLISHABLE_KEY`, `GOOGLE_SERVICE_ACCOUNT_JSON` (the new key, base64 as in `.env`), `CRON_SECRET` (make a long random one: `openssl rand -hex 24`), `GEMINI_API_KEY`, and optionally `LEMONFOX_API_KEY` (the speech service: by default it writes the words exactly as spoken, and Gemini then fixes the spelling for the doctor's review, Step 195; Groq is no longer used). Voice settings (not secrets, set by `deploy.sh`): `VOICE_TRANSCRIBER` (`lemonfox`, the default: word for word in English letters; `english` for a translated English transcript; `gemini` for English with Doctor/Patient), `LEMONFOX_REGION` (`eu` for Lemonfox's EU servers; empty for its usual ones). Example: `LEMONFOX_REGION=eu bash deploy/cloudrun/deploy.sh deploy`.
   `GEMINI_MODEL` is not a secret: `deploy.sh` sets it (default `gemini-2.5-flash`).
   Use **new** Gemini, Lemonfox and Google keys here, not the old leaked ones (Part 10 revokes the old ones).
5. Let the server read them: in Google Cloud, IAM, give the Cloud Run service account the role **Secret Manager Secret Accessor**. (If `deploy` says it cannot read a secret, this is why.)

## Part 2b. Replace (rotate) a key later

Use this when a Gemini or Lemonfox key changes, or when a key may have been seen by someone else. Do **not** delete the secret: add a new version, deploy, check, then disable the old version. Cloud Run attaches `NAME:latest`, so the next `deploy` picks up the new version.

Never paste a key directly into a command: Cloud Shell saves every command in its history. The `read -s` lines below ask for the value with the screen blank.

1. Open Cloud Shell in the project folder and set the project:
   ```
   gcloud config set project homeos-prod
   ```
2. Look at what exists. This prints names, version numbers and dates, never the values:
   ```
   gcloud secrets list --format='table(name,createTime)'
   gcloud secrets versions list GEMINI_API_KEY --format='table(name,state,createTime)'
   gcloud secrets versions list LEMONFOX_API_KEY --format='table(name,state,createTime)'
   ```
3. Add the new values as new versions. Run **one line at a time** (if you paste several `read` lines together, the first `read` can swallow the next line). Paste the key only when the blank prompt appears:
   ```
   read -rsp 'New Lemonfox key: ' K; printf '%s' "$K" | gcloud secrets versions add LEMONFOX_API_KEY --data-file=-; unset K
   ```
   ```
   read -rsp 'New Gemini key: ' K; printf '%s' "$K" | gcloud secrets versions add GEMINI_API_KEY --data-file=-; unset K
   ```
   `printf '%s'` is on purpose: a trailing newline would become part of the key and break it. If a secret has never been created, use the `gcloud secrets create` line from Part 2 instead.
4. `GEMINI_MODEL` is **not** a secret and needs no change: `deploy.sh` sets `gemini-2.5-flash` unless you pass another value. If an old `GEMINI_MODEL` secret exists, the script ignores it; you may delete that secret if nothing else uses it.
5. Deploy, using the same `PROJECT_ID` and `SUPABASE_URL` as in Part 3. `deploy.sh` attaches `NAME:latest`, so the new versions are used:
   ```
   export PROJECT_ID=homeos-prod
   export SUPABASE_URL=https://YOUR-PROJECT.supabase.co
   bash deploy/cloudrun/deploy.sh deploy
   ```
   If you have not pulled the latest `jkexp` in this Cloud Shell, this deploys the old code. The key change still works; the new voice behaviour does not.
6. Check before removing anything. The app must answer with a new revision and a 15-30 second test recording must come back as English (see Part 6). The status route `/api/ai-voice/status`, opened while signed in as a doctor, shows `geminiKeySet` and `lemonfoxKeySet` as `true`/`false`; it never shows a key.
7. Disable the old versions (use the numbers from step 2; do **not** disable the newest one):
   ```
   gcloud secrets versions disable OLD_NUMBER --secret=GEMINI_API_KEY
   gcloud secrets versions disable OLD_NUMBER --secret=LEMONFOX_API_KEY
   ```
   Disabling is reversible. After a few days of working, destroy them:
   ```
   gcloud secrets versions destroy OLD_NUMBER --secret=GEMINI_API_KEY
   gcloud secrets versions destroy OLD_NUMBER --secret=LEMONFOX_API_KEY
   ```
8. This only removes the old value from Google. It does **not** cancel the key itself. Revoke the old key in the provider's own page:
   - Google AI Studio -> API keys -> delete the old key.
   - Lemonfox dashboard -> API keys -> revoke the old key.
9. If a key was pasted into chat, email or a ticket, make one more fresh key after this works and repeat steps 2-8. Treat the pasted one as public.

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

## Part 3b. Update the server by itself when you push (optional, do it after Part 3 works by hand)

The site updates itself: Cloudflare Pages rebuilds when you push to `jkexp`. The server does not, unless you set this up. `.github/workflows/deploy-server.yml` runs the checks and then runs the same `deploy.sh deploy` you ran by hand. It has **never run**; expect to fix something.

How it logs in to Google without a stored key (Workload Identity Federation): GitHub shows Google a signed proof of "this run is repository X, branch jkexp", and Google accepts only that. Replace `PROJECT_ID`, `PROJECT_NUMBER` (the number, shown on the Google Cloud home page) and `OWNER/REPO`:

```
gcloud iam service-accounts create homeos-deployer
gcloud iam workload-identity-pools create github --location=global
gcloud iam workload-identity-pools providers create-oidc github-provider \
  --location=global --workload-identity-pool=github \
  --issuer-uri="https://token.actions.githubusercontent.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" \
  --attribute-condition="assertion.repository=='OWNER/REPO' && assertion.ref=='refs/heads/jkexp'"
gcloud iam service-accounts add-iam-policy-binding \
  homeos-deployer@PROJECT_ID.iam.gserviceaccount.com \
  --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/PROJECT_NUMBER/locations/global/workloadIdentityPools/github/attribute.repository/OWNER/REPO"
```
Give `homeos-deployer` the roles it needs to deploy from source: Cloud Run Admin, Cloud Build Editor, Artifact Registry Writer, Service Account User, Service Usage Consumer and Storage Object Admin (IAM, Grant access). This list is from memory; if a deploy fails with "permission denied", the message names the missing role. After you change `jkexp` to `main` at cutover, the `attribute.ref` condition must be changed too.

Then in GitHub (Settings, Secrets and variables, Actions, **Variables** tab, these are not secrets): `GCP_PROJECT_ID`, `GCP_WIF_PROVIDER` (`projects/PROJECT_NUMBER/locations/global/workloadIdentityPools/github/providers/github-provider`), `GCP_DEPLOY_SA` (`homeos-deployer@PROJECT_ID.iam.gserviceaccount.com`), `SUPABASE_URL`, and optionally `SITE_ORIGINS`, `MAX_INSTANCES`, `MIN_INSTANCES`.

Two safety switches:
1. Automatic runs happen only when the variable `DEPLOY_ENABLED` is `true`. Until then use Actions, Deploy server, **Run workflow** by hand.
2. Create a GitHub Environment named `production` (Settings, Environments) and add yourself as a **required reviewer**. Every deploy then waits for your click, so a bad push cannot reach your doctors by itself.

Database changes (`supabase/migrations`) are never run by this workflow. Apply them by hand.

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

## Part 4b. "Create my sheet": the sheet in each doctor's own Google Drive

The clinic owner presses **Create my sheet in Google Drive**, Google asks them once to allow HomeoOS, and the server creates a private sheet in their Drive and keeps it filled. HomeoOS asks only for Google's narrowest file permission (`drive.file`): it can open the files it created, nothing else in the Drive. Without the setup below the button does not appear and the robot method (Part 4) is used.

**Step 1. Consent screen** (Google Cloud console). The project must be the one that owns the `HomeoOS sheets` client: **project number 248454507300**, project ID `project-7638c7c7-82ff-41ea-ace` (older notes call it `homeos-prod`). Check the project picker at the top. Edits in any other project have no effect on this flow.

Open **Google Auth Platform** (older name: **OAuth consent screen**) and set:
- **Branding**: App name `HomeoOS`, support email, developer contact. A hostname on Google's screen does not prove the wrong project: Google may display the app name only after brand verification.
- **Audience**: User type **External**.
- **Data Access**: only `.../auth/drive.file` plus the basic `openid` / `email`. Remove `.../auth/spreadsheets` or a broad `.../auth/drive` if present; the app does not ask for them.

**Publishing removes the Testing-only access restriction.** In **Audience**, under Publishing status, click **Publish app**, then **Confirm**, once Google enables that action. Publishing removes Testing's test-user requirement and 7-day refresh-token expiry; it does not guarantee a successful connection or brand approval. `drive.file` is non-sensitive; brand verification is a separate requirement.

Test users are staging only. While the app is in Testing, each tester must be added under **Audience → Test users**. The earlier claim of a September 2026 test-user bug was not verified and should not guide diagnosis. Publishing does not replace the launch work in O-42/O-43 (public pages, brand verification, failed-sync alert, connect/disconnect audit, rotation runbook).

**Current hostname decision (2026-10-25):** use `homeos.tanush-medical.workers.dev` for this setup. The owner has deferred `homeos.in`; do not change Railway, DNS or the `main` branch.

**Public pages (Step 76):** source files are prepared on `jkexp`, but not published yet. Review them through `PUBLIC_PAGES_REVIEW.md`. After the owner approves the wording and these pages are deployed and checked publicly, use:

| Google Branding field | Value after deployment |
| --- | --- |
| Application home page | `https://homeos.tanush-medical.workers.dev/about/` |
| Application privacy policy link | `https://homeos.tanush-medical.workers.dev/privacy-policy/` |
| Application Terms of Service link | `https://homeos.tanush-medical.workers.dev/terms/` |

Keep `tanush-medical.workers.dev` in Authorised domains. The information page explains the app and links both policies without requiring sign-in; the root `/` stays the sign-in entry. Public pages use relative links so a later authorised domain move does not require rewriting their internal navigation.

**Verification remains open:** Google requires the Branding homepage to be on an owned, verified domain. Public pages on `workers.dev` do not prove that requirement is met. If Google blocks this address, record the exact validation and resolve the domain requirement with the owner; do not substitute a nonexistent policy URL or silently move `homeos.in`. References: [Google Branding requirements](https://support.google.com/cloud/answer/15549049?hl=en), [Google Audience settings](https://support.google.com/cloud/answer/15549945?hl=en).

The policy text must be reviewed by the owner. Confirm the operator and privacy contact, actual data practices, and any additional business or grievance contact information required for launch. The prepared pages use Mediaxlab and connectwithhomeos@gmail.com from the existing published HomeoOS policy. Never publish placeholder legal text.

**Step 2. Turn on the Sheets service**: `gcloud services enable sheets.googleapis.com` (or `bash deploy/cloudrun/deploy.sh enable`).

**Step 3. The OAuth client**: APIs and Services, **Credentials**, Create credentials, **OAuth client ID**, type **Web application**, name `HomeoOS sheets`.
- Authorised redirect URI, exactly: `https://homeos-api-248454507300.asia-south1.run.app/api/sheets/google/callback` (your server address + `/api/sheets/google/callback`).
- Copy the **Client ID** and **Client secret** that it shows.

**Step 4. Three secrets** (Cloud Shell; type the values yourself, never in chat):
```
printf %s "PASTE-CLIENT-ID" | gcloud secrets create GOOGLE_OAUTH_CLIENT_ID --data-file=-
printf %s "PASTE-CLIENT-SECRET" | gcloud secrets create GOOGLE_OAUTH_CLIENT_SECRET --data-file=-
openssl rand -base64 32 | tr -d '\n' | gcloud secrets create SHEETS_TOKEN_KEY --data-file=-
```
`SHEETS_TOKEN_KEY` locks the stored Google tokens. Never change or delete it: without it every doctor must press Reconnect. It is not in the backups on purpose.

**Step 5. Redeploy** (Part 3) and, once, `bash deploy/cloudrun/deploy.sh scheduler` (Part 4) so visits are copied every minute.

**Step 6. Test**: on the site, Connect Sheet shows **Create my sheet in Google Drive**. Press it, pick your Google account, Allow. You come back to HomeoOS with "Your sheet is ready". Open the sheet: the doctor tab has 43 headers A–AQ (AR is hidden), plus **Patients**, **Certificates** and **Read me** tabs. Add one test visit; a row appears within about a minute. Press **Check sheet** and **Copy now** once. A connection made while the app was still in Testing can expire after 7 days; after publishing, press Reconnect once and confirm the same sheet is kept. Real Google behavior is still unverified (O-17/O-41).

## Part 5. The site on Cloudflare (test address first)

Cloudflare now steers new projects to its Workers flow, which can also publish a static site. The repo has `wrangler.jsonc` (publishes the `dist` folder, sends unknown addresses to `index.html`). Use the "Continue to Pages" link instead if your dashboard still shows it; the steps below are the Workers version.

1. Cloudflare, Compute, Workers & Pages, Create application, connect GitHub, pick the repo.
2. Project name `homeos`. **Build command** `npm run build`. **Deploy command** `npx wrangler deploy` (leave the preview command as offered).
3. Turn **"Protect with Cloudflare Access" OFF** (it puts a login wall in front of the whole site).
4. Advanced settings, build variables (public values, not secrets): `NODE_VERSION=22`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_API_BASE_URL` = the server address from Part 3 (no slash at the end; leave it out until the server exists).
5. The first build runs on the repo's default branch (`main`). After creating it, open the project, Settings, Builds, Branch control, and set the production branch to **jkexp**, then trigger a new build. (The config file only exists on `jkexp`.)
4. Cloudflare gives you a test address like `https://homeos.<your-account>.workers.dev` (or `homeos-xxxx.pages.dev` on the Pages flow). **Use it for all testing; `homeos.in` is untouched.**
5. Two places must learn the server address, together:
   - `server/securityHeaders.js` (`API_ORIGIN`) and `public/_headers` (the `connect-src` line). Until they match the real address, the browser will refuse to talk to the server. A test (`npm run auth-gate-check`) fails if the two files differ. Ask me to make this edit once you have the address.
   - On Cloud Run, `ALLOWED_ORIGINS` must include the pages.dev address while you test (`SITE_ORIGINS` in `deploy.sh`), then go back to `https://homeos.in,https://www.homeos.in`.
6. Supabase, Authentication, URL Configuration: add the pages.dev address to Redirect URLs while testing.

## Part 6. Test the whole thing on the test address

First owner: `npm run set-pin -- ekramqureshi@gmail.com` (prints a PIN once); anyone who is not a platform admin must enter their one-time PIN after signing in, and you set PINs for new owners in the admin panel (Access PINs tab). Then: sign in with email, sign in with Google, create a patient and a visit, reload, check the photo, connect a Sheet and watch the row appear, open the admin panel as an admin, add a front desk user and sign in as them. Then run `npm run preflight -- --api <server address>` again.

## Part 7. Import the live data

```
npm run import-legacy -- /private/PEACE-export.json --clinic PEACE --dry-run
npm run import-legacy -- /private/PEACE-export.json --clinic PEACE
```
The clinic must exist (its owner signed up first). Compare the counts with the live app. Safe to run twice. Do one clinic at a time.

## Part 8. A real backup and a restore drill

Until a restore has worked, you do not have backups. Do this before anyone uses Wipe on a real clinic. Everything below runs on your own computer with Node 22.23.4 or newer 22.x (`npx -p node@22.23.4 ...`).

**Step 1. Make the key pair, once.**
`node scripts/backup-keygen.mjs ~/homeos-backup-keys`
This writes two files. `backup-public.pem` can only lock backups. `backup-private.pem` unlocks them: copy it to your password manager AND a USB stick, never into this project, GitHub or chat. If you lose it, the backups cannot be read.

**Step 2. Make one backup by hand (works today, no GitHub needed).**
```
set -a; . ./.env; set +a
BACKUP_PUBLIC_KEY="$(cat ~/homeos-backup-keys/backup-public.pem)" npx -p node@22.23.4 node scripts/backup-db.mjs --out ~/homeos-backups
```
It prints counts and a file name only. Copy the `.hosbk` file to a second place (Google Drive, USB). It is encrypted, so the place is not a privacy risk.

**Step 3 (new, recommended). Nightly backup in Google Cloud, outside Supabase.** In Cloud Shell, after a normal `deploy`:
1. Upload `backup-public.pem` (Cloud Shell menu, Upload; the PUBLIC file only, never the private one), then `gcloud secrets create BACKUP_PUBLIC_KEY --data-file=backup-public.pem`.
2. `bash deploy/cloudrun/deploy.sh backup`
This makes a storage bucket in Delhi (`<project>-homeos-backups`, private, never public), a backup identity that may only ADD files (it cannot read, replace or delete them), a Cloud Run job, and a 02:00 India-time schedule. It then runs the first backup and lists the file. Every backup is kept at least 30 days (the bucket refuses to delete younger files) and removed after a year. Cost: a few rupees a month.
To get a backup out (any day, any computer with your Google login): Google Cloud console, Cloud Storage, the bucket, the month folder, Download. Or in Cloud Shell `gcloud storage cp gs://<bucket>/<month>/<file>.hosbk .`. Keep a copy on a USB stick each month as a third place.
Optional, permanent: `gcloud storage buckets update gs://<bucket> --lock-retention-period` makes the 30 days unbreakable even for you. It cannot be undone; do it only after one restore drill works.

**If Supabase is ever hacked, lost or locked (disaster restore):**
1. Do not touch the hacked project. Make a NEW Supabase project (Mumbai).
2. Apply every file in `supabase/migrations/` in number order (SQL editor, paste and run each).
3. On your own computer, with the new project's URL and secret key in a separate env file: `node scripts/restore-backup.mjs <file>.hosbk --private-key ~/homeos-backup-keys/backup-private.pem --dry-run`, read the counts, then run it without `--dry-run`.
4. Switch the app to the new project: new Supabase URL and keys in Cloud Run secrets and in the Cloudflare build settings, then redeploy both. Set Google sign-in in the new project's Auth settings.
5. Everyone signs in again (passwords are never in backups; Google sign-in works as before). Data changed after the backup time is lost; that is at most one day.
6. Rotate every key the old project could have exposed (DEPLOY.md Part 10).

**Step 3b (old route). GitHub every night.** Repository, Settings, Secrets and variables, Actions: add `SUPABASE_A_URL`, `SUPABASE_A_SECRET_KEY` and `BACKUP_PUBLIC_KEY` (the contents of `backup-public.pem`). Then check the Actions tab. GitHub normally lists a "Run workflow" button only for workflows that exist on the default branch, which is `main` (the live app, untouched), so the nightly job probably will not appear or run until cutover (O-19). Until then repeat Step 2 yourself each week, or use the Cloud Scheduler route if you add one.

**Step 4. The restore drill, into a TEST project (never the live one).** Make a second free Supabase project, apply `supabase/migrations/0001` to `0011` to it, and put its URL and secret key into a separate env file. Then:
```
npx -p node@22.23.4 node scripts/restore-backup.mjs ~/homeos-backups/<file>.hosbk --private-key ~/homeos-backup-keys/backup-private.pem --dry-run
```
Read the counts it prints, then run the same line without `--dry-run`. Check in the test project that patients, visits, PIN rows and the suspension list came back, and that someone can sign in with "forgot password" (passwords are not in backups). When that works, tell me and I will mark O-04 and O-24e done.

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
