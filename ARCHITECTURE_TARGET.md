# HomeoOS: Complete Architecture (Target State)

> One document that defines every component, every data flow and the migration path from what runs today to the target design.
> Built from: `ARCHITECTURE_VISUAL.md`, `DB_PLAN.md`, `AUDIT_REPORT.md`, `SECURITY_REVIEW.md`, `SUPABASE_CHECK.md`, `PROGRESS.md` (this folder) and the repo files `ARCHITECTURE.md`, `STRUCTURE.md`, `README.md`, `AGENTS.md`.
> Facts about the repo were checked against the code on 2026-10-13. Cost and capacity numbers are estimates copied from the plan docs, not measurements.

**In one line:** Cloudflare **shows** the app, Supabase **remembers and protects** the data, Cloud Run **does the work** that needs secrets or heavy lifting, and GitHub **builds, tests, deploys and backs up**.

---

## 1. What HomeoOS is, and who uses it

A web-based electronic medical record (EMR) for classical homeopathy clinics in India: patient registration, OPD queue, case paper, a 178k-rubric repertory, AI voice case taking in Hindi and English, WhatsApp follow-ups, certificates, and a Google Sheets mirror. Live at homeos.in.

| User | Does what | Can't do |
|---|---|---|
| **Owner** | Everything a doctor does, plus manages the clinic and staff accounts | |
| **Doctor** | Case taking, prescriptions, repertory, AI voice, WhatsApp desk, certificates | See any other clinic's data |
| **Receptionist** | Registers patients, runs the OPD queue | Open the repertory or the audio recordings |
| **Patient** | Replies on WhatsApp; never logs in | |

**Rule for where things go:** what the user *sees* comes from Cloudflare; what must be *remembered* lives in Supabase; what needs *secrets or heavy work* runs on Cloud Run.

---

## 2. Current state vs target state

| Area | Today (as read in the code) | Target |
|---|---|---|
| Hosting | One Node server on Railway serves the site and the API | Site on Cloudflare Pages, API on Cloud Run (Mumbai) |
| Patient data | JSON files in `data/tenants/` on Railway's disk, plus browser localStorage, plus the Google Sheet. The Supabase tables were never created in production (`SUPABASE_CHECK.md`) | Supabase Postgres (Mumbai) is the only source of truth |
| Login | Home-made: optional token, `/api/auth/token` signs a token for anyone, master keys, PIN `1234`, plaintext passwords | Supabase Auth (Google, email OTP, password) |
| Clinic isolation | Trusts `clinicCode` sent by the client | Row-level security (RLS) in the database, driven by the login token |
| Writes | The whole clinic dataset is POSTed after a 1.5 s debounce, last writer wins | Per-row writes with optimistic updates and an unsaved-changes queue |
| Numbering | Client-side `max+1` for PRN and OPD numbers | Database trigger with a per-clinic lock |
| Google Sheets | In-memory queue; fuzzy-name matching that can delete rows | Background worker, exact PRN + visit number keys, never deletes |
| Photos | Base64 inside patient records / browser storage | Private Storage bucket with signed links |
| Backups | None server-side | Weekly full dump plus daily changes, encrypted, on Google Drive, with a weekly restore test (section 9.8) |
| Secrets | Committed in git (Google key, Groq, Gemini, JWT fallback) | Secret Manager / env only, all rotated |
| Tests | None | CI with an RLS leak test on every push |
| Supabase accounts | One project (Tokyo) | A control project for logins plus several patient "cells" across several free accounts, acting as one database (section 9) |

The live Supabase project (Tokyo, `gprrjwzfdydhwleqwfyc`) has no tables, so the "RLS `USING (true)` makes the database public" risk in `server/supabaseSchema.sql` is not live today. It becomes live the moment that file is applied, so it must never be applied as written.

---

## 3. System diagram

```
                      USERS (India): Doctor · Receptionist · Patient (WhatsApp)
                                     any browser / phone
                                              │ HTTPS
          ┌───────────────────────────────────┼───────────────────────────────────┐
          ▼                                   ▼                                   ▼
┌───────────────────┐             ┌───────────────────────┐            ┌───────────────────────┐
│ 1 CLOUDFLARE PAGES│             │ 2 SUPABASE (Mumbai)   │            │ 3 CLOUD RUN (Mumbai)  │
│ React app (dist/) │             │ Postgres + RLS        │            │ Node API (server/)    │
│ CDN, DDoS shield  │             │ Auth · Storage        │◄───────────│ repertory (SQLite)    │
│                   │             │ Realtime              │ secret key │ AI voice · WhatsApp   │
│                   │             │                       │            │ Sheets worker · staff │
└───────────────────┘             └───────────┬───────────┘            └───────────┬───────────┘
          browser ─── direct, with the user's session token ───┘                    │
                                                                                    ▼
                                                              ┌──────────────────────────────────┐
                                                              │ 4 OUTSIDE SERVICES               │
                                                              │ Groq (speech to text)            │
                                                              │ Gemini (AI analysis)             │
                                                              │ Meta WhatsApp Cloud API          │
                                                              │ Google Sheets (mirror)           │
                                                              └──────────────────────────────────┘

┌───────────────────────────────────────────────────────────────────────────────────────────────┐
│ 5 GITHUB: code · Actions (deploy, security test, backups, follow-up cron, restore test)        │
└───────────────────────────────────────────────────────────────────────────────────────────────┘
```

The browser reads and writes patient data **directly to Supabase** with the user's session. The Node API is not in that path. It only handles what needs a secret or heavy lifting.

With several accounts, box 2 is one small control project (logins, directory) plus several patient cells. The only extra step is that Cloud Run hands the browser a short ticket for its clinic's cell (section 9.3).

---

## 4. Component definitions

### 4.1 Cloudflare Pages: the website
- **What:** stores the built React app (`dist/`) and serves it from a CDN with servers in India.
- **Why:** free with unlimited bandwidth, never sleeps, blocks floods and bots.
- **Code:** everything under `src/`, built with `npm run build` (`tsc && vite build`).

### 4.2 Supabase (Mumbai, `ap-south-1`): data, logins, files, live updates
| Part | Job |
|---|---|
| **Postgres** | Clinics, members, patients, visits, certificates, audit logs, WhatsApp messages |
| **Auth** | Google, email OTP and password logins; issues the session token. Runs **only in the control project** (section 9.3) |
| **RLS** | Database rules so a user only sees rows of their own clinic. This is the "second wall" if the code has a bug |
| **Cell tickets** | The server signs a 15-minute ticket naming one clinic and its cell, so each policy is a cheap token check with no lookup per row. A membership change takes effect within 15 minutes, when the ticket expires (section 9.3). This replaces the earlier plan for a custom access token hook |
| **Storage** | Private `patient-photos` bucket at `clinicId/patientId.jpg`, signed links only |
| **Realtime** | Broadcast message only when a patient is added, a visit is created, or a visit's status changes. Never per keystroke |

Free-tier limits that shape the design (from `DB_PLAN.md`): 500 MB database, 1 GB storage, 5 GB egress, 2 free projects per account, **no backups**, **pauses after 7 idle days**. Section 9 explains how several free accounts are combined.

Plan limits per project, from Supabase's pricing and docs pages (fetched 2026-10-13; recheck before committing, they can change):

| Thing | Free | Pro (about $25/month) |
|---|---|---|
| Auth monthly active users | 50,000 | 100,000, then $0.00325 each |
| Database | 500 MB | 8 GB, then $0.125 per GB |
| File storage | 1 GB | 100 GB |
| Egress | 5 GB | 250 GB |
| Realtime | 200 concurrent connections, 2M messages/month | 500 connections, 5M messages |
| Active projects | 2 per account (counted across every organisation you own or administer) | Unlimited |
| Backups | None | 7 days |
| Pausing | After 1 week idle | Never |

**Email catch:** Supabase's built-in email sender is limited to **2 emails per hour for the whole project**, so email-OTP logins and password resets fail quickly. Set up custom SMTP (see section 12) in the control project before any real user signs in. Cells send no email. Auth also rate-limits per IP (sign-in/sign-up 30 requests per 5 minutes, token refresh 150 per 5 minutes); staff sharing one clinic router share that IP, and the limits can be raised in the dashboard. Logins are not a real limit at 50,000 users; database size, photo storage and egress are what fill up first.

### 4.3 Cloud Run (Mumbai, `asia-south1`): the worker
One stateless Node app in a Docker container. It exists because some work can't run in the browser:
- **Repertory search:** the 143 MB SQLite database (178k rubrics) is too big for browsers and for Supabase's free tier. It ships inside the image and is decompressed **at build time**.
- **AI voice:** Groq and Gemini keys must never reach the browser. Audio is not stored.
- **WhatsApp:** Meta calls a webhook on the server and sending needs a secret token.
- **Google Sheets mirror:** needs the service-account key.
- **Staff admin:** creating receptionist accounts needs the Supabase admin key (`POST /api/staff`).

Settings: `max-instances=3`, `min-instances=0` (move to 1 once clinics pay), a budget alert at ₹500/month, Cloud Scheduler for cron jobs instead of in-process `setInterval`. Scales to zero; the first request after idle waits roughly 1–3 s (an estimate; test it with the real image).

**Why one Node app and not Supabase Edge Functions:** portable to any host, one place to debug, and Edge Functions can't take 60 MB audio uploads or the 143 MB repertory.

### 4.4 Outside services
Groq, Gemini, Meta WhatsApp Cloud API and Google Sheets. Only Cloud Run talks to them. Their keys live in Secret Manager. Note that all four receive health-related data, so they belong on the DPDP data-processor list (see section 11).

### 4.5 GitHub: the factory and night guard
Source code, plus Actions workflows: `db.yml` (database migrations), `nightly.yml` (backups, follow-ups, usage readings, integrity check), `keepalive.yml` (every 12 h), a weekly restore test, Dependabot.

### 4.6 Current code map (what each part is, and its fate)

| Path | What it is | Fate in the target |
|---|---|---|
| `src/components/` | 30 screens and modals: `OpdDesk`, `CasePaper`, `PatientMaster`, `RadarRepertoryDesk`, `AiVoiceCaseTakingModal`, `WhatsAppDeskModal`, `CertificatesDesk`, `PatientTimelineTrajectory`, `LoginScreen`, `StaffAccessModal`, and others | Kept. `LoginScreen`/`LoginModal` rewritten for Supabase Auth |
| `src/context/AuthContext.tsx` (1073 lines) | Home-made auth, client-side credential lists | Rewritten to about 150 lines on Supabase Auth; same `user` shape |
| `src/context/ClinicContext.tsx` (1015 lines) | All clinic state and the autosave | Internals rewritten for per-row Supabase writes; **exported names stay the same** so the 23 consuming components don't change |
| `src/context/SecurityContext.tsx` | Master key list, screen lock | Master keys deleted; PIN becomes a local screen unlock only |
| `src/services/` | `repertoryService`, `whatsappService`, `photoStorageService`, `googleSheetsSyncService`, `hindiCaseSynthesizer`, `caseTimelineSynthesizer`, `transliteration` | Kept, with `photoStorageService` moved to the private bucket and the fake-case fallback in `hindiCaseSynthesizer` removed |
| `server/prodServer.js` | HTTP entry, static serving | Static serving moves to Cloudflare; boot-time purge deleted; `/api/health` added |
| `server/repertoryApi.js` (1752 lines) | Every API route in one `if` chain | Auth gate added, auth/clinic routes deleted, later split into one router per area |
| `server/tokenService.js`, `otpService.js`, `auditService.js`, `rateLimiter.js` | Home-made JWT, OTP, audit log, lockout | **Deleted** (Supabase Auth replaces them) |
| `server/clinicDataService.js` | JSON-file tenant storage | **Deleted** after the data cutover |
| `server/supabaseClient.js` | Supabase sync with known data-loss bugs | Shrinks to an admin client of about 10 lines |
| `server/googleSheetsService.js` | Sheets sync with a queue and fuzzy-match deletes | Replaced by a background worker |
| `server/whatsappCloudService.js` | Meta WhatsApp send/receive and the AI desk | Reads and writes the `whatsapp_messages` table |
| `server/aiVoiceSynthesizer.js`, `groqWhisperService.js` | AI voice pipeline | Kept; secrets from env only |
| `server/supabaseSchema.sql` | Old schema (open policies) | **Deleted**, replaced by `supabase/migrations/0001_init.sql` |
| `data/homeopathy_master.db.gz` | The repertory (178k rubrics) | Decompressed at build time inside the image |

---

## 5. Data model

```
 clinics ─────────┐
  id, code, name, │ 1
  settings (jsonb)│ many
 clinic_members ◄─┤   user_id ↔ clinic_id, role = owner | doctor | receptionist
                  │
 patients ◄───────┤   UNIQUE(clinic_id, prn); data (jsonb) + generated phone_digits, full_name
     │ 1          │
     │ many       │
 visits ◄─────────┤   one jsonb column per clinical block (vitals, case_history, prescriptions ...)
                  │   visit_no, opd_no, date, status, updated_at, sheet_synced_at
 certificates ◄───┤
 audit_logs ◄─────┤   insert-only; stores changed field names only (about 100 B a row)
 whatsapp_messages◄┘
```

**Rules that never change**
1. **Strict multi-tenant isolation.** Every row has a `clinic_id`, and RLS checks it on every read and write. Non-owner doctors can never reach the `PEACE` clinic or the owner's master spreadsheet. Each policy compares the row's `clinic_id` with the clinic named in the cell ticket (section 9.4); one policy per table, no delete policies. Each cell also refuses rows for clinics it doesn't host.
2. **Numbering by the database.** A BEFORE INSERT trigger takes an advisory lock per clinic and assigns PRN, visit number and OPD number. `UNIQUE(clinic_id, prn)` backs it up. No client-side `max+1`.
3. **No duplicate on retry.** The client generates the UUID and writes are upserts.
4. **One visit = one Google Sheets row**, mirrored with the canonical column layout. The repo docs disagree on the column count: `README.md`, `ARCHITECTURE.md` and `memory.md` say 35 (columns A to AI), while `AGENTS.md` says 32. Fix `AGENTS.md` after confirming against `server/googleSheetsService.js`, because agents read it before every change.
5. **Name safety.** Build names with `[title, firstName, middleName, surname].filter(Boolean).map(s => String(s).trim()).join(' ')` so double spaces never appear. Normalise PRN, name and phone before comparing (`normalizePrn`, `normalizeName`, `normalizePhone`).
6. **Photos never go in the database.** About 25 KB compressed each, in the private bucket.
7. **Flexible forms.** Clinical forms live in jsonb blocks, so new fields need no migration. Add a generated column or index only when a field must be searched.
8. **Indexes for every query:** `visits(clinic_id, date desc)`, a partial index on today's open queue `visits(clinic_id) where status <> 'Completed'`, `visits(patient_id)`, `patients(phone_digits)`, `patients(clinic_id, prn)`.
9. **Small payloads.** The patient list loads only light columns (about 150 B per patient); full records and visit history load when a patient is opened; only the last 30 days of visits load up front. Search is client-side until about 3k patients per clinic, then server-side.

---

## 6. Flows

### A. Login
```
Doctor ─"Sign in with Google"─► control project Auth ─verifies with Google─┐
   ▲                                                                       │
   └──────────────────── session token (who you are) ◄─────────────────────┘
Doctor ─ "ticket for my clinic" + session token ─► Cloud Run ─ checks membership, finds the clinic's cell
   ▲                                                                       │
   └──── ticket (15 min: this clinic, this cell, this role) + cell address ◄┘
The browser talks to its clinic's cell with the ticket. Cloud Run calls carry the session token.
Both know WHO and WHICH CLINIC; only the server knows WHICH CELL.
```
New doctor: signs up, then a clinic onboarding screen calls `create_clinic` in control, which creates the clinic, the owner membership and the directory entry, choosing the cell by the placement rule (section 9.5).
Receptionist: created by the doctor through `POST /api/staff` (`auth.admin.createUser`); each person gets their own account, no shared logins.

### B. Receptionist registers a patient; the doctor sees it instantly
```
Receptionist ─insert patient─► Supabase Postgres
                                 ① RLS: does her ticket name this clinic? ✔
                                 ② trigger assigns the PRN (no duplicates)
                                 ③ trigger writes the audit log
                                 ④ trigger broadcasts "new patient" on channel clinic:<id>
                                 ▼
                           Supabase Realtime ─push─► Doctor's screen re-fetches that one row
```

### C. Saving a case paper (no lost edits)
```
Doctor types ─► change kept in memory, debounced 800 ms per visit
             ─► only the changed jsonb block is upserted to Supabase
             ─► unsent changes also kept in IndexedDB until Supabase confirms each one
             ─► badge shows "Unsaved changes" and the tab warns before closing
Two people editing different blocks of one visit (status vs case history) → both edits survive.
```

### D. Repertory search and AI voice
```
Doctor ─"fear of dark" + token─► Cloud Run ─ checks token and role ✔ ─► SQLite in the container
Doctor ◄───────────────── rubrics + remedies ────────────────────────────────┘

Doctor ─audio + token─► Cloud Run ─► Groq (speech to text) ─► Gemini (analysis)
Doctor ◄── transcript + suggested rubrics ──┘      (audio is not stored; per-clinic quota applies)
```
Receptionists get `403` on repertory and audio routes. The role comes from the verified token only, never from a header.

### E. Patient replies on WhatsApp
```
Patient ─msg─► Meta ─webhook─► Cloud Run ─ verify X-Hub-Signature-256 ✔
                                           ─ directory: phone number id → clinic → cell
                                           ─ find patient by phone_digits (within the clinic)
                                           ▼
                              Supabase: whatsapp_messages table ─ Realtime ─► doctor's WhatsApp desk
```
Business-initiated messages must use approved templates (free-form text fails outside the 24-hour window). Store opt-in per patient. The 14-day follow-up check becomes one SQL query, and it no longer writes into the case record (that was the autosave race).

### F. Google Sheets mirror (one way, lagging)
```
Worker (every 60 s) ─► takes 25 visits where updated_at > sheet_synced_at
                    ─► upserts each row keyed ONLY by PRN + visit number
                    ─► sets sheet_synced_at to the updated_at value it read
                    ─► backs off on HTTP 429; never deletes rows
Full resync = update visits set sheet_synced_at = null
```
Assumes one replica; use `for update skip locked` if it ever runs on several.

### G. Scheduled jobs (details in sections 9.7 and 9.8)
```
Every 12 h  ─► heartbeat into every project, from GitHub Actions AND a Cloudflare Worker (stops the 7-day pause)
Daily 2 AM  ─► per cell: export rows changed since yesterday + new photos ─► encrypt with age ─► Google Drive
            ─► call Cloud Run /cron/followups (protected by a secret) ─► WhatsApp reminders
            ─► usage readings for every project; forecast; alerts at 40 / 60 / 80%
            ─► integrity check: every clinic's rows are only in its own cell
            ─► watchdog (Cloud Scheduler): any project without a heartbeat for 24 h → red alert
Weekly      ─► per cell: full pg_dump via the session pooler (runners have no IPv6) ─► encrypt ─► Google Drive
            ─► restore the latest backup into the spare project, compare row counts per clinic ✔
Keep 35 days of backups. Each cell's backups go to a Drive owned by a different Gmail.
```

### H. Shipping an update
```
git push to main ─► GitHub: type check + build ─► RLS leak test (deploy stops if it fails)
                 ─► database migrations to staging, then rls-check, then production, then regenerate src/types/db.ts
                 ─► Cloudflare Pages (new site)  +  Cloud Run (new revision, old one kept for 1-click rollback)
Every open browser: /version.json check shows "New version available, click to refresh"
```
Migrations only add things (add first, remove in a later release) and each runs in a transaction.

---

## 7. Roles and access

| Feature | Owner | Doctor | Receptionist | Enforced by |
|---|---|---|---|---|
| Patients and visits of own clinic | yes | yes | yes (intake only) | RLS |
| Other clinics' data | no | no | no | RLS |
| Repertory, materia medica | yes | yes | **no** | Cloud Run auth gate (role from token) |
| AI voice, audio | yes | yes | **no** | Cloud Run auth gate |
| WhatsApp desk | yes | yes | per clinic setting | Cloud Run + RLS on `whatsapp_messages` |
| Create or remove staff | yes | owner only | no | `POST /api/staff` checks membership role |
| Audit log | read | read | no | RLS; insert-only |
| Delete rows | no one | no one | no one | No delete policies |

---

## 8. Security: eight walls

```
 Attacker
    │
    ▼
 Wall 1  Cloudflare ............ blocks floods and bots, forces HTTPS
 Wall 2  Supabase Auth ......... real logins in control; 15-min cell tickets; no master keys, no PIN 1234
 Wall 3  Cloud Run auth gate ... every API call needs a valid token and role (401 otherwise)
 Wall 4  RLS in the database ... clinic A physically cannot read clinic B; cells refuse foreign clinics
 Wall 5  Secret Manager ........ keys never in code or browser
 Wall 6  CI security test ...... a "steal another clinic's data" test runs on every push
 Wall 7  Monitoring ............ Sentry, UptimeRobot on /api/health, audit log
 Wall 8  Backups ............... encrypted, off Supabase, weekly restore test
```

The server gate (Wall 3): verify the control project's JWT, look up the membership (cached 60 s), return `401` on everything except the Meta webhook (signature-checked), `/api/health`, and the cron route (secret-checked). `clinicCode`/`clinic_id` is taken **only** from the token, never from query, body or headers.

### 8.1 Open problems in the live code (must be fixed in Phase 0 and 2)
From `AUDIT_REPORT.md` and `SECURITY_REVIEW.md`, each re-checked against the code:

| # | Problem | Where | Fix |
|---|---|---|---|
| 1 | No route requires a login; a missing token passes through | `repertoryApi.js:119-138` | Auth gate (Phase 2) |
| 2 | Anyone can read or wipe any clinic's data by naming its code | `repertoryApi.js:694-717` | Take the clinic from the token only |
| 3 | `/api/auth/token` signs a token for any role and clinic | `repertoryApi.js:205-241` | Delete the route |
| 4 | Secrets committed in git (Google service-account key, Groq, Gemini, JWT fallback, WhatsApp verify token) | `googleSheetsService.js`, `groqWhisperService.js`, `aiVoiceSynthesizer.js`, `tokenService.js:5`, `whatsappCloudService.js` | **Rotate today**, env only, refuse to boot without them, purge git history |
| 5 | Master keys (`DR-2026`, `DOCTOR77`, ...), PIN `1234`, default `<name>123` passwords, plaintext credentials, auto-registration | `repertoryApi.js`, `AuthContext.tsx:76-82`, `SecurityContext.tsx:75`, `clinicDataService.js` | Delete all; Supabase Auth |
| 6 | Takeover routes with no login: `clinics/update-staff`, `clinics/register`, `clinics/update-sheet`, `GET /api/clinics` | `repertoryApi.js:429,461,678,1603` | Require login and role; never return PINs |
| 7 | More open routes: WhatsApp `send`, `run-followups`, `simulate-incoming`, `rubrics/add`, `bulk-import`, `ai-voice-analyze`, `audit-logs` | `repertoryApi.js` | Require login and role; delete `simulate-incoming` in production |
| 8 | Unsigned WhatsApp webhook POST | `repertoryApi.js:745` | Verify `X-Hub-Signature-256` |
| 9 | Path traversal through a stored `clinicCode` (`x/../peace`) | `clinicDataService.js:532,158-175,383` | Reject codes outside `^[A-Z0-9_-]{1,32}$`; goes away when the JSON layer is deleted |
| 10 | Sheets upsert deletes rows on fuzzy name match | `googleSheetsService.js:827-924` | Exact PRN + visit number only; never delete |
| 11 | Boot-time delete across all clinics | `prodServer.js:176`, `supabaseClient.js:397-433` | Delete the call |
| 12 | CORS `*`, role read from a spoofable `X-User-Role` header, rate limit trusts `X-Forwarded-For` | `repertoryApi.js:108-141`, `rateLimiter.js:20` | Role from token; restrict CORS to homeos.in; Supabase Auth rate limits replace the home-made limiter |
| 13 | Old schema has `USING (true)` policies and `prn` globally unique | `supabaseSchema.sql:32,162-182` | Never apply it; use the new migration |
| 14 | Offline "AI" fallback returns pre-written fake cases for certain names | `hindiCaseSynthesizer.ts:140-153,269` | Remove; show an error when the AI fails |

Also check on Railway now: is `JWT_SECRET` set, and is a volume mounted (`SUPABASE_CHECK.md` says without one, server data resets on every deploy)? If you add a volume, don't mount it on `/app/data`, because that hides the bundled repertory file.

---

## 9. Growing on free Supabase: staged plan, then the cell design

### 9.0 Decision: start with one account, two projects (decided 2026-10-13)

Building the full multi-account design (9.1 onward) now would cost weeks of work to avoid a Pro bill of about ₹2,100 a month that is not due until clinics are paying. So the plan is staged. Only stage 1 is built now.

| Stage | When | Setup | Work |
|---|---|---|---|
| **1. Now** | Before and during launch | One Gmail, two free projects in Mumbai: **Project 1 = live** (real clinics), **Project 2 = test** (fake patients; every change and every backup restore is tried here first) | Build single-project, but cell-ready (below) |
| **2. Project 1 reaches 60%** | Months or years away | Choose **one**: upgrade Project 1 to Pro (about ₹2,100 a month, no building), **or** turn Project 2 into a second home for new clinics and test on your own computer instead (this is the cell design in 9.1 onward, small version, one account) | Pro: a button. Second home: build 9.3–9.5 |
| **3. Only if Pro runs out** | Hundreds of clinics | More projects under the same account, using the cell design | 9.1 onward, already written |

**Cell-ready now (about a day of extra work, done inside Phases 1–3):**
- every patient-data row has a `clinic_id`;
- one function, `cellFor(clinicId)`, is the only code that picks a database (it returns Project 1 for now);
- the `hosted_clinics` guard trigger (9.4, layer 3) is in the cell migration from the start.

**Built whatever the stage:** the backups (9.8) and the keep-alive job for both projects (9.7). Put backups in one `HomeoOS Backups` folder on a dedicated Gmail with 2-step verification, with one subfolder per project (`main/weekly`, `main/daily`, `main/photos/YYYY-MM`, `restore-tests`), date-first file names, 35-day cleanup, and the decryption key kept outside Drive (password manager plus a printed copy).

**Why the cap is 60%, not 100%:** reaching 60% means "stop adding new clinics here", not "stop using the project". Clinics already inside keep growing, and a free project that goes over its quota can turn read-only or pause in the middle of a consultation. The other 40% gives months of warning. It is a starting value, editable up to about 70–75% if growth is slow and the meters are watched; stay under 80%.

**Make one project last longer** (all before paying or adding projects):
- Keep the patient list in the browser and download only what changed (egress is the first limit to run out).
- Shrink every photo to about 25 KB before upload (1 GB then holds roughly 40,000 photos).
- Store clinical notes compactly; later, move visits older than about 3 years to a compressed archive.
- Run the keep-alive job so neither project pauses (not needed once on Pro).

The rest of this section (9.1 onward) is the full design for stages 2 and 3. It is complete but **not built now**.

---

**Full design (stages 2 and 3):** several free Supabase accounts working as one database (cell design, v2).

**Decision:** HomeoOS runs on several free Supabase projects spread over several Gmail accounts. Each project that holds patients is called a **cell**. **Each clinic lives in exactly one cell. Nothing is stored twice and nothing is synced between cells.** Doctors and receptionists see one website, one login and one set of data, exactly as with a single Supabase account. Large SaaS companies use the same pattern (often called "cells" or "shards by tenant") to grow while keeping each failure small.

This version replaces the first cell design. What changed and why:

| First design | Problem found | This version |
|---|---|---|
| Each cell had its own logins; `/api/locate` sent the browser to the right cell | A person working in two clinics on two cells needed two accounts. Sign-up happened before the clinic had a cell. Google sign-in, email (SMTP) and rate limits had to be set up in every cell | **One login** in a small control project. The server swaps it for a 15-minute **cell ticket** signed with that cell's own key (9.3) |
| Counted accounts | Each Gmail can run **2** free projects | The unit is a **project** (9.2) |
| A cell was "full" at 60% of database or photo size | Egress (5 GB a month) and Realtime connections (200) usually run out first, and backups also use egress | Fullness is the **highest of five meters**, with a 90-day forecast (9.5) |
| Nightly full `pg_dump` | Dumping a 300 MB cell every night is about 9 GB a month of egress, more than the whole 5 GB quota | Weekly full dump plus a daily export of changed rows (9.8) |
| Isolation by separate keys plus RLS | A server bug using a secret key could still write clinic X's rows into the wrong cell | Each cell's database **refuses rows for clinics it doesn't host** (9.4) |
| A read-only directory copy inside every cell | Copies of the same data that must be kept in sync | One directory in control, a cache on the server and a snapshot on Google Drive (9.3) |

**Supabase facts this design relies on** (read in Supabase's docs on 2026-10-13; recheck before building):
- A user gets **2 free projects**, counted across every organisation where they are owner or admin. Paused projects don't count.
- A project can **import your own private key** as its JWT signing key, and tokens you sign with it are accepted by the Data API (REST). The `apikey` header must still be the project's publishable key.
- `createClient(url, key, { accessToken })` makes supabase-js send a token you supply on REST, Realtime and Storage. The client's `auth` part can't be used in that mode.
- Egress counts the Data API **and** the shared pooler (Supavisor), so backups made with `pg_dump` use the egress quota.
- A free project that keeps going over its quota can be restricted: switched to read-only, paused, or answered with HTTP 402.
- A paused free project can be restored from the dashboard with one click for **1 year**. After that, only its backup file can be downloaded.
- Supabase doesn't publish what counts as "activity" for the 7-day pause.

### 9.1 Picture
```
                         ┌──────────────────────────────────────────────┐
  Browser ─ sign in ───► │ CONTROL project (no patient data)            │
                         │ logins · clinics · members · directory       │
                         │ usage meters · alerts · keep-alive log       │
                         └──────────────────────┬───────────────────────┘
                                                │ directory: clinic → cell
  Browser ─ "ticket for my clinic" ─► Cloud Run ┘ signs a ticket with that cell's key
     │
     │ ticket (15 min, one clinic, one cell)
     ▼
  ┌─────────┐   ┌─────────┐   ┌─────────┐   ┌─────────┐      ┌────────────────────────┐
  │ Cell A  │   │ Cell B  │   │ Cell C  │   │ Cell D  │      │ STAGING / SPARE        │
  │ clinics │   │ clinics │   │ clinics │   │ clinics │      │ tests, restore drills, │
  │ 1 – 30  │   │ 31 – 55 │   │  …      │   │  …      │      │ emergency restores     │
  └─────────┘   └─────────┘   └─────────┘   └─────────┘      └────────────────────────┘
  same tables · same RLS · same triggers · own signing key · own backups · own keep-alive
```

### 9.2 Project layout: 3 Gmails = 6 projects

```
Gmail 1:  control   +  cell A
Gmail 2:  cell B    +  cell C
Gmail 3:  cell D    +  staging / spare
```

| Project | Holds | Why it has its own project |
|---|---|---|
| **Control** | Logins, clinics, memberships, the clinic → cell directory, usage history, alerts | It is small and holds no patient data. Keeping it apart means a full or broken cell can never stop people from logging in |
| **Cells A–D** | Everything about their clinics: patients, visits, certificates, audit logs, WhatsApp messages, photos | 4 × 500 MB database, 4 × 1 GB photos, 4 × 5 GB egress, 4 × 200 Realtime connections |
| **Staging / spare** | Test data only, never real patients | Every database change is tested here first. It is also the empty project a lost cell is restored into, and the target of the weekly restore test |

Other layouts considered:
- **All 6 projects as cells:** 2 more cells, but no safe place to test changes and nowhere to restore a lost cell quickly. Logins would have to live inside a cell that also holds patients.
- **1 project per Gmail:** wastes 3 free projects.

Each extra Gmail adds 2 more cells. All projects are created in **Mumbai (`ap-south-1`)** so patient data stays in India (DPDP, section 11).

### 9.3 One login for everyone: cell tickets

People log in **once**, to the control project. Cells never see a password and don't use their own Auth.

```
1. Browser ─ Google / email OTP / password ─► CONTROL Auth ─► control session token
2. Browser ─ POST /api/cell-ticket { clinicId } + control token ─► Cloud Run
      Cloud Run:  verify the control token (public key cached from control's JWKS)
                  is this user a member of clinicId? which role?   (directory, cached 60 s)
                  which cell hosts clinicId?                       (directory)
                  sign a ticket with THAT cell's private key:
                  { sub: user id, role: "authenticated", cell: "B",
                    clinic_id, clinic_role: doctor | receptionist | owner,
                    clinic_mode: "rw" | "ro", exp: now + 15 min }
3. Browser ◄─ { cellUrl, publishableKey, ticket }
4. Browser ─ supabase-js createClient(cellUrl, publishableKey, { accessToken: () => current ticket }) ─► cell B
   The ticket is renewed in the background a few minutes before it expires.
```

What this gives:
- **The browser never chooses the cell.** It only uses the URL that came back with the ticket.
- **One identity per person.** A doctor who works in two clinics on two cells has one login and gets one ticket per clinic.
- **Google sign-in, custom SMTP, MFA and rate limits are set up once**, in control.
- **Removing a staff member takes effect within 15 minutes**, when their last ticket expires. There are no cell sessions to hunt down.
- **Adding a cell needs no new website build.** The browser only knows the control project. Cell addresses arrive with the ticket.
- **If control is briefly down,** open sessions keep working until their ticket expires, because the server has the public key and the directory cached. New logins wait for control to come back. A snapshot of the directory is also kept on Google Drive so a cold server can start without control.

The directory also maps each clinic's `whatsapp_phone_number_id` to its clinic, so an incoming WhatsApp message (flow E) reaches the right cell.

### 9.4 Why data can't mix: six layers

Each layer stops a mix-up on its own. Together they make it impossible by construction rather than a matter of careful coding.

| # | Layer | What it stops |
|---|---|---|
| 1 | **A different signing key per cell.** A ticket signed for cell A fails the signature check on cell B before any SQL runs. The RLS helper also checks that the ticket's `cell` claim equals this cell's own id (from `cell_identity`) | A ticket sent to the wrong cell |
| 2 | **RLS on every table:** `clinic_id = (auth.jwt() ->> 'clinic_id')::uuid`, plus the role check, plus `clinic_mode = 'rw'` for writes. One ticket names exactly one clinic, so there is no list of ids to get wrong | One clinic reading another clinic in the same cell |
| 3 | **Hosted-clinics guard.** Each cell has a `hosted_clinics` table, written only by the provisioning and move scripts. A `BEFORE INSERT OR UPDATE` trigger on every patient-data table raises an error if the row's `clinic_id` isn't hosted here | A server bug using a secret key (which skips RLS) writing a clinic into the wrong cell |
| 4 | **Startup check.** All projects are listed once (cell id, project ref, URL). At boot the server checks that every key and database URL belongs to its listed project, and that each cell's `cell_identity` row matches. Any mismatch and it refuses to start | A wrong key or URL reaching production |
| 5 | **Global clinic ids.** `clinic_id` is a UUIDv7 created only by control | Two clinics in different cells sharing an id |
| 6 | **Automatic proof.** A leak test on every deploy, run against every cell: (a) a clinic X ticket reads clinic Y → 0 rows; (b) a cell A ticket on cell B → rejected; (c) a secret-key insert for a clinic the cell doesn't host → error. All three must fail, or the deploy stops. A **daily integrity check** confirms every `clinic_id` found in a cell is in that cell's `hosted_clinics` and matches the directory | A mistake slipping in later |

Only two pieces of code ever pick a cell: the ticket endpoint (for browsers) and `cellFor(clinicId)` on the server (for cron jobs and admin scripts). Nothing else builds a database connection.

### 9.5 Placement: where a new clinic goes

**Five meters per project.** Each is a percentage of that project's plan limit (free limits from section 4.2):

| Meter | Free limit | Measured how |
|---|---|---|
| Database size | 500 MB | `pg_database_size()` in each cell, daily |
| Photo storage | 1 GB | Sum of object sizes in `storage.objects`, daily |
| Egress, last 30 days | 5 GB | Estimate: the browser's supabase-js `fetch` wrapper adds up response sizes and reports them to control, plus the exact size of every backup. Checked against the Supabase usage page once a week and corrected |
| Realtime, peak connections | 200 | Each open tab renews its ticket and sends a heartbeat. Live tabs in the last 2 minutes ≈ open connections |
| Auth monthly users | 50,000 | Control only |

**Fullness of a cell = its highest meter.** A cell at 20% database but 58% egress is 58% full.

**Rule:**
```
Every day, for each cell: fullness now, and fullness forecast 90 days ahead
(straight-line from the last 30 days of readings).

A cell is OPEN while both are below its cap (default 60%, editable per cell).
When either reaches the cap, the cell CLOSES to new clinics.
Its own clinics keep working and growing inside it.

New clinic → the fullest OPEN cell that still has room for this clinic's expected size
             (asked at sign-up: patients per day; converted with the estimates in 9.12).
No open cell → the clinic is placed in the least-full cell and an alert asks you to add a cell.
```

Why this rule:
- **Filling the fullest open cell first** keeps your original idea: one cell at a time takes new clinics, so the next cell can stay unused until it's needed.
- **Closing on the forecast** stops a busy cell from drifting toward 100% after it closes. Clinics never stop growing, and a cell that hits a quota can be switched to read-only by Supabase mid-consultation.
- **Checking the clinic's expected size** keeps a big clinic out of a cell that is nearly at its cap.
- **No clinic is ever split across cells.** One clinic would need roughly 100k visits to fill a free cell alone (estimate). By then that clinic should pay, and its cell can move to Pro.

**Your controls** (admin panel):
- Change the cap of any cell. A cell moved to Pro keeps its cap but now against Pro limits (8 GB database, 100 GB storage, 250 GB egress).
- Pin a new clinic to a chosen cell.
- Set a cell's state:

| State | Meaning |
|---|---|
| `open` | Takes new clinics |
| `closed` | No new clinics; its clinics work normally |
| `draining` | Clinics are being moved out of it (9.9) |
| `read-only` | Tickets for its clinics are issued as `clinic_mode: "ro"`. Used during a restore, or if Supabase restricts the cell |

**Alert levels** (per meter, per cell):

| Level | Meaning | Your choice |
|---|---|---|
| 40% yellow | Start planning | Nothing yet |
| 60% orange | The cell closes to new clinics | Upgrade this cell to Pro, or create the next one |
| 80% red | A closed cell's own clinics are filling it | Upgrade it, or move its largest clinic (9.9) |
| Red at once | A keep-alive missed, a project not active, a backup failed, a restore test failed, an integrity check mismatch | Follow the runbook in the panel |

### 9.6 Admin panel

An owner-only page in the app. "Owner" comes from a `platform_admins` table in control, replacing today's `OWNER_EMAILS` lists copied across seven files.

Per project it shows:
- the five meters as bars, with "days until 80%" from the forecast;
- plan (free or Pro), state, number of clinics, which Gmail owns it;
- last keep-alive, last backup and its size, last restore test.

Actions:
- change a cell's cap or state, pin a clinic;
- **add a cell:** you create the empty project in the Supabase dashboard and paste its keys into Secret Manager; a provisioning script then runs the migrations, imports the cell's signing key, writes `cell_identity`, runs the leak test and adds the cell to the directory as `closed`; you open it when ready;
- move a clinic (9.9).

Alerts appear in the panel and go out by email (control's SMTP) and WhatsApp to the owner. Supabase's own quota warnings go to each project's Gmail, so each Gmail gets a filter that forwards mail from Supabase to the owner's inbox.

The panel never decides on its own whether to upgrade or add a cell. It shows the choice and the price (Pro is about $25 a month per project, section 4.2) and you decide.

### 9.7 The 7-day pause: layers of activity

Every project (control, every cell, staging/spare) gets real activity twice a day from more than one place:

| Layer | What it does |
|---|---|
| Heartbeat | Every 12 hours: one insert into a small `heartbeat` table through the project's public Data API, like a real app request. A trigger deletes rows older than 7 days |
| Heartbeat token | Each project has a **heartbeat-only token**: signed with its key, valid for a year, `clinic_role: "heartbeat"` and no clinic. RLS lets it insert into `heartbeat` and nothing else, so if it leaks, the worst anyone can do is add heartbeat rows. The schedulers hold only these tokens, not secret keys, and call each project directly, so the keep-alive works even when Cloud Run is down. The panel reminds you a month before they expire |
| Scheduler 1 | GitHub Actions in a **private** repository. Public repositories have scheduled jobs switched off after 60 days without commits; private ones don't |
| Scheduler 2 | A Cloudflare Worker cron trigger (free), so one scheduler stopping doesn't matter. Each run writes "OK" per project to the keep-alive log in control |
| Watchdog | Cloud Scheduler calls Cloud Run once a day; it reads the keep-alive log in control and raises a red alert if any project has had no heartbeat for 24 hours |
| Real users and backups | Normal clinic use and the daily backup job add more activity |
| Status probe (optional) | Once a day, Supabase's Management API reports each project's status. It needs a personal access token per Gmail, which can manage that whole account, so it runs as its own job and its tokens live only in Secret Manager |

If a project pauses anyway: Supabase emails a warning to the owning Gmail first (forwarded to you). A paused free project can be restored with one click for a year. The panel's runbook: restore it, check the heartbeat turns green, then check the last backup ran.

Be clear about the limit of this fix: Supabase doesn't define what counts as activity and could change it. For a cell holding paying clinics, Pro (which never pauses) is the only guarantee.

### 9.8 Backups and availability

**Free projects have no backups, so HomeoOS makes its own, outside Supabase.** A ban, outage or mistake at Supabase can then never take the backups with it.

Per cell, sized to fit the egress budget:

| What | When | Egress cost (estimate for a cell with a 300 MB database) |
|---|---|---|
| Full `pg_dump -Fc` through the session pooler | Weekly | about 1 GB a month (about 20% of the 5 GB quota) |
| Rows changed since the last run (`updated_at > last run`) on every patient-data table | Daily | small: tens of MB a month at 40 visits per clinic per day |
| New photos since the last run, through Storage's S3-compatible endpoint | Daily | the size of new photos only |

Rules that make this work:
- Every patient-data table has `updated_at`, set by a trigger.
- Nothing is ever hard-deleted (no delete policies, section 7), so "full + changes since" is a complete copy.
- Backup egress is counted in the cell's egress meter. If a cell's backups pass 30% of its egress budget, the full dump moves to every two weeks and the panel says so.

Where backups go:
- Encrypted with `age` (the decryption key is kept offline by the owner), then uploaded to **Google Drive** with `rclone`, using an OAuth login of the Gmail. Google service accounts have no Drive storage on personal Gmail, so they can't be used for this.
- **Each cell's backups go to a Gmail that doesn't own that cell** (for example, cell A's backups go to Gmail 2's Drive). Losing one Gmail never loses both a cell and its backups.
- Kept for 35 days. 15 GB of free Drive per Gmail is plenty at these sizes.

**Weekly restore test:** restore the latest full dump plus the daily changes into the spare project, compare row counts per clinic with the live cell, record pass or fail in the panel, then empty the spare.

**If a cell is lost** (target: back within 2 hours):
```
1. Panel: set the cell to read-only (or it is already down)
2. Restore the latest full dump + daily changes + photos into the SPARE project
3. Import the lost cell's signing key into the spare (the private key is in Secret Manager)
4. Point the cell's entry in the registry at the spare's URL and publishable key
5. New tickets now go to the spare; doctors reload and carry on
6. Create a new empty spare when you can
```
At most one day of changes can be lost (since the last daily export). Changes still unsent in doctors' browsers are kept in IndexedDB and flush after the restore (flow C).

**Risk to know about:** if Supabase acts on all the accounts at once (for example, by linking them as one person), every cell goes down together, and so does the spare. The answer is the same backups: they can be restored into any Postgres, including a single paid Supabase project. Practise this restore once before real patients depend on it.

**Control is the first project to move to Pro** once clinics pay. It is on every login path and is cheap to upgrade because it is small.

### 9.9 Moving a clinic (rare, scripted, never by hand)
```
1. Directory: clinic state = moving; its tickets become clinic_mode "ro" (read-only)
2. Copy the clinic's rows and photos to the target cell (import_legacy, safe to re-run)
3. Add the clinic to the target's hosted_clinics
4. Compare row counts and checksums per table
5. Switch the directory to the target cell; tickets go back to "rw"
6. Remove the clinic from the source's hosted_clinics
7. Delete the source rows after 7 days
```
This is the only time a clinic exists in two places, and only for those 7 days. Doctors see a few minutes of read-only mode.

### 9.10 Running many projects

| Job | How |
|---|---|
| Database changes (`db.yml`) | staging → cell A → cell B → …; the first failure stops the run, so cells never end up on different schemas. Control has its own migration folder |
| Security tests (`rls-check` and the leak test) | Every cell, on every deploy |
| Backups, restore test, keep-alive, usage readings, integrity check | Loop over every project listed in the registry |
| WhatsApp follow-ups and the Sheets worker | Loop over every cell |
| Email | Custom SMTP in control only (cells send no email) |
| Keys | One set per project, named like today's `.env`: `SUPABASE_<ID>_REF`, `_URL`, `_PUBLISHABLE_KEY`, `_SECRET_KEY`, `_DB_URL`, plus `_SIGNING_JWK` (the cell's private ticket key) for cells. `<ID>` is `CONTROL`, `A`, `B` … or `STAGING`. All on the server only |
| Gmail accounts | Two-step verification and saved recovery codes on every Gmail. A written record of which Gmail owns which project and which Drive holds whose backups |

Each new cell costs one provisioning run. Upkeep (keys, dashboards, backups) grows with the number of projects, which is why everything above is a loop over the registry, not a per-cell script.

### 9.11 Build order (for later)
1. **Spike, about a day, on staging only:** import a key, sign a ticket on the server, and check that REST, Realtime and Storage accept it and a second project rejects it. If key import doesn't work as documented, sign tickets with each cell's legacy JWT secret instead (Supabase still supports it for older setups); the rest of the design stays the same.
2. Control + cell A + staging, built cell-ready even with one cell: directory, ticket endpoint, `cellFor`, guard trigger, startup check.
3. Leak test in CI, integrity check.
4. Keep-alive (both schedulers, watchdog), backups to Drive, weekly restore test.
5. Usage readings, forecast, admin panel, alerts.
6. Provisioning script; open cell B when cell A closes.

### 9.12 Notes

**Stateless server.** Cloud Run may run several copies at once, so the server keeps no local files or in-memory state that matters (the directory cache can always be rebuilt). The home-made OTP store, lockout map and audit file (all in memory or on disk) are deleted in Phase 2 for this reason.

**Capacity estimates (from the plan docs, not measured):** a visit is about 3 KB once compressed, so 500 MB holds about 100k visits; the free tier covers roughly 30–50 clinics' first year per cell; Cloud Run's free allowance covers about 50 clinics at 40 patients a day. Realtime budget is 2M messages a month per project, which sending only on patient/visit events keeps well under. Partitioning, read replicas and caches are not needed until millions of rows.

---

## 10. Migration plan

Status below mirrors `PROGRESS.md` (nothing was ticked beyond 0.1 when I read it on 2026-10-13). The live app keeps working until the single cutover in Phase 3.

| Phase | What | Rollback |
|---|---|---|
| **0 Protect data** | Snapshot done (`backup/`, 2026-10-08: PEACE 5 patients/5 visits, SANJEEVANI 2, MEDIA 1/1, PONAM 0). Still to do: stop pushing to `main` (Railway auto-deploys and can reset data), copy the Google Sheet, ask doctors not to clear browsers, create the Mumbai projects (control, cell A, staging; section 9.2), **rotate leaked keys**. `.env` already has a variable for a Mumbai DB password dated 2026-10-08, so confirm whether the project exists and tick 0.5 | n/a |
| **1 Schema** | `supabase/control/migrations/0001_init.sql` (clinics, members, directory, cells, usage, alerts, `create_clinic`) and `supabase/cell/migrations/0001_init.sql` (patient tables, triggers, ticket-based RLS, `hosted_clinics` guard, `cell_identity`, heartbeat, bucket, `import_legacy`), `seed.sql`, `scripts/seed-users.mjs`, `scripts/rls-check.mjs`. Apply to staging first, then control and cell A | Drop the new project; nothing depends on it yet |
| **2 Logins (deploy 1)** | Supabase Auth in control, the cell-ticket endpoint (start with the key-import spike, section 9.11), new `AuthContext`, login screen, onboarding, server auth gate, delete the old auth code, master keys and PIN 1234 | Redeploy the previous Railway build |
| **3 Data cutover (deploy 2)** | New `ClinicContext` internals, Realtime, version banner, private photos, WhatsApp on the table, import backups plus each browser's local copy via `import_legacy` (v5 UUIDs make re-runs safe), counts must match Phase 0 | Old JSON files untouched until counts verified; keep until sign-off |
| **3b Cell operations and cell B** | Phases 1–3 are already cell-ready (directory, tickets, `cellFor`, guard, startup check). Add the leak and integrity tests, keep-alive (section 9.7), usage readings, forecast and the admin panel (sections 9.5–9.6), and the provisioning script, while every clinic is still on cell A. **Cell B opens when A closes at its cap** (section 9.5) | Set cell B to `closed` and move its clinics back to A (section 9.9) |
| **4 Sheets mirror (deploy 3)** | Background worker; remove the fuzzy-match deletion | Reset `sheet_synced_at` to resync |
| **5 Operations** | Backups to Google Drive (section 9.8) and follow-ups, weekly restore test, size alert, `db.yml`, Dependabot, Sentry, UptimeRobot, restore drill, git history purge | n/a |
| **6 Hosting move** | Site to Cloudflare Pages, API to Cloud Run, point homeos.in at the new hosting, then cancel Railway Hobby | Cloud Run keeps old revisions; DNS can point back to Railway until cancelled |

**Order matters:** fix the database and auth first (patient data is at risk now), move hosting last. Phase 0 key rotation and the auth gate in Phase 2 are the two items that protect real patients today; if time is short, do these two before anything else.

---

## 11. Compliance and product gaps (from `AUDIT_REPORT.md`, Phase 2)

- **DPDP Act 2023:** record real consent (timestamp, notice version, withdrawal) instead of the default `consent: true` in `OpdDesk.tsx`; per-patient export and erasure; privacy policy and terms; a list of data processors (Groq, Gemini, Google, Meta) and processing agreements with clinics; data stored in India (Mumbai).
- **Audit log:** insert-only in Postgres, stamped by the database trigger with the actor from the token (clients can't forge entries).
- **Billing and plans:** nothing exists yet (Razorpay subscriptions, plan limits, trial).
- **AI cost control:** per-clinic quotas on `ai-voice-analyze`.
- **Observability:** `/api/health`, structured logs with no patient data (today OTP codes, phone numbers and webhook bodies are logged), Sentry, graceful shutdown on `SIGTERM`.
- **Frontend reliability:** a root error boundary (none exists, so any error is a blank screen), a visible offline/unsaved indicator, a memoised `ClinicContext` value, lazy-loaded Supabase client.
- **Repo hygiene:** untrack `dist/`, `data/*.json`, `scratch/`, large images and PDFs; collapse the overlapping docs into README + ARCHITECTURE (they currently contradict each other on column count, React version and file names); delete about 2,100 lines of unused components; a CI job running `tsc`, `vite build` and the auth tests.

---

## 12. Environment variables and secrets (names only)

Never commit values. In the target they live in Secret Manager (Cloud Run) or GitHub Actions secrets; the local `.env` is gitignored.

| Variable | Used by | Notes |
|---|---|---|
| `SUPABASE_<ID>_REF`, `SUPABASE_<ID>_URL` | server, scripts | One pair per project. `<ID>` is `CONTROL`, `A`, `B` … or `STAGING`. All projects in Mumbai. The startup check (section 9.4) compares each key and URL with its ref |
| `SUPABASE_<ID>_PUBLISHABLE_KEY` | server (handed to the browser with each ticket) | Safe to expose; RLS protects the data |
| `SUPABASE_<ID>_SECRET_KEY` | Cloud Run only | Skips RLS. Never in the browser; never fall back to the publishable key |
| `SUPABASE_<ID>_DB_URL` | backup job, migrations | Session pooler strings for `pg_dump` |
| `SUPABASE_<ID>_SIGNING_JWK` | Cloud Run only (cells, plus control for its heartbeat token) | The private key the server signs tickets with; also imported into that project. Needed again to restore a cell into the spare (section 9.8) |
| `VITE_SUPABASE_CONTROL_URL`, `VITE_SUPABASE_CONTROL_PUBLISHABLE_KEY` | browser build | The only Supabase values in the website. Cell addresses arrive with each ticket, so adding a cell needs no new build |
| Heartbeat tokens, one per project | GitHub Actions + Cloudflare Worker | Can only insert into `heartbeat` (section 9.7). Valid for a year |
| Google Drive OAuth token (rclone), one per Gmail that stores backups; `age` public key | backup job | The `age` private key is kept offline by the owner, never in CI |

Today's `.env` already uses this naming for one project (`SUPABASE_A_REF`, `_URL`, `_PUBLISHABLE_KEY`, `_SECRET_KEY`, `_DB_URL`), but the code still reads the old names (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY`, `VITE_SUPABASE_*`), so locally the server treats Supabase as not configured. Decide whether that project becomes control or cell A (it must be in Mumbai) and rename to match.
| `GROQ_API_KEY`, `GEMINI_API_KEY` | Cloud Run | Rotate; refuse to boot if missing |
| Google service-account credentials | Cloud Run (Sheets worker) | Rotate; the old key is in git history |
| WhatsApp token, phone number id, WABA id, webhook verify token, app secret | Cloud Run | App secret needed to verify `X-Hub-Signature-256` |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD` | Custom SMTP for control's Auth | Built-in Supabase email allows only 2 emails/hour per project, so custom SMTP is required before launch. A normal Gmail account allows a few hundred a day (about 500, from memory; confirm). Offering Google sign-in as the main route reduces email use |
| Cron secret | Cloud Run + GitHub Actions | Protects `/cron/*` |
| `GOOGLE_SITE_VERIFICATION` | Static HTML | Public token |

Remove after use: the Supabase `sbp_` management token mentioned in `SUPABASE_CHECK.md` has admin access to the whole account, so revoke it if it still exists. `JWT_SECRET` disappears with the home-made token service.

---

## 13. Cost and capacity (estimates from the plan docs)

| Stage | Clinics | Monthly cost | What changes |
|---|---|---|---|
| Learning / launch | 1–10 | ₹0–50 (data transfer out of Mumbai) | nothing |
| Early paying | 10–50 | about ₹2,100 (Supabase Pro) | click "Upgrade" |
| Growing | 50–200 | about ₹3,000–5,000 | Cloud Run adds copies itself |
| Big | 200+ | grows with revenue | split one heavy job out only if the numbers say so |

At ₹999 per clinic per month, infrastructure is about 5% of revenue. Data sent out of Mumbai costs about ₹10 per GB; the site comes from Cloudflare and patient data straight from Supabase, so this is expected to be ₹10–20 a month. Check each provider's pricing page before relying on these numbers.

Hosting comparison, for the record: Railway Hobby has no free tier and bills while idle; Render sleeps after 15 minutes; Fly.io has no free tier for new accounts; Cloud Run + Cloudflare has a permanent free allowance, Mumbai region and scale-to-zero. The cost of choosing it is a one-time setup (about an hour) and a small cold-start delay.

---

## 14. Verification checklist (what "done" means)

- **Always:** `npm run build` passes with zero errors (required by `AGENTS.md`).
- **Phase 1:** `rls-check.mjs` shows user A of clinic X gets 0 rows or is denied on select/insert/update of clinic Y; 20 parallel inserts get 20 distinct PRNs; running `import_legacy` twice gives the same counts.
- **Phase 2:** `curl` without a token returns 401 on `/api/rubrics` and `/api/clinic-data`; the old master keys and `1234` fail; a clinic A token asking for clinic B gets 403 or its own data only; `POST /api/auth/token` returns 404; doctor, receptionist and new-doctor sign-up all work.
- **Phase 3:** imported counts equal the Phase 0 snapshot; two browsers editing different blocks of one visit keep both edits; cut the network mid-typing, the badge shows unsaved and flushes on reconnect; no full-snapshot POSTs in the network tab; check egress on the Supabase usage page after a day.
- **Phase 4:** 10 rapid edits produce 1 sheet write; a restart mid-backlog still drains it; no sheet rows are deleted; a sync with `fullName:"a"` and no PRN deletes nothing.
- **Phase 5:** decrypt the backup artifact and run `pg_restore --list`; the weekly restore test passes.
- **Secrets:** `git log -p | grep -E 'BEGIN PRIVATE|gsk_'` is empty after the history purge; a Supabase query with only the publishable key returns 0 rows on `patients`.

---

## 15. Risks and open questions

1. **Does the Railway service have a volume?** If not, server-side patient data has been resetting on deploys, and the Google Sheet and doctors' browsers are the only other copies. Check before anything else.
2. **Is the Mumbai Supabase project created?** `PROGRESS.md` says no; `.env` suggests a password exists.
3. **Free tier for paying patients is thin:** no backups beyond the ones you build (up to a day of changes can be lost), and a pause risk. Move control to Pro first, then any cell holding paying clinics.
4. **Cold starts:** the 143 MB repertory in the image may make Cloud Run's first request slower than the 1–3 s estimate. Measure it.
5. **Ticket delay:** a staff member removed from a clinic keeps access until their last cell ticket expires (up to 15 minutes). Test it.
6. **Column count conflict:** `AGENTS.md` says 32 while the other repo docs say 35; resolve against the code.
7. **Sheets worker with several replicas** is safe only with `skip locked`; keep one replica until it's added.
8. **All data is online:** if a clinic's internet is down the app can't load. The unsaved-changes queue covers short drops; clinics should keep a mobile hotspot.
9. **Account suspension or outage:** if Supabase suspends or loses one account, that account's clinics go offline. If it acts on all accounts at once (for example, by linking them), every cell and the spare go down together. Mitigation: backups live on Google Drive, outside Supabase, and can be restored into the spare or into any Postgres (including one paid project), then the registry is pointed at it (section 9.8). Practise this restore once before real patients depend on it.
10. **Schema drift between cells:** if a migration lands on A but not B, the app breaks for B's clinics. `db.yml` must stop the deploy when any cell fails.
11. **Supabase changes the free tier:** Supabase could change what counts as inactive, reduce the free limits, or change how imported signing keys work. Mitigation: upgrade the affected cell to Pro; the cell design keeps that a per-cell decision. If key import stops working, tickets fall back to each cell's legacy JWT secret (section 9.11).
12. **Egress is estimated, not read:** Supabase documents no API for egress, so the egress meter is an estimate checked against the dashboard weekly. Treat its alerts as early warnings and keep the Supabase quota emails forwarded.
13. **Not reviewed:** the UI components, the AI prompts, and WhatsApp bot logic beyond the routes. This document does not certify them.

---

## 16. Glossary

| Term | Meaning |
|---|---|
| **EMR** | Electronic medical record |
| **PRN** | Patient registration number, unique per clinic |
| **OPD** | Outpatient department; the day's queue of visits |
| **SaaS** | Software online, used in a browser |
| **CDN** | Servers near users that keep copies of the website |
| **API** | The server's menu of requests the app can make |
| **JWT / token** | A signed digital pass proving who you are, sent with every request |
| **RLS** | Row-level security: database rules deciding which rows each user may see |
| **Cell** | One Supabase project holding the complete data of a group of clinics (section 9) |
| **Control project** | The small Supabase project with logins and the clinic → cell directory; holds no patient data |
| **Cell ticket** | A 15-minute token signed by the server that lets one person use one clinic in one cell |
| **Docker container** | A sealed box with code and everything it needs, so it runs the same everywhere |
| **Scale to zero** | The server turns off when idle, so you pay nothing |
| **Revision / rollback** | Each deploy is saved and you can switch back instantly |
| **Webhook** | Another service calling your server when something happens |
| **Realtime / Broadcast** | The server pushes changes to open screens |
| **Migration** | A versioned file that changes the database structure safely |
| **CI/CD** | Automatic test and deploy on every push |
| **PWA** | A website that can be installed with its own icon and window |
| **Egress** | Data sent out of a provider's network (some charge for it) |
| **DPDP Act 2023** | India's Digital Personal Data Protection Act |
| **PITR** | Point-in-time recovery: restore the database to any moment (Supabase Pro) |
