# HomeoOS Architecture & System Design Guide

> **CRITICAL DIRECTIVE FOR ALL AI AGENTS & DEVELOPERS:**
> Read this document completely before modifying any file in this codebase.
> HomeoOS is a live clinical homeopathy SaaS serving real clinics and doctors. 
> Strict multi-tenant isolation, clinical data totality, and error-free operation are paramount.

---

## 1. System Overview & The 4 Data Layers

HomeoOS connects four distinct data layers. Understanding how they communicate prevents data pollution, duplicate rows, and cross-clinic leaks.

```
┌─────────────────────────────────────────────────────────────┐
│ 1. Frontend Client (React 18 + Vite + Tailwind CSS)         │
│    • In-memory State & React Context (ClinicContext)        │
│    • Temporary Offline Resilience (Browser LocalStorage)    │
└──────────────────────────────┬──────────────────────────────┘
                               │ HTTP / JSON API
                               ▼
┌─────────────────────────────────────────────────────────────┐
│ 2. Backend Server (Node.js ESM + Railway Cloud)             │
│    • REST Endpoints & Authentication (server/repertoryApi.js)│
│    • Multi-Tenant Router (server/clinicDataService.js)      │
└──────────────┬──────────────────────────────┬───────────────┘
               │                              │
               ▼                              ▼
┌──────────────────────────────┐┌──────────────────────────────┐
│ 3. Database Layer            ││ 4. CRM & Mirror Layer        │
│    • Master Repertory SQLite ││    • Google Sheets (Service  │
│      (178k Rubrics DB)       ││      Account OAuth2 JWT)     │
│    • Tenant PostgreSQL       ││    • Doctor's Private Sheet  │
│      (Supabase Cloud RLS)    ││    • Owner Master Backup     │
└──────────────────────────────┘└──────────────────────────────┘
```

---

## 2. The 5 Inviolable System Laws

### Law 1: Absolute Multi-Tenant Isolation
- **Rule:** Every patient, OPD visit, prescription, and certificate MUST have a `clinic_code` (e.g. `PEACE`, `SANJEEVANI`, `CLN519`).
- **Owner vs. Doctor:**
  - Owner emails (`ikrammpvt@gmail.com`, `ekramqureshi@gmail.com`) own the master clinic `PEACE` and default master Google Sheet.
  - External doctors (non-owners) are strictly locked into their own clinic workspace.
  - Non-owners start with **0 patients**, receive `directUrl: null` until they connect their own Google Sheet, and can **never** see, read, or write to `PEACE` or the owner's master sheet.
- **Enforcement:**
  - Frontend: `ClinicContext.tsx` strictly isolates `homoeo_tenant_${clinicCode}_patients`.
  - Backend: `clinicDataService.js` routes all reads and writes to `data/tenants/${clinicCode.toLowerCase()}.json`.

### Law 2: Google Sheets Single-Row 35-Column Totality
- **Rule:** Every patient visit is represented by **EXACTLY ONE ROW** in the doctor's tab. Never split registration and consultation into two rows.
- **The Canonical 35 Columns (A to AI):**
  `[0: Date & Time, 1: Visit Type, 2: PRN, 3: Client Full Name, 4: Age, 5: Gender, 6: Phone, 7: City, 8: Address, 9: Blood Group, 10: Occupation, 11: Marital Status, 12: Ref By, 13: Visit #, 14: OPD Token, 15: Chief Complaints, 16: Associated Complaints, 17: Family History, 18: Disease History & Pattern, 19: Ongoing Medicine, 20: Sexual & Surgical History, 21: Turning & Triggering Points, 22: Physical Generals, 23: Mind Dispositions, 24: Prescribed Medicines & Potency, 25: Dosage & Instructions, 26: Vitals, 27: Investigation & Diet Advised, 28: Doctor Notes & Review, 29: Summary & Rubrics, 30: Fees Charged, 31: Audio Transcript, 32: Before Case Taking, 33: After Case Taking, 34: Instructions to Follow]`
- **Smart In-Place Upsert:**
  - Registration (Form 22) creates/updates Row for Visit #1 (Initial).
  - Case Paper consultation merges into that **same existing row** in place via `updateRow`.
  - Field merging (`mergeVal`) combines registration demographics + consultation clinical data so all 35 columns are populated.
- **Normalizers:**
  - Always use `normalizePrn(prn)` (strips leading zeros: `"0001"` -> `"1"`).
  - Always use `normalizeName(name)` (strips `Mr.`, `Dr.`, collapses spaces: `"Mr. ekram  qres"` -> `"ekram qres"`).
  - Always use `normalizePhone(phone)` (matches 10 digits).
- **Auto-Deduplication:**
  - If duplicate rows exist for the same patient and visit, merge the data into the primary row and delete redundant duplicate rows via `deleteMultipleRows`.

### Law 3: Clean Single Source of Truth
- **Database (Supabase / Tenant Storage)** is the primary operational source of truth.
- **Google Sheets** is an automated CRM export/mirror and backup. It receives data from the server.
- **Browser LocalStorage** is temporary offline cache. When the server responds, server data takes precedence.

### Law 4: Name & Identifier Safety
- Never construct full names using simple string interpolation like `${title} ${firstName} ${middleName || ''} ${surname}` because an empty middle name causes a double space (`"Mr. ekram  qres"`).
- **Always use the safe formatter:**
  ```javascript
  const cleanName = [title, firstName, middleName, surname]
    .filter(Boolean)
    .map(s => String(s).trim())
    .filter(Boolean)
    .join(' ');
  ```

### Law 5: Modular Separation of Concerns
- **UI Components (`src/components/`)**: Only render interfaces and capture doctor inputs. Do not write raw HTTP fetch requests or direct database mutations inside UI components.
- **Services (`src/services/`)**: Centralize all communication (Google Sheets sync, AI Voice synthesizer, export services).
- **Context (`src/context/`)**: Maintain reactive client-side state with synchronous ref lookups (`patientsMapRef`) to eliminate race conditions.
- **Server (`server/`)**: Maintain security, authentication, tenant isolation, and Google Sheets OAuth2 Service Account JWT handling.

---

## 3. Directory Structure Guide

```
homopathy saas/
├── server/                       # Node.js ESM backend
│   ├── prodServer.js             # Static production file server
│   ├── repertoryApi.js           # REST API routing & Repertory search
│   ├── clinicDataService.js      # Multi-tenant clinic data storage & Supabase sync
│   ├── googleSheetsService.js    # Google Sheets OAuth2 JWT, 32-col upsert & deduplication
│   ├── aiVoiceSynthesizer.js     # AI Voice consultation case taking & Kent rubric synthesis
│   └── supabaseClient.js         # Cloud PostgreSQL client
├── src/                          # React TypeScript frontend
│   ├── components/               # UI Screens (CasePaper, OpdDesk, PatientMaster, DailyOpdSheet)
│   ├── context/                  # React Contexts (AuthContext, ClinicContext)
│   ├── services/                 # API & Sync Services (googleSheetsSyncService, repertoryService)
│   ├── types/                    # TypeScript interfaces (Patient, OpdVisit, Vitals, etc.)
│   └── data/                     # Mock fallback datasets
├── data/                         # Local server persistent data
│   ├── tenants/                  # Multi-tenant clinic data files (e.g. peace.json, cln519.json)
│   ├── clinics.json              # Clinic master registry and staff credentials
│   └── repertory.db.gz           # Compressed SQLite master repertory database (178,000 rubrics)
├── ARCHITECTURE.md               # THIS FILE: System design and architectural rules
└── AGENTS.md                     # Direct instructions for AI coding assistants
```

---

## 4. Checklist for Future Modifications

Before saving any code changes, every AI assistant and developer must verify:
- [ ] **Multi-Tenant Check:** Does this change preserve `clinic_code` isolation? Can a non-owner doctor ever see or overwrite another clinic's data? (Must be strictly NO).
- [ ] **Duplicate Check:** Does this change cause new rows in Google Sheets instead of updating in place? (Must be NO).
- [ ] **Totality Check:** Are all 35 clinical columns preserved and merged?
- [ ] **Build Check:** Does `npm run build` pass without any TypeScript or Vite bundle errors?
- [ ] **Whitespace Check:** Are all names cleaned with `.filter(Boolean).join(' ')` to prevent double spaces?
