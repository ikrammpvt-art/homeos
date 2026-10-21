# HomeoOS security audit (branch `jkexp`, new stack)

Last updated: 2026-10-16. Written for the owner, who is learning, so each item says what it is, why it matters and what was done.
This is a living file: update it after every security-relevant change (see `AGENTS.md`).

## 0. Honest scope

**What this audit is.** A code and configuration review done by the AI developer while building the new stack, backed by automated tests that attack the system on purpose (`npm run rls-check`, `npm run auth-gate-check`). It is not an independent penetration test.

**What it covers.** Browser app, the Node server, the Supabase database, login, storage bucket, security headers, secrets in the repository, dependencies, logging.

**What it does not cover yet.**
- The Google Sheets mirror has been tested only against a pretend sheet, not real Google (O-17).
- Hosting (Cloudflare, Cloud Run, chunk 10): nothing is deployed on the new stack. The GitHub workflows and the Dockerfile are written but have not run or built yet.
- WhatsApp: set aside at the owner's request on 2026-10-16. Its open items are listed in section 4 so they are not forgotten.
- Google sign-in and email delivery were never tested (Supabase setup is not done).

**Before real patients use the new stack**, the items marked **Open, must fix before launch** in section 4 must be closed. A real patient list should not be put into any system that has open launch blockers.

## 1. The model in one page (how access is decided)

1. **Who you are** comes only from a Supabase login token. The server asks Supabase "is this token real?" on every API call (cached 30 seconds).
2. **Which clinic and role you have** comes only from the `clinic_members` table. Nothing the browser says about its own clinic or role is believed. A user in several clinics may pick one with `X-Clinic-Code`, but only among clinics they really belong to.
3. **The database enforces it again.** Row level security (RLS) on every table means that even a stolen login or a direct call to the database can only touch the user's own clinic. This is the real wall; the server checks are a second wall.
4. **Platform admins** (you three) are rows in `platform_admins`, which no browser can read or write. They are the only people who can use `/api/admin/*`, the master repertory edits and the master sheet. Being a clinic owner is not enough.
5. **Default deny.** A route nobody listed is open only to owner and doctor; front desk is refused everywhere except the patient and visit tables.

## 2. Controls in place and how each is tested

| Control | Where | Proof |
|---|---|---|
| Login required on every API route except `/api/health` and the signed webhook | `server/authGate.js` | `auth-gate-check`: 20+ routes return 401 with no token, garbage token is 401 |
| Clinic isolation in the database (RLS), no delete policies | `supabase/migrations/0001..0007` | `rls-check` (60 checks now, the first 42 prove this): doctor A cannot read, insert, move or change clinic B rows; cannot join clinic B; cannot rename it |
| Roles: receptionist limited | RLS + trigger (0007) | `rls-check`: front desk reads 0 certificates, 0 audit rows, no WhatsApp writes; can register, create visits, record vitals; **cannot** change case history, prescriptions, notes or fees |
| Spoofing refused | `authGate.js` | `auth-gate-check`: `X-Clinic-Code: PEACE`, `?clinicCode=PEACE`, body `clinicId`, forged role are all ignored |
| Platform-only routes | `repertoryApi.js`, `adminApi.js` | owner/doctor/front desk get 403 on rubric edit, sheet config, `/api/admin/*`; no clinic means 403 on per-clinic routes |
| Activation PIN gate: a non-admin cannot use any clinic data until they enter a one-time 6-digit PIN set by an admin (new owners) or their clinic owner (staff) | `0010_activation_pins.sql` (`is_activated()` inside `is_member`, `is_clinical`, `member_role`, `create_clinic`), `server/accessPins.js`, `authGate.js` | `rls-check` 60/60 and `auth-gate-check` 140/140: a member without a PIN reads 0 patients/visits/clinic rows and cannot insert, upload or create a clinic; the PIN table and functions are closed to browsers; 5 wrong tries lock (also when 20 guesses arrive at once); an email with no PIN gets identical answers; PIN stored only as a salted scrypt hash and erased after use; admin PIN changes are logged without the PIN; admins are exempt |
| Admin patient finder returns only name, PRN, phone, clinic, doctors | `adminApi.js` | test checks the exact field list; **every search is written to `admin_access_log`** (kind, clinic, result count; never the text typed); if the log cannot be written, no results are returned |
| Search text cannot change the database query | `adminApi.js` `cleanSearch` | test sends `x*,or=(id.neq.0)`; returns nothing, breaks nothing |
| Staff accounts: owner only, always the owner's own clinic, cannot remove an owner, rollback if the membership insert fails | `staffAdmin.js` | `auth-gate-check` staff section |
| Rate limits per user per minute (AI 20, admin finder 60, staff writes 20, general 600) and 30 bad tokens per address per minute | `authGate.js` | `auth-gate-check` (blocks the 21st call; 35 bad tokens end in 429) |
| Forwarding headers (`X-Forwarded-For`) ignored unless `TRUST_PROXY=1` | `authGate.js` `clientIp` | `auth-gate-check` |
| Webhook signature (HMAC SHA-256), fails closed when `WHATSAPP_APP_SECRET` is not set | `verifyMetaSignature` | `auth-gate-check` |
| CORS limited to `ALLOWED_ORIGINS` (default homeos.in) | `allowedOrigin` | `auth-gate-check` |
| Security headers on every page and file: CSP (no inline scripts, no framing, no plugins, only Supabase and Google Fonts as outside sources), HSTS, `nosniff`, `X-Frame-Options: DENY`, Permissions-Policy, COOP | `server/securityHeaders.js`, `public/_headers` (Cloudflare) | `auth-gate-check` compares the two copies and checks the CSP; production build opened in a real browser with the CSP on: sign-in and data loading work, no violations |
| Photos: private bucket, per-clinic folder, JPEG only, 1 MB max, temporary signed links | migrations 0001, 0007 | `rls-check`: other clinic refused, plain public link refused, 1.5 MB file refused, HTML file refused |
| Numbering cannot be raced or repeated | triggers 0002, 0005 | `rls-check`: 20 parallel inserts give 20 distinct PRNs; duplicate PRN refused; automatic PRN follows a supplied one |
| Audit log of data changes is insert-only and stores changed field names, not values | trigger `write_audit` | `rls-check`: clinic sees only its own audit rows |
| No secret in the browser bundle | build | the real secret key and database URL are absent from `dist/` (checked by searching for the values) |
| Dependencies | `npm audit --omit=dev` | 0 known vulnerabilities (2026-10-16) |
| Google Sheets mirror cannot cross clinics | `clinic_sheets` (server-only table, one sheet per clinic via `unique`), 0008 | `auth-gate-check`: owner cannot link the master sheet, cannot write a sheet link or edit clinic settings from the browser, front desk cannot connect or resync |
| Sheet writes never delete and never use formulas | `sheetsMirror.js` (no delete method; RAW mode) | `sheets-sync-check` 35 checks against a pretend sheet: exact PRN + visit number only, same-name-different-PRN row untouched, duplicates left alone, rate-limit back-off, edit-during-sync, two workers never share a visit |
| Cron route needs a secret | `/api/cron/sheets-sync`, `CRON_SECRET` (16+ characters), constant-time compare, refuses all when unset | `auth-gate-check`: no secret, wrong secret, GET, user token, secret unset are all 401 |
| Encrypted, restore-tested backups | `scripts/backup-lib.mjs`: RSA public key locks a random AES-256-GCM key; compressed; includes tables, sign-in users (no passwords) and photos | `backup-restore-check` 20/20: a fake clinic is backed up, deleted completely (rows, photo, sign-in user), restored with the same ids, PRNs, visit numbers, photo bytes; wrong key, changed file and random file are refused; the file holds no readable patient text; restoring twice adds nothing |
| Secrets cannot be committed unnoticed | `scripts/secret-scan.mjs` (current files on every push; `--history` for past commits). `.gitignore` and `.dockerignore` cover `.env`, `*.pem`, `*.hosbk`, `backups/` | Passes on the current tree; the history scan found the old keys (O-01) |
| Automatic checks | `.github/workflows/ci.yml`, `dependabot.yml` (weekly npm and Actions updates) | Written, validated as YAML; not yet run on GitHub |
| Database kept awake | `heartbeat()` function (0009) + `keepalive.yml` | Function answers over the public API (HTTP 200); workflow not yet run |
| Go-live check that checks itself | `scripts/preflight.mjs` (`npm run preflight`, after deploy `-- --api <address>`): reads the live login settings, tables, admins, Google key, secret scan incl. history, and on a deployed server tests 401 without login, CORS for homeos.in only, cron route refused without secret | Ran against the real project: correctly reports the five open blockers; deployed-server checks not run yet |
| Site and server on different addresses, still locked down | `VITE_API_BASE_URL` (frontend), CORS allow-list (`ALLOWED_ORIGINS`), CSP `connect-src` names the server address (`API_ORIGIN`) | `auth-gate-check` compares `server/securityHeaders.js` with `public/_headers`; build with a custom base URL verified to put it into the bundle |
| Second scheduler | `deploy/cloudflare-worker` (Cloudflare Worker cron) next to Cloud Scheduler | `worker-check` 7/7 with a pretend network; never deployed |
| Old unsafe features removed | chunks 5, 6 | typed master keys, PIN 1234, default `<name>123` passwords, home-made token minting, open clinic-takeover routes, WhatsApp simulator, boot-time database purge in `prodServer.js` are gone |

## 3. Findings fixed (what was wrong, what changed)

| ID | Severity | Problem | Fix | Chunk |
|---|---|---|---|---|
| S-01 | Critical | Secrets written in code | Moved to environment variables, `server/env.js` has no defaults | 2 |
| S-02 | Critical | No login check on API routes; clinic and role taken from what the browser sent | Auth gate (`authGate.js`) | 5 |
| S-03 | Critical | Anyone could mint a valid token (`/api/auth/token`); master keys, PIN 1234, default passwords | Deleted; Supabase Auth only | 5, 6 |
| S-04 | Critical | Open takeover routes (`clinics/register`, `update-staff`, `update-sheet`, listing all clinics) | Deleted | 5 |
| S-05 | High | WhatsApp webhook unsigned | HMAC check, fail closed | 5 |
| S-06 | High | CORS `*` | Allow-list | 5 |
| S-07 | High | Clinic code from the browser used as a file path (path traversal) | Routes using it deleted; clinic now comes from the database | 5 |
| S-08 | High | Patient data only in browsers (loss, no isolation) | Per-row Supabase storage with RLS | 7 |
| S-09 | High | Fake AI case: a ready-written case about a real person returned when a transcript contained certain Hindi words | Removed; the app now says the analysis failed and adds nothing | 7 |
| S-10 | Medium | No rate limits (AI calls cost money; bad tokens each cost a Supabase call) | Rate limiter | 8-sec |
| S-11 | Medium | No security headers or CSP on pages | `securityHeaders.js`, `_headers` | 8-sec |
| S-12 | Medium | Admin lookups of patients left no trace | `admin_access_log` | 8-sec |
| S-13 | Medium | Front desk login could rewrite doctor's notes and prescriptions through the API | Database trigger (0007) | 8-sec |
| S-14 | Medium | Photo bucket accepted any file type and size | JPEG only, 1 MB (0007) | 8-sec |
| S-15 | Low | Unused third-party script (Google sign-in script) loaded on every page; inline font trick would break the CSP | Removed | 8-sec |
| S-16 | Low | A boot-time job in `prodServer.js` deleted rows from a database on every start | Removed | 8-sec |
| S-17 | Low | Static file server had no explicit "stay inside dist/" check | Added | 8-sec |
| S-19 | High | A clinic owner could edit any column of their clinic row, including a settings field a sheet link could have lived in, pointing their patients' rows at someone else's sheet | Owners may now edit only the clinic name; sheet links live in a server-only table, one sheet per clinic | 8 |
| S-20 | High | Sheet sync deleted rows on fuzzy name match (could erase a real patient's row) and the master sheet id and owner emails were hard-coded | New worker matches only on exact PRN + visit number and has no delete method; master sheet id comes from `MASTER_SPREADSHEET_ID` and only a platform admin can link it; old `googleSheetsService.js` deleted | 8 |
| S-21 | Medium | Text typed by a patient (for example `=HYPERLINK(...)`) could run as a formula in the Sheet | Written in RAW mode, so everything stays plain text (also keeps PRN `0042` as text) | 8 |
| S-22 | Low | Sheet sync ran from the browser (any signed-in browser could push rows) | Browser no longer sends sheet events; the server copies from the database | 8 |
| S-18 | Low | `.dockerignore` did not exclude patient/tenant JSON files, so they could be baked into a container image | Added | 8-sec |
| S-23 | Medium | Anyone who signed in with Google or email could create a clinic and use the product with no approval from you | Activation PIN gate (migration 0010): the database refuses clinic data and clinic creation until the person enters the PIN an admin set; the old unauthenticated `1234` PIN idea stays deleted | 10-pin |
| S-24 | Low | The app decided "this person is a platform admin" when `/api/admin/me` merely answered 200. On a static host with no server behind it (the first Cloudflare test site), every address answers 200 with the home page, so every signed-in user saw the admin screens (no data, because there is no server, and the server still checks every call) | The app now needs the server's JSON `{success:true, admin:true}`; the real gate was always the server | 10-pin |

| S-25 | Medium | Caller address for rate limits could be forged: the code trusted `CF-Connecting-IP` and the FIRST `X-Forwarded-For` entry, both typed by the caller. Our Cloud Run address is reachable without Cloudflare, so a flood of bad tokens or PIN guesses could rotate fake addresses and dodge the per-address limit | `clientIp` now takes the LAST `X-Forwarded-For` entry (added by Google's front end) and ignores `CF-Connecting-IP`; new tests | 10-sec |
| S-26 | Medium | The server would have run as Google's default account with project-wide roles (secret reader, Cloud Build builder, image writer). A break-in to the running server could then have built and pushed its own code in the project | `deploy.sh iam` makes a separate run account `homeos-run` with no project roles; `deploy` lets it read only the named secrets and runs the service as it. The default account keeps only build roles and cannot read secrets | 10-sec |
| S-27 | Low | API answers had no `Cache-Control` and no HSTS; the WhatsApp webhook wrote the first 300 characters of each incoming event (patient phone numbers, message text) to the logs | API answers now send `Cache-Control: no-store` and HSTS; the webhook logs only "received a signed event" | 10-sec |

| S-28 | Medium | Admin tasks that were done by script or SQL only (add/remove admin, revoke a PIN, cut off a person) had no controls and no trace | Admin panel: Admins tab (add needs an existing account with a confirmed email; cannot remove yourself or the last admin), Access PINs (Check without revealing, Revoke an unused PIN), People (Suspend = delete activation + ban sign-in). Every change is written to `admin_access_log` FIRST; if the log fails nothing changes. Admin-only, rate-limited, removed admins and suspended people lose access at once (cache cleared) | 11 |
| S-29 | Medium | A removed admin could keep using admin routes for up to 30 s on a Cloud Run copy that had cached them (the cache is per copy; `forgetUser` only cleared the copy that handled the removal) | Admin and staff routes skip the 30-second memory and look the person up fresh every time. Test removes the admin directly in the database and checks the next call is refused (verified to FAIL with the fix switched off) | 11-review |
| S-30 | Medium | PINs typed by an admin or owner could be 000000, 123456 etc. (the first guesses an attacker tries in the 5 allowed tries) | Easy PINs (all one digit, simple runs and a short list) are refused when typed; made-up PINs never land on them | 11-review |
| S-31 | Medium | A clinic owner could issue a PIN to a staff member an admin had suspended; after unsuspending, that PIN would let them straight back in | Owners get 409 for a suspended person; no PIN row is created | 11-review |
| S-32 | Low | Admin management: self-removal compared email text instead of account id; refused attempts (no account, not admin, last admin, suspend an admin...) left no trace; "added by" showed the newest add instead of the first | Compared by account id; refused attempts are logged (`admin_manage_denied`, with the reason); first add is shown | 11-review |

("8-sec" = the security pass done on 2026-10-16 alongside chunk 8 preparation. "10-sec" = the pre-deploy review on 2026-10-21; "11-review" = the independent review of the admin code, same day.)

## 4. Open items

Severity is a judgement of harm if exploited. "Launch blocker" means: do not put real patients in the new stack until closed.

| ID | Severity | Item | What to do | Who | When |
|---|---|---|---|---|---|
| O-01 | **High, launch blocker** | The old API keys are still inside the git history and still valid. `node scripts/secret-scan.mjs --history` (values hidden) found a **Groq key** and a **Google service-account private key** in 52 past commits each. The scanner only knows some key shapes, so also assume the Gemini key, the WhatsApp token and the old Supabase keys leaked | Revoke and re-issue every one when Railway is retired, then purge the history (git filter-repo). Re-run the history scan afterwards: it must say none | Owner + AI | Chunk 10 |
| O-02 | **High, launch blocker** | Admin accounts have no second factor | Turn on 2-step verification on the three Gmail accounts; in Supabase turn on MFA and require it for admins (planned: enforce in the server for `platform_admins`) | Owner | Before launch |
| O-03 | **High, launch blocker** | Supabase Auth settings not done: email confirmation, SMTP, password rules, redirect URLs | Dashboard: enable Email and Google, "Confirm email" ON for production, set a real SMTP sender, minimum password 10, add only `https://homeos.in` (and localhost while testing) as redirect URLs | Owner | Before launch |
| O-04 | **High, launch blocker** | Backups: the tool is built and restore-tested (section 2), but nothing runs yet | Owner: make the key pair offline (`node scripts/backup-keygen.mjs ~/homeos-backup-keys`), add the GitHub secrets (`SUPABASE_A_URL`, `SUPABASE_A_SECRET_KEY`, `BACKUP_PUBLIC_KEY`), run the Nightly backup once by hand, keep a copy of the file somewhere else, then do a restore drill into a test project | Owner + AI | Before launch |
| O-05 | Medium | Patient phone numbers and message text appear in the WhatsApp server logs (`whatsappCloudService.js`) | Remove from logs when WhatsApp work resumes (set aside at the owner's request, **do not forget**). The Sheets code no longer logs names | AI | When WhatsApp resumes |
| O-06 | Medium | A clinic's Google Sheet holds patient names, phones and clinical text. Access is whatever the owner shares in Google | Tell owners to share the sheet with only the people who should see it. Rotate the service-account key at chunk 10 (the old one is in git history) | Owner | Chunk 10 |
| O-17 | Medium | The Sheets mirror has only been run against a pretend sheet, never real Google | Test with one real sheet and the real service account after `GOOGLE_SERVICE_ACCOUNT_JSON` is set | Owner + AI | Before launch |
| O-07 | Medium | Container: runs as a normal user (`USER node`). First real build on Google Cloud Build succeeded on 2026-10-21 (revision 00001, `/api/health` ok). No image vulnerability scan yet; base image tag `node:22-bookworm-slim` is not pinned to an exact version | Turn on Artifact Registry scanning; pin the base image | AI | After site is connected |
| O-08 | Medium | `WHATSAPP_APP_SECRET` not set: webhook rejects everything (safe, but WhatsApp inbound is off) | Owner adds it to `.env` and Cloud Run when WhatsApp resumes | Owner | Later |
| O-09 | Medium | Automatic checks on every push are written (`.github/workflows/ci.yml`: build, `npm audit`, secret scan, and the four database test suites) but have not run on GitHub yet. The database tests only run when `SUPABASE_TEST_*` secrets point at a separate TEST project | Push, watch the first run; create the test project | Owner + AI | Chunk 9/10 |
| O-10 | Low | Front desk can read doctors' clinical notes (read access to visits is by clinic membership) | Decision for the owner: if front desk should not read case history, move clinical JSON to a doctor-only table or a view | Owner decides | Optional |
| O-11 | Low | Platform admins can see patient names and phones (logged, but visible) | Accepted by the owner on 2026-10-16 (find only, no medical record). Review the `admin_access_log` regularly | Owner | Ongoing |
| O-12 | Low | Login token is kept in the browser's `localStorage` (standard for supabase-js). If a script ever ran on the page it could read it | The CSP blocks injected scripts; no inline scripts; keep dependencies few. Cookie-based sessions are an option later | AI | Review at chunk 10 |
| O-13 | Low | Rate-limit counters live in memory of each server copy | Fine as a safety net; add Cloudflare rate-limit rules at the edge | AI | Chunk 10 |
| O-14 | Low | Patient and tenant JSON files exist on the local disk (untracked by git) | Delete them after the live data is imported and verified | Owner | After import |
| O-15 | Low | Old server files still write patient data to disk (`clinicDataService.js`, `auditService.js`, `supabaseClient.js`); only WhatsApp still uses them | Delete when WhatsApp moves to the database | AI | When WhatsApp resumes / chunk 10 |
| O-16 | Info | Supabase free plan: no leaked-password check, projects pause after 7 idle days | Keep-alive job (chunk 9); consider Pro before launch | Owner | Before launch |
| O-18 | Medium | Passwords cannot be saved in a backup. After a restore people must use "forgot password" or Google | Tell doctors and staff; consider adding a full `pg_dump` of the `auth` schema in the nightly job later | AI | Optional |
| O-19 | Medium | GitHub runs scheduled workflows (nightly backup, keep-alive, sheet copy) only from the repository's default branch, which is `main` (the live Railway app, never touched). They do not run on a schedule until `jkexp` becomes the default branch at cutover | Until then run the backup by hand (Actions tab, Run workflow). At cutover a second scheduler (Cloudflare Worker, Cloud Scheduler) takes over so one failure cannot stop all of them | AI | Chunk 10 |
| O-20 | Low | Backups are stored as GitHub Actions files for 90 days. If the GitHub account is lost, so are they. They are encrypted, so the copy location is not a privacy risk | Also save a copy elsewhere (Google Drive, another computer) every week | Owner | Weekly |
| O-21 | Medium | Deploy files (`deploy/cloudrun/deploy.sh`, `wrangler.toml`, `DEPLOY.md`) and the Dockerfile are untested: commands come from documentation knowledge, not from a real run | Run Part by Part with the owner; fix what errors; update the guide | AI + Owner | Chunk 10 |
| O-22 | Medium | The CSP names `https://api.homeos.in`. If the server is first deployed at another address (for example a `run.app` address), the browser will refuse to talk to it until `API_ORIGIN` and `public/_headers` are changed together | Change both after the first deploy (a test keeps them identical); avoid wildcards like `*.run.app` because they would allow anyone's Cloud Run service | AI | Chunk 10 |
| O-23 | Medium | `.github/workflows/deploy-server.yml` (never run) gives GitHub a way to deploy to Cloud Run. Risks: the Google login trusts the repository and branch named in the Workload Identity condition (a wrong or missing condition would let other repos deploy); the actions are pinned by version tag, not by commit hash, so a hijacked tag would run in the deploy job; a bad push could reach doctors automatically | Set the `attribute-condition` to this repository and `refs/heads/jkexp` (DEPLOY.md Part 3b); keep `DEPLOY_ENABLED` off until the manual deploy works; require yourself as reviewer on the `production` Environment; later pin the three Google actions and `actions/*` to commit hashes (Dependabot can keep them current); change the branch in the condition at cutover | AI + Owner | Chunk 10 |
| O-24 | Medium | Activation PIN: (a) 6 digits is guessable only through the server lockout, so the lockout must stay (5 tries, counted in the database before comparing); (b) the admin or owner who sets a PIN knows it, and a generated PIN is shown once in the browser; (c) the PIN is tied to the exact email: an alias or a different Google address will not match; (d) the `is_activated()` check runs inside every clinic rule, so a mistake there locks everyone out; (e) restoring a full backup that includes `access_pins` has not been tested end to end (the one-clinic restore test leaves it out); (f) PIN entry is once per person, not per login | Keep the lockout; tell people to share PINs in person; enter the exact sign-in email; run both suites before any change to the helper functions; run a full-backup restore drill into the test project (DEPLOY.md Part 8); decide later whether a PIN per login is wanted | AI + Owner | Before launch |
| O-25 | Medium | The Cloud Scheduler job stores `CRON_SECRET` in its headers. Anyone with access to the Google Cloud project (owner, editors, viewers of Scheduler) can read it. It only starts a Sheets copy, but it is a password | Keep project access to you alone; never add people as Editor. Later: let the scheduler prove itself with a Google-signed token instead and make the route check that | Owner / AI | Before launch |
| O-26 | ~~Medium~~ Closed | ~~Forged-address check on the live server~~ Verified 2026-10-21 on the real Cloud Run: 36 bad logins, each with a different forged `X-Forwarded-For` and `CF-Connecting-IP`; the first 30 got 401 and the rest 429, so the limit follows the real caller, not the forged headers | Re-run if the API is ever put behind Cloudflare (see O-31) | AI | Done |
| O-27 | Medium | Other WhatsApp lines still log phone numbers and message text (`whatsappCloudService.js`, e.g. the "No WHATSAPP_ACCESS_TOKEN" line). Only the webhook-body log was removed (S-27). Cloud Logging would keep them | Clean the rest when WhatsApp resumes (see O-05). Until then leave WhatsApp unconfigured on Cloud Run | AI | When WhatsApp resumes |
| O-28 | Info | No Cloud Armor / edge firewall in front of the API; the only brake on a flood is `--max-instances` (2) plus the in-memory limits | Accepted for launch size. The budget alert is the second brake. Revisit at real traffic | Owner | Later |

| O-29 | Medium | A hacked admin account can now add more admins from the panel (the log records it, it does not prevent it). Admin accounts still have no second factor (O-02) | 2-step verification on every admin Gmail BEFORE adding more admins; read the admin log (`select created_at, admin_email, action, detail from admin_access_log order by id desc limit 50;`). Later: enforce MFA for admins in the server, optional second-admin approval | Owner / AI | Before launch |
| O-30 | Low | Suspend = delete the person's activation (immediate, database level) + Supabase ban. Verified 2026-10-21 with a real session: after suspend the old login is not activated, cannot add a patient, the server answers 401 (Supabase refuses a banned user's token) and the login cannot refresh. A suspended clinic owner stays owner on paper; unsuspending needs a new PIN | Test suspend once on a real second account | AI + owner | At first real use |

| O-31 | Medium | The caller address for rate limits is the LAST `X-Forwarded-For` entry (the one Google adds). If the API is ever put behind Cloudflare's proxy (for example `api.homeos.in` proxied), that entry becomes Cloudflare's address and every user shares one limit bucket (activation 30/min, bad logins 30/min) | Before the domain move: either keep the API on its Cloud Run address / DNS-only, or change `clientIp` to read the address Cloudflare adds and only trust it when the request really came from Cloudflare. Re-run the O-26 test after any change | AI | Before cutover |
| O-32 | Low | `access_pin_success` (migration 0010) does not re-check that the PIN row is unchanged when it marks someone activated. If an admin revokes or replaces a PIN in the ~50 ms between the server comparing it and marking success, the old PIN still activates | New migration 0011: add `and pin_hash is not null and locked_at is null` to the update; never edit 0010 | AI + owner applies | Before launch (small) |
| O-33 | Low (scale) | Lists ask for up to 3000 members / 1000 clinics / 500 PINs, but Supabase may cap one answer at 1000 rows (not confirmed). Past that, the People list, PIN labels and clinic lookups would be silently incomplete. `findUserByEmail` stops at 10,000 accounts and returns an error | Fine at launch size. Page the lists when a project nears ~800 accounts or clinics | AI | At scale |
| O-34 | Medium | A hacked admin can add admins and remove the others (not themselves). The log records it but does not prevent it. Bulk reads (People, PIN list, Admins list) are not logged, only patient searches are. Recovery exists: `npm run seed-admins` from the owner's laptop with the secret key | 2-step verification on every admin Gmail (O-02) is the real protection; read the log weekly; later: second-admin approval and read logging | Owner / AI | Before launch |
| O-35 | Info | `auth-gate-check` failed once (169/170) when run at the same moment as 36 live bad-login probes from the same machine; it passed 6 times in a row after and the failing line was not captured. Probably a shared Supabase sign-in rate limit | Do not run tests and live load probes at the same time; if it fails again, capture the FAIL line | AI | Watch |

## 5. Owner checklist (nothing here needs code)

1. Supabase, Authentication: turn on Email and Google; "Confirm email" on; SMTP; minimum password length 10; Site URL `https://homeos.in`; extra redirect `http://localhost:3000` only while testing.
2. 2-step verification on `penguin123ai@gmail.com`, `ikrammpvt@gmail.com`, `ekramqureshi@gmail.com`.
3. First owner: `npm run set-pin -- ekramqureshi@gmail.com` (prints a PIN once), sign in with Google, enter the PIN, create the PEACE clinic. The other two admins sign in once with Google (they stop at the PIN screen, which is fine), then `npm run seed-admins -- <the three emails>` (loads `.env` first). Admins never need a PIN. After that, give each new clinic owner a PIN in the admin panel (Access PINs tab).
4. Keep the Supabase account itself on a strong password and 2-step verification: whoever owns it can re-add or remove platform admins.
5. Never paste keys or patient data into chat. Put them in `.env` (local) or the host's secret settings.
6. Delete `data/*.json` patient files and old exports once the import is verified.
7. Look at the admin access log now and then: `select created_at, admin_email, detail from admin_access_log order by id desc limit 50;`

## 6. How to re-run the evidence

```bash
set -a; . ./.env; set +a
npx -p node@22 npm run rls-check          # database wall: 42 checks
npx -p node@22 npm run auth-gate-check    # server wall, rate limits, headers, PIN gate, admin management, sheet rules: 177 checks
npx -p node@22 npm run sheets-sync-check  # Google Sheets mirror against a pretend sheet: 35 checks
npx -p node@22 npm run backup-restore-check  # backup, delete, restore: 20 checks
npm run secret-scan                       # passwords or keys in git (add -- --history for past commits)
npx -p node@22 npm run build              # must have zero errors
npm audit --omit=dev                      # dependency problems
```

Both test scripts create fake users and clinics (`@rls-check.invalid`, `@auth-gate.invalid`) and delete them at the end.

## 7. Change log of this file

- 2026-10-16: first version. Fixed S-10 to S-18; wrote the open-items list.
- 2026-10-16: chunk 10 preparation (nothing deployed): preflight, DEPLOY.md, Cloud Run script, Cloudflare Worker, API base URL, CSP names the API address. Added O-21, O-22.
- 2026-10-16: chunk 9 (backups, CI, keep-alive, non-root Dockerfile). Backup tool restore-tested; O-01 now has evidence from the history scan; added O-18 to O-20.
- 2026-10-16: chunk 8 (Google Sheets mirror). Fixed S-19 to S-22; closed the old O-06 (fuzzy-match deletes), added O-17.
- 2026-10-17: re-ran all checks, no code change: `rls-check` 42/42, `auth-gate-check` 105/105, `sheets-sync-check` 35/35, `backup-restore-check` 20/20, `worker-check` 7/7, `secret-scan` clean (current files). `preflight`: 5 FAIL (CRON_SECRET unset, Google sign-in off, admins not seeded, GOOGLE_SERVICE_ACCOUNT_JSON unset (O-17), old keys in history (O-01)). Still open, unchanged.
- 2026-10-17: browser check of the receptionist role (fake accounts, since deleted): no WhatsApp/Staff/Admin/Sheet buttons, and `/api/staff`, `/api/whatsapp/config`, `/api/admin/me`, `/api/sheets/status` all 403. No code change.
- 2026-10-18: added the Cloud Run deploy workflow (key-less Google login, manual approval, off until enabled) and a hard `MAX_INSTANCES` ceiling in `deploy.sh`. Added O-23. Nothing deployed.
- 2026-10-19: activation PIN gate (migration 0010, server, app, admin panel, tests). Added S-23 and O-24. `rls-check` 60/60, `auth-gate-check` 140/140, `sheets-sync-check` 35/35, `backup-restore-check` 20/20, `worker-check` 7/7. Backups now include `access_pins`.
- 2026-10-19: S-24 (admin screens shown on a static host without a server). Admin flag in the app now requires the server's JSON answer.
- 2026-10-21: pre-deploy review of the Cloud Run path (`deploy.sh`, Dockerfile, `authGate.js`, `repertoryApi.js`, `prodServer.js`). Fixed S-25 to S-27; added O-25 to O-28. `auth-gate-check` 141/141, build clean, `secret-scan` clean, `npm audit --omit=dev` 0 vulnerabilities. Not run this time: the other three database suites (no change touched them). Not verified: anything on the real Cloud Run (nothing deployed yet), the `deploy.sh` changes (syntax-checked only with `bash -n`).
- 2026-10-21 (later): first real deploy to Cloud Run. Live checks: `/api/health` 200; `/api/stats` and `/api/cron/sheets-sync` (no/wrong password) 401; `no-store` and HSTS headers present. Updated O-07. Not run: signed-in test against the live server, O-26 forged-address test.
- 2026-10-21 (later): admin management in the panel (S-28, O-29, O-30). `auth-gate-check` 167/167, build and type-check clean, browser-tested locally with a throwaway admin (Admins tab, PIN set/check/revoke); the temporary admin rights were removed. Not run: the other suites (nothing they cover changed), the suspend button in a browser (covered by API tests), anything on the live server (not redeployed yet).
- 2026-10-21 (later): suspend recheck and sweep. Fixed: email lookup that gave up after 3,000 accounts (now an error, up to 10,000), a race where two admins could remove each other (removed admin restored), admins shown as suspendable. Suspended person's OLD session verified cut off (database not activated, insert refused, server 401, refresh fails). All five suites pass (60/170/35/20/7), build, `npm audit` 0, secret scan clean. Not verified: live server (not redeployed).
- 2026-10-21 (later): independent read-only review of the admin code by a fresh reviewer, plus live probes. Fixed S-29 to S-32, added O-31 to O-35, closed O-26 (verified live). Reviewer's 'no email-confirmation check on the PIN path' finding is a Supabase setting, not code (with confirmation off, accounts are auto-confirmed, so a code check would stop nothing; preflight shows it ON). All five suites pass (60/177/35/20/7), build, type-check, `npm audit` 0, secret scan clean. Live (Cloud Run revision still without the admin routes): every admin/staff/activate route 401 without a login, cron 401 with a wrong password, webhook 403 unsigned/unverified, CORS only for the site, headers present, path tricks reach nothing.
