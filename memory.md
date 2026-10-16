# HomeoOS: AI memory (read this instead of scanning the repo)

Compact context for AI agents. Last updated 2026-10-14, branch `jkexp`. Human-friendly history is in `changes.md`. Full target design is in `ARCHITECTURE_TARGET.md` (775 lines; read only the section you need). Rules in `AGENTS.md` and `ARCHITECTURE.md` still apply.

## 1. What it is
Web EMR for classical homeopathy clinics in India (live at homeos.in): patient registration (Form 22), OPD queue, 12-tab case paper, 178k-rubric repertory, AI voice case taking (Hindi/Marathi/English), WhatsApp desk, certificates, prescriptions, Google Sheets mirror. Roles: owner, doctor, receptionist (patients only reply on WhatsApp).

## Status as of 2026-10-13
- The `jkexp` branch is being prepared for the new stack and is intentionally kept separate from the RailWay `main` live deployment.
- `npm run build` passes under Node 22 (`npx -p node@22 npm run build`).
- Local Git identity has been configured globally, and the configured values were verified. This resolves VS Code's missing commit identity warning.
- No file-level code change was needed; Git identity is a local machine setting.

## 2. Two tracks (most important fact)
| Track | State | Rule |
|---|---|---|
| **LIVE** | Railway (project `sanjeevani-homeocare`), deploys from branch `main`, JSON files in `data/tenants/`, home-made auth | **Do not touch. Never merge/push `jkexp` to `main`.** Owner will retire it only after the new stack works |
| **NEW (being built)** | Cloudflare Pages (site) + Supabase Mumbai (data/auth/storage/realtime) + Cloud Run Mumbai (secrets/heavy work) + GitHub Actions | Built fresh on branch `jkexp`, following `ARCHITECTURE_TARGET.md`. Starts empty; live data imported once at cutover, nothing writes back to live |

Why not merge: the `Dockerfile` does `COPY . .` and relies on a prebuilt `dist/` and tracked data JSON. `jkexp` untracks both, so deploying it to Railway would break the live app.

## 3. Stack
React 18 + Vite + TypeScript + Tailwind (src/), Node ESM server (server/, no framework, one `if` chain in `repertoryApi.js`), SQLite repertory via `node:sqlite` (`data/homeopathy_master.db.gz` -> 143 MB db, 178,815 rubrics, 2,477 remedies, FTS5), Supabase JS, Docker (`node:22`). **Needs Node 22** (this dev machine has Node 18; build with `npx -p node@22`). Scripts: `npm run dev` (vite), `npm run build` (`tsc && vite build`), `npm start` (`node server/prodServer.js`).

## 4. Code map
- `src/components/` ~30 screens: OpdDesk, CasePaper, PatientMaster, RadarRepertoryDesk, AiVoiceCaseTakingModal, WhatsAppDeskModal, CertificatesDesk, PatientTimelineTrajectory, LoginScreen/LoginModal, StaffAccessModal, GoogleSheetsCrmModal, etc.
- `src/context/`: `AuthContext` (Supabase Auth session + `clinic_members` lookup; user has `isOwner`, `isPlatformAdmin` (server-confirmed via `/api/admin/me`); no master keys/PINs), `ClinicContext` (all clinic state; **server save/load removed, data is localStorage-only until chunk 7**; keep exported names when rewriting), `SecurityContext` (idle sign-out only), `ThemeContext`.
- `src/services/`: `supabaseClient` (browser client, publishable key; module-level token/clinic/admin cache), `apiClient` (`apiFetch`/`getAuthHeaders`: use for every /api call), repertoryService, whatsappService, photoStorageService, googleSheetsSyncService, hindiCaseSynthesizer (has fake-case fallback to remove), caseTimelineSynthesizer, transliteration.
- `server/`: `prodServer.js` (static + boot), `repertoryApi.js` (1752 lines, every route), `clinicDataService.js` (JSON tenants; still used by whatsappCloudService and the Sheet link; to delete), `googleSheetsService.js` (Sheets sync; fuzzy-match deletes; to replace by worker), `aiVoiceSynthesizer.js` + `groqWhisperService.js` (AI voice), `whatsappCloudService.js`, `supabaseClient.js` (old sync), `authGate.js` (new, chunk 5: token check, roles, Meta signature, CORS), `auditService.js` (JSON, to replace by DB audit_logs), `supabaseSchema.sql` (UNSAFE `USING (true)` policies, never apply), **`env.js` (new, see 6)**.
- `data/`: `homeopathy_master.db.gz` (tracked), tenant/credential JSON (now untracked, still on disk).

## 5. Invariants (never break)
1. Every patient/visit/prescription/note belongs to one `clinic_code` (new stack: `clinic_id`). Non-owner doctors can never touch clinic `PEACE` or the owner's master sheet. Platform admins live in the `platform_admins` table (server-checked; never an email list in code). Intended admins: `penguin123ai@gmail.com`, `ikrammpvt@gmail.com`, `ekramqureshi@gmail.com`. Master repertory edits, `sheet-config`, `sync-to-google-sheet` and the master sheet are admin-only.
2. Google Sheets: one visit = exactly one row, **35 columns A to AI** (`DOCTOR_TAB_HEADERS`, `server/googleSheetsService.js`). Earlier docs said 32; that was wrong and is fixed. Update in place using `mergeVal`; normalizers `normalizePrn` (strip leading zeros), `normalizeName` (strip Mr./Dr., collapse spaces), `normalizePhone` (10 digits). Never append a second row for a visit.
3. Names: `[title, firstName, middleName, surname].filter(Boolean).map(s => String(s).trim()).filter(Boolean).join(' ')`. Never string-interpolate (double spaces).
4. Source of truth: database first, Sheets is a one-way mirror, localStorage only a temporary cache.
5. UI components do not call fetch/DB directly; use services/context.
6. `npm run build` must pass with zero errors before finishing any task. Explain files before structural changes.

## 6. Secrets policy (as of chunk 2)
No secret may have a default value in code. `server/env.js`: `requireEnv(name)` throws if missing; `optionalEnv`; `getGoogleServiceAccount()` reads `GOOGLE_SERVICE_ACCOUNT_JSON` (raw or base64 JSON).
Env vars the code now needs: `GROQ_API_KEY` (required on use), `GEMINI_API_KEY` (missing -> offline AI mode), `GOOGLE_SERVICE_ACCOUNT_JSON`, `WHATSAPP_APP_SECRET` (verifies Meta webhook signature; unset = webhook POSTs rejected), `ALLOWED_ORIGINS` (optional, comma list; default homeos.in + localhost in dev), `SUPABASE_A_URL/_PUBLISHABLE_KEY/_SECRET_KEY` (now read by authGate; unset = every API call 503). `JWT_SECRET` is gone. `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`. The WhatsApp config route no longer returns the verify token. **The old keys are still in git history and still valid; revoke them when Railway is retired.** `.env` is gitignored; never print its values.
New Supabase naming (section 12 of target doc): `SUPABASE_A_REF/_URL/_PUBLISHABLE_KEY/_SECRET_KEY/_DB_URL`. `authGate.js` and the test scripts read the new names; the old sync code (`supabaseClient.js`) still reads the old ones.

## 6b. Schema facts (0001_init.sql)
Tables: clinics(code unique `^[A-Z0-9_-]{1,32}$`), clinic_members(role owner|doctor|receptionist), hosted_clinics, clinic_counters, patients(prn text, data jsonb, generated phone_digits/full_name), visits(vitals/case_history/prescriptions/notes jsonb, visit_no, opd_no, sheet_synced_at), certificates, whatsapp_messages, audit_logs (insert-only, changed field names only). Triggers: updated_at, hosted-clinic guard, PRN (`lpad` 4 digits via `next_counter`), visit_no (row-locks patient), OPD no per clinic per date, audit. `create_clinic(code,name)` RPC makes clinic + owner membership. Receptionist: patients+visits only; certificates, WhatsApp, audit: owner/doctor only. No delete policies. Bucket `patient-photos` private, path `clinic_id/patient_id.jpg`. Staff membership rows are added by the server (secret key). Triggers that touch tables/functions browsers cannot access must be `security definer` (learned from the leak test). Never edit an applied migration; add the next number. Generated columns must be immutable (no `concat_ws`).

## 7. Target design in 15 lines (details: `ARCHITECTURE_TARGET.md`)
- Browser writes directly to Supabase with the user's session; RLS enforces clinic isolation. Cloud Run only for repertory, AI voice, WhatsApp webhook, Sheets worker, staff admin (`POST /api/staff`).
- Stage 1 (now): one Gmail, two free Mumbai projects (live + test), single-project build but "cell-ready": every row has `clinic_id`, one `cellFor(clinicId)` function picks the DB, `hosted_clinics` guard trigger. Cell/control multi-project design (sections 9.1 onward) is NOT built now.
- Tables: clinics, clinic_members, patients (`UNIQUE(clinic_id, prn)`), visits (jsonb block per clinical section, `visit_no`, `opd_no`, `sheet_synced_at`), certificates, audit_logs (insert-only), whatsapp_messages. No delete policies. PRN/visit/OPD numbers assigned by a DB trigger with advisory lock. Client-generated UUIDs; writes are upserts.
- Photos: private Storage bucket, ~25 KB each, never in the DB. Realtime only on patient add / visit create / status change.
- Auth: Supabase Auth (Google, email OTP, password). Delete master keys, PIN `1234`, `/api/auth/token`, default `<name>123` passwords.
- Backups: weekly `pg_dump` + daily changes, age-encrypted to Google Drive, weekly restore test. Keep-alive heartbeat every 12 h (free projects pause after 7 idle days).

## 8. Known problems in the LIVE code (fix only in the new stack)
No auth gate on routes; clinic taken from client-sent code; `/api/auth/token` mints tokens for anyone; master keys/PIN 1234/plaintext passwords; open takeover routes (`clinics/register`, `update-staff`, `update-sheet`, `GET /api/clinics`); unsigned WhatsApp webhook; Sheets upsert deletes rows on fuzzy name match; boot-time delete in `prodServer.js:176`/`supabaseClient.js`; CORS `*`, role from spoofable header; path traversal via stored clinic code; fake offline AI cases in `hindiCaseSynthesizer.ts`. Full list with line refs: target doc section 8.1.

## 9. Roadmap and status
| Chunk | Work | Status |
|---|---|---|
| 1 | Phase 0: create Mumbai Supabase projects, local `.env`, safety copy of live sheet | **Owner's task, partly done**: project ref `unnoncqkjzyzkfvrwlfs` exists in `.env`, healthy, Postgres 17.11. Region confirmed Mumbai. This project now has the 0001 schema. Second project and Sheet copy not confirmed |
| 2 | Remove hardcoded secrets, untrack build/patient data, fix 35-col docs | **Done on `jkexp`, uncommitted**, build passes |
| 3 | Phase 1: `supabase/migrations/0001_init.sql` | **APPLIED** to project `unnoncqkjzyzkfvrwlfs` (region confirmed Mumbai `ap-south-1`): 9 tables, RLS on all 9, 18 policies, bucket `patient-photos`. Anonymous (publishable key only) read of `patients` is denied. Single-project RLS uses `clinic_members` lookup (`is_member()`); cell tickets deferred. **Next: chunk 4 leak test** |
| 4 | RLS leak test `scripts/rls-check.mjs` (`npm run rls-check`, loads env: `set -a; . ./.env; set +a`) | **Done: 28 passed, 0 failed** on `unnoncqkjzyzkfvrwlfs`. Creates fake users/clinics (`@rls-check.invalid`), removes them after. Migrations applied: 0001, 0002 (numbering triggers security definer), 0003 (guard trigger security definer). **Next: chunk 5 server auth gate** |
| 5 | Phase 2a: server auth gate, delete open routes/master keys/PIN | **Done** (uncommitted): `server/authGate.js` verifies Supabase tokens (`/auth/v1/user`) and loads `clinic_members` (role + clinic) with the secret key; default-deny roles (receptionist blocked everywhere); PEACE-owner-only for rubric add/bulk-import, sheet-config, sync-to-google-sheet, and master sheet id. `npm run auth-gate-check` 40/40. **Frontend login is broken until chunk 6.** Next: chunk 6 |
| 6 | Phase 2b: Supabase Auth login in the app + platform admin | **Done** (uncommitted): migration 0004 `platform_admins` APPLIED; `server/adminApi.js` (`/api/admin/*`, read-only), `staffAdmin.js` (`/api/staff`), `supabaseAdmin.js`; browser: `supabaseClient.ts`, `apiClient.ts` (`apiFetch`), `AuthContext` rewritten, `AuthPanel`/`LoginScreen`/`ClinicSetupScreen`/`StaffAccessModal`/`AdminPanel`. `auth-gate-check` 72/72, `rls-check` 28/28, build OK, UI flow tested in the browser (sign in, create clinic, add staff, receptionist 403, admin panel). **Not tested: Google sign-in, email confirmation/SMTP.** The 3 admins (penguin123ai@, ikrammpvt@, ekramqureshi@gmail.com) must sign up, then `npm run seed-admins -- <emails>`. Next: chunk 7 |
| 7 | Phase 3: ClinicContext per-row writes, import live data via `import_legacy` | |
| 8 | Phase 4: Sheets background worker | |
| 9 | Phase 5: backups, CI, keep-alive | |
| 10 | Phase 6: Cloudflare Pages + Cloud Run, retire Railway, revoke old keys, purge git history | |

## 10. Working agreements with the owner
Owner is a beginner: work in small chunks, give a plain step-by-step guide, wait for their report before the next chunk. No bluffing: say what was not verified. Do not touch Railway or `main`. Ask whether antislop applies (AGENTS.md) before UI/copy/comment work. Commit only when asked; commit trailer: `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## 10b. Auth gate rules (chunks 5 and 6)
Every `/api/*` needs `Authorization: Bearer <Supabase access token>` except `/api/health` and `/api/whatsapp/webhook` (GET verify token must be non-empty; POST needs valid `X-Hub-Signature-256`). `req.auth` = {userId,email,name,clinicId,clinicCode,clinicName,role}. A user in several clinics may pick one with `X-Clinic-Code`, only among their memberships. Default roles: owner+doctor. Deleted routes: auth/*, clinics/*, clinic-data, whatsapp/simulate-incoming. `run-followups` is POST only and limited to the caller's clinic. Audio is fetched with the header and played from a blob URL. `/api/staff` (GET/POST, `/remove`) is owner-only and always acts on the caller's own clinic. `/api/admin/*` is platform-admin only (admins with no clinic get NO_CLINIC on per-clinic routes). Dev: `vite.config.ts` loads `.env` into `process.env` so the API sees `SUPABASE_A_*`. Browser needs `VITE_SUPABASE_URL` + `VITE_SUPABASE_PUBLISHABLE_KEY` (already appended to local `.env`).

## 11. Gotchas
- Build under Node 18 fails (`styleText`); use Node 22.
- `vite.config.ts` imports server code at build time with NODE_ENV=production, so module top-level code must not throw on missing env (that is why `tokenService` checks lazily).
- Repertory scoring: grade 1 to 4 points times clipboard weight, ranked by `is_eliminated ASC, symptoms_covered DESC, total_score DESC`.
- Doc claims to re-check before relying on them: Supabase free-tier limits, Gmail SMTP daily limit.
