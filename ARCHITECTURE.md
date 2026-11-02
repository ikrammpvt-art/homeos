# HomeoOS Architecture & System Guardrails

> **FOR ALL AI AGENTS & DEVELOPERS:** read this before changing code or the database.
> HomeoOS holds real patients' clinical records. Clinic isolation, one-row-per-visit and no data loss come before speed.
>
> Rewritten 2026-10-23 for the **new stack on branch `jkexp`**. The old Railway app (branch `main`, JSON files in `data/tenants`,
> home-made login) is a separate, live track: **never touch it and never merge `jkexp` into `main`.**
> Day-to-day status, code map, env vars and gotchas: `memory.md`. Full target design: `ARCHITECTURE_TARGET.md`. Security register: `securityaudit.md`.

---

## 1. The four layers

```
┌───────────────────────────────────────────────────────────────┐
│ 1. Browser app (React + Vite + TypeScript + Tailwind, src/)    │
│    Hosted on Cloudflare. Signs in with Supabase Auth and       │
│    reads/writes clinic rows DIRECTLY in Supabase with the       │
│    user's own session. Keeps no patient data in localStorage   │
│    (only the per-patient repertory clipboard, wiped on sign-out)│
└───────────────┬───────────────────────────┬────────────────────┘
                │ Supabase JS (RLS decides)  │ HTTPS + Bearer token
                ▼                            ▼
┌──────────────────────────────┐ ┌────────────────────────────────┐
│ 2. Supabase (Mumbai)          │ │ 3. API server (Node 22, server/)│
│    Postgres + Auth + Storage  │ │    Google Cloud Run (Mumbai).   │
│    The source of truth.       │ │    Only what needs secrets or   │
│    Row-level security is the  │ │    heavy work: repertory search,│
│    wall between clinics.      │ │    AI voice, Sheets worker,     │
│    supabase/migrations/       │ │    staff + admin routes, cron.  │
└───────────────┬──────────────┘ └───────────────┬────────────────┘
                │ secret key (server only)        │
                └──────────────┬──────────────────┘
                               ▼
              ┌──────────────────────────────────┐
              │ 4. Google Sheets (one-way mirror) │
              │    Server copies visits out. Never│
              │    read back, never the truth.    │
              └──────────────────────────────────┘
```

Also: SQLite repertory (`data/homeopathy_master.db.gz`, 178,815 rubrics, unpacked at image build), encrypted backups (`scripts/backup-*.mjs`), GitHub Actions (checks, backup, keep-alive).

---

## 2. The 5 inviolable laws

### Law 1: Absolute multi-tenant isolation
- Every patient, visit, prescription, certificate, message and photo belongs to exactly one clinic: `clinic_id` (uuid) on the row. The human-readable `clinic_code` (for example `PEACE`) is a label, never the security boundary.
- **The database enforces it** with row-level security (`is_member()`, `is_clinical()`, `member_role()` in `supabase/migrations/`). The browser app and the server are not trusted to enforce it. Never write a policy with `USING (true)`.
- Non-owner doctors can never see, change or sync the `PEACE` clinic or the owner's master spreadsheet. Platform admins live in the `platform_admins` table (never an email list in code). Admins see people and clinics, never medical records. The admin patient finder (migration 0013) returns only clinic, PRN, name, phone and doctors; it goes through guarded `admin_private` functions that re-check admin status and write the admin log first. Medical-record viewing for admins is a later, role-gated chunk (Reader / Access manager).
- The server decides the clinic from the verified token and the `clinic_members` table (`server/authGate.js`), never from a value the client sends.
- A person who is not a platform admin cannot use any clinic data until they enter their one-time activation PIN (`is_activated()` is inside every clinic rule). Suspended people are refused at the database (`suspended_users`).
- No delete policies exist for browsers. Deleting data (admin Remove / Wipe) is a logged server action with typed confirmation. One owner-approved exception (2026-11-03): an owner or doctor may permanently delete one visit of their own clinic through the database function `delete_visit` (migration 0016); it is audited and removes that visit's Sheet row.

### Law 2: Google Sheets, one visit = exactly one row, 43 columns (A to AQ) plus hidden key
- Layout v2 (`LAYOUT_VERSION=2`): section bar in row 1, headers in row 2, data from row 3. **43 visible columns A–AQ + hidden `Row Key` in AR** (44 total).
- Columns, in order (`TAB_HEADERS` in `server/sheetsMirror.js`): Date & Time (IST), Visit Type (New / Follow-up), PRN, Client Full Name, Age, Gender, Phone, City, Address, Blood Group, Occupation, Marital Status, Referred By, Visit #, OPD Token, Chief Complaints, Associated Complaints, Family History, Past Disease History & Pattern, Ongoing Medicine, Sexual & Surgical History, Turning & Triggering Points, Physical Generals (Appetite / Thirst / Thermals / Sleep / Sweat), Mind & Emotional Dispositions, Prescribed Medicines & Potency, Dosage & Instructions, Vitals (BP / Pulse / Wt / BMI / SpO2), Investigation & Diet Advised, Doctor Notes & Case Review, Summary of Case & Rubrics, Fees Charged (INR), Voice Audio Transcript & Totality, Before Case Taking, After Case Taking, Instructions to Follow, Treating Doctor, OPD Status, Date of Birth, Registration Date, Email, Follow-up Date, Referred To, Entered By (who typed).
- Tabs: the doctor visit tab, `Patients` (19 visible + hidden `Record ID` + hidden key), `Certificates` (12 visible + hidden `Record ID` + hidden key) and `Read me`. `ensureLayout` upgrades an old v1 sheet by inserting the missing section row; `ensureReadMe` writes the guide.
- Row key = normalized PRN + visit number (`rowKey`, `normalizePrn`). The worker (`sheetsWorker.js`) updates a row in place (`buildRow` merges the existing row) or appends one only when the key is new. Patient and certificate rows use the same rule by PRN / record id. **It never deletes a row** and never matches by name, with one owner-approved exception: the row of a visit a doctor deleted on purpose is removed by exact PRN + visit number (`sheetsDeletions.js`).
- Writes use RAW mode so patient text can never run as a formula. The key columns are hidden from the normal view (the sheet owner can unhide them).
- Never create a second row for the same visit. Never split registration and consultation into two rows.

### Law 3: One source of truth
- **Supabase Postgres is the truth.** Google Sheets is a one-way copy made by the server worker. The browser keeps nothing that is not also in the database (the rubric clipboard is working state, keyed per clinic + patient, wiped on sign-out: `src/utils/rubricClipboard.ts`).
- Numbers are assigned by the database, not the browser: PRN (4-digit padded, unique per clinic), visit number, OPD number (per clinic per day). Rows get client-made UUIDs. New rows INSERT, existing rows UPDATE (never upsert: the numbering triggers fire on insert).
- Never edit an applied migration; add the next numbered file. Generated columns must be immutable.

### Law 4: Name and identifier safety
- Build a full name only with the shared helper `formatFullName` (`src/utils/names.ts`), which is
  `[title, firstName, middleName, surname].filter(Boolean).map(s => String(s).trim()).filter(Boolean).join(' ')`. Never string-interpolate (`${title} ${first} ${middle} ${last}` leaves a double space when the middle name is empty). The server builds names the same way (`join` in `sheetsMirror.js`).
- Compare PRNs with `normalizePrn` / `prnMatches` (`src/utils/prn.ts`, `server/sheetsMirror.js`), phones by their 10 digits.
- Age is worked out from the date of birth (`src/utils/age.ts`); the saved age is only a fallback. Never invent a date of birth or age.

### Law 5: Separation of concerns
- `src/components/` only render and capture input. They do not call `fetch` or the database. Calls go through `src/services/` (`apiClient.apiFetch` for every `/api` call, `clinicDataService`, `photoStorageService`, ...), and clinic state lives in `src/context/` (`ClinicContext` + `useClinicSync`).
- Pure logic goes in `src/utils/` and `src/services/clinicMapping.ts`, with tests (`npm test`).
- `server/` holds everything secret: the auth gate, admin and staff routes, Sheets, AI keys. No secret has a default value in code (`server/env.js`).

---

## 3. Security rules that are never relaxed
1. Every `/api/*` route needs a verified Supabase token, except `/api/health` and the signed WhatsApp webhook. Default-deny by role.
2. No secrets in git. `scripts/secret-scan.mjs` must stay clean. Old keys in history are an open item (O-01).
3. Admin actions are logged **first**; if the log fails, nothing changes.
4. After any change to auth, database rules, headers, secrets, logging or dependencies: update `securityaudit.md` and run the suites in section 5.
5. Installs use `npm ci --ignore-scripts`. The Docker base image is pinned to an exact Node 22 patch + digest.

---

## 4. Directory guide

```
src/components/   screens (OPD desk, case paper, patient master, repertory, admin panel, ...)
src/context/      AuthContext, ClinicContext (+ useClinicSync), SecurityContext, ThemeContext
src/services/     apiClient, supabaseClient, clinicDataService, clinicMapping, photo, repertory, ...
src/utils/        age, names, prn, rubricClipboard (pure, unit tested)
server/           authGate, repertoryApi (routes), adminApi, staffAdmin, accessPins, sheets*, env, securityHeaders
supabase/migrations/   0001..0011 (never edit an applied one)
scripts/          rls-check, auth-gate-check, sheets-sync-check, backup-*, secret-scan, preflight, seed-admins, set-pin
deploy/ + DEPLOY.md    Cloud Run script, Cloudflare worker, owner deploy guide
.github/workflows/     checks, backup, keep-alive, sheets-sync, deploy-server (off until enabled)
```
`server/clinicDataService.js`, `auditService.js` and `supabaseClient.js` are the old JSON-file layer. Only the parked WhatsApp service still uses them; do not build on them (securityaudit O-15).

---

## 5. Checklist before finishing any change
- [ ] **Isolation:** can a user of clinic A, a receptionist, a suspended or un-activated person reach clinic B's data? Must be no. Run `npm run rls-check` and `npm run auth-gate-check` after any database or server-gate change.
- [ ] **One row per visit:** does the Sheets path still update in place and never delete? (`npm run sheets-sync-check`)
- [ ] **Names / PRN / age:** shared helpers used, no string interpolation, no invented defaults.
- [ ] **Tests and build:** `npm test`, then `npx -p node@22.23.4 npm run build` with zero errors. Node 22.23.4 or newer 22.x only.
- [ ] **Notes:** update `memory.md`, `changes.md` (and `securityaudit.md` for security changes). Stay on `jkexp`.
