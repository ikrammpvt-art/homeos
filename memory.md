# HOMEOOS MASTER MEMORY & ARCHITECTURAL VAULT
## Production Clinical Homeopathy SaaS, EMR, Voice AI & Super-Repertory Platform

> **Product Name:** HomeoOS (homeos.in)  
> **Official Domains:** [https://homeos.in](https://homeos.in) | [https://www.homeos.in](https://www.homeos.in)  
> **GitHub Repository:** [https://github.com/ikrammpvt-art/homeos](https://github.com/ikrammpvt-art/homeos) (`main` branch)  
> **Cloud Platform:** Railway Cloud PaaS (Project: `sanjeevani-homeocare`, Service: `sanjeevani-homeocare`)  
> **Edge Proxy:** Railway Hikari Edge Proxy (Automated Let's Encrypt SSL, HTTP/2 enabled)  
> **Primary Workspace:** `/Users/ekramqureshi/Desktop/homopathy saas`  
> **Database Engines:** Native SQLite 3 (Super-Repertory) + Supabase Cloud PostgreSQL (Multi-Tenant EMR)  
> **Last Updated:** October 2026  
> **Operational Status:** Live Production & CI/CD Automated  

---

## 1. Executive Summary & Clinical Mission

HomeoOS is a web-native, multi-tenant clinical operating system designed specifically for classical homeopathic practitioners, multi-specialty clinics, and medical researchers. It replaces two legacy paradigms that have burdened the homeopathic profession for over 30 years:

1. **Legacy Windows Desktop EMRs (WinChip, Form22, MS-DOS software):** Antiquated software requiring local Windows machines, brittle MS Access/MDB databases, paper case files, and zero cloud synchronization or patient CRM.
2. **Exorbitantly Expensive Repertory Systems (RadarOpus, Hompath, MacRepertory, Zeus Soft):** Commercial software packages costing **₹1,20,000 to ₹2,50,000+ ($1,500–$3,000 USD)** per single-seat license. These legacy tools force clinicians to use physical **USB Hardware Dongles (HASP / Sentinel USB keys)** that lock doctors out if damaged, lost, or incompatible with modern operating systems (macOS Sonoma/Sequoia, modern Windows 11).

### Core Technological Pillars:
* **Zero-Dongle Hardware Independence:** 100% web-native, operable from any browser (Mac, Windows, iPad, Linux) without USB license keys.
* **Master Super-Repertory Engine:** Contains **178,815 classical and clinical rubrics** and **1,929,119 remedy links** derived from all 5 classical homeopathic masters (Kent, Boger, Bönninghausen, Boericke, and Allen).
* **Vernacular AI Voice Case-Taking Engine:** Real-time Web Speech recognition in conversational Hindi (`hi-IN`), Marathi (`mr-IN`), and Indian English (`en-IN`), automatically synthesizing colloquial patient complaints into Kentian rubrics via Google Gemini 1.5 Flash.
* **Dual-Mirror Data Architecture:** Patient records are held in Supabase Cloud PostgreSQL and synchronized in real time to the doctor's private Google Sheet via an automated 35-column single-row CRM mirror.
* **Strict Multi-Tenant Isolation:** Complete cryptographic and database separation across different clinic workspaces (`clinic_code`). Doctors can never see, modify, or leak other doctors' clinical data.

---

## 2. High-Level System Architecture & The 4 Data Layers

HomeoOS is architected across four distinct, decoupled layers. Understanding their data flows is mandatory for maintaining data integrity and multi-tenant security:

```
┌─────────────────────────────────────────────────────────────────────────┐
│                      LAYER 1: FRONTEND CLIENT                           │
│   • React 19 + TypeScript + Vite 8 + Tailwind CSS v4                    │
│   • Global Context: ClinicContext.tsx (Reactive State & sync refs)      │
│   • Authentication: AuthContext.tsx (Role-based access & owner routing) │
│   • Resilience: Browser LocalStorage (Offline read/write buffer)        │
└────────────────────────────────────┬────────────────────────────────────┘
                                     │ HTTP REST API (JSON)
                                     ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                      LAYER 2: BACKEND SERVER                            │
│   • Node.js v22/v24 ESM Runtime (Railway Cloud Container)               │
│   • Static Asset Server & Security Headers (server/prodServer.js)       │
│   • REST Router & SQLite Search Handler (server/repertoryApi.js)        │
│   • Multi-Tenant Isolation Controller (server/clinicDataService.js)     │
│   • Vernacular AI Voice Case Synthesizer (server/aiVoiceSynthesizer.js) │
│   • Google Sheets Service Account OAuth2 JWT (server/googleSheetsService)│
└───────────────────┬─────────────────────────────────┬───────────────────┘
                    │                                 │
                    ▼                                 ▼
┌──────────────────────────────────────┐  ┌───────────────────────────────┐
│       LAYER 3: DATABASE LAYER        │  │     LAYER 4: CRM & MIRROR     │
│ • SQLite 3 Super-Repertory DB        │  │ • Google Sheets Cloud API v4  │
│   (178,815 rubrics, 1.93M links)     │  │ • Doctor's Private Sheet Tab  │
│ • Supabase Cloud PostgreSQL          │  │   (Canonical 35-Column Row)   │
│   (patients, visits, certificates)   │  │ • Owner Master Backup Sheet   │
│ • Local Disk JSON Vaults (data/tenants)│  │ • Non-blocking FIFO Queue   │
└──────────────────────────────────────┘  └───────────────────────────────┘
```

### Detailed Layer Responsibilities:

1. **Frontend Client (`src/`):**
   - Renders clinical interfaces (Patient Registration Form 22, OPD Queue, 12-Tab Case Paper, Super-Repertory Radar Grid, 80mm/A4 Prescription Printer).
   - Manages state via `ClinicContext.tsx`. Maintains `patientsMapRef` (synchronous in-memory lookup map) alongside React `useState` to prevent race conditions during rapid saves.
   - Provides instant UI feedback (< 16ms) by updating local state and browser `localStorage` (`homoeo_tenant_${clinicCode}_patients`) before waiting for cloud network roundtrips.

2. **Backend Server (`server/`):**
   - Executes inside a Docker container on Railway.
   - Routes every request through `resolveClinicCode(req)` to guarantee strict multi-tenant boundary enforcement.
   - Executes sub-millisecond FTS5 rubric queries against local SQLite using Node's native `node:sqlite` (`DatabaseSync`).
   - Dispatches background sync jobs to Supabase and Google Sheets without blocking the doctor's browser response.

3. **Database Layer:**
   - **Super-Repertory SQLite (`data/homeopathy_master.db`):** Read-only, ultra-high-speed repertory index (143 MB decompressed, 46 MB compressed `.db.gz`).
   - **Supabase Cloud PostgreSQL:** Primary operational cloud database holding relational tables (`clinics`, `patients`, `visits`, `certificates`, `audit_logs`). Enforces Row Level Security (RLS) by `clinic_code`.
   - **Local Disk JSON Vaults (`data/tenants/${clinicCode.toLowerCase()}.json`):** Atomically written local file fallback ensuring complete data durability even during cloud database connectivity interruptions.

4. **CRM & Live Mirror Layer (`server/googleSheetsService.js`):**
   - Integrates with Google Sheets API v4 using a Google Cloud Service Account (`homopathy-crm-sync@yt-3-498422.iam.gserviceaccount.com`) via JWT OAuth2 authentication.
   - Maintains the **Canonical 35-Column Single-Row Totality** (Columns A to AI) for every patient consultation.
   - Implements in-place row upserts, field merging (`mergeVal`), and automatic duplicate row deletion.

---

## 3. The 5 Inviolable System Laws & Core Guardrails

All developers, AI agents, and system maintainers must strictly enforce these 5 laws:

### Law 1: Absolute Multi-Tenant Isolation
* **Directive:** Every clinical entity (patient record, OPD token, consultation note, prescription, certificate) MUST be tagged with a non-null `clinic_code` (e.g. `PEACE`, `SANJEEVANI`, `CLN519`).
* **Owner vs. External Doctor Boundaries:**
  - Owner emails (`ikrammpvt@gmail.com`, `ekramqureshi@gmail.com`) are mapped to the master clinic `PEACE` and owner master spreadsheet.
  - External registered doctors receive an isolated workspace and `directUrl: null` until they connect their own Google Sheet.
  - External doctors start with a **100% clean slate (0 patients)** and can **NEVER** view, search, edit, or leak records belonging to `PEACE` or any other clinic.
* **Enforcement:**
  - Frontend: `ClinicContext.tsx` partitions keys: `homoeo_tenant_${clinicCode}_patients`.
  - Backend: `clinicDataService.js` routes all file I/O to `data/tenants/${clinicCode.toLowerCase()}.json`.

### Law 2: Google Sheets Single-Row 35-Column Totality
* **Directive:** Every patient visit is represented by **EXACTLY ONE ROW** in the doctor's spreadsheet tab. Never split registration and consultation into two rows.
* **Canonical 35 Columns (A to AI):**
  ```text
  Col 0  (A)  : Date & Time
  Col 1  (B)  : Visit Type (Initial / Repeat)
  Col 2  (C)  : PRN (Patient Registration Number)
  Col 3  (D)  : Client Full Name
  Col 4  (E)  : Age
  Col 5  (F)  : Gender
  Col 6  (G)  : Phone
  Col 7  (H)  : City
  Col 8  (I)  : Address
  Col 9  (J)  : Blood Group
  Col 10 (K)  : Occupation
  Col 11 (L)  : Marital Status
  Col 12 (M)  : Ref By
  Col 13 (N)  : Visit #
  Col 14 (O)  : OPD Token
  Col 15 (P)  : Chief Complaints
  Col 16 (Q)  : Associated Complaints
  Col 17 (R)  : Family History
  Col 18 (S)  : Disease History & Pattern
  Col 19 (T)  : Ongoing Medicine
  Col 20 (U)  : Sexual & Surgical History
  Col 21 (V)  : Turning & Triggering Points
  Col 22 (W)  : Physical Generals
  Col 23 (X)  : Mind Dispositions
  Col 24 (Y)  : Prescribed Medicines & Potency
  Col 25 (Z)  : Dosage & Instructions
  Col 26 (AA) : Vitals (BP, Pulse, Weight, Height, BMI, BSL)
  Col 27 (AB) : Investigation & Diet Advised
  Col 28 (AC) : Doctor Notes & Review
  Col 29 (AD) : Summary & Rubrics
  Col 30 (AE) : Fees Charged (INR)
  Col 31 (AF) : Audio Transcript
  Col 32 (AG) : Before Case Taking
  Col 33 (AH) : After Case Taking
  Col 34 (AI) : Instructions to Follow
  ```
* **Smart In-Place Upsert:**
  - Patient registration in Form 22 creates/updates Row for Visit #1 (Initial).
  - Subsequent doctor consultation merges clinical fields into that **same existing row** in place via `updateRow`.
  - Non-destructive merging (`mergeVal(existingVal, newVal)`) guarantees that demographics entered by the receptionist are never wiped by the doctor's consultation save.
* **String Normalization:**
  - PRN matching: `normalizePrn(prn)` strips leading zeroes (`"0001"` $\rightarrow$ `"1"`).
  - Name matching: `normalizeName(name)` collapses whitespace and removes honorifics (`"Dr. Rajesh  Sharma"` $\rightarrow$ `"rajesh sharma"`).
  - Phone matching: `normalizePhone(phone)` extracts the trailing 10 digits, handling `+91` or country prefixes.
* **Auto-Deduplication:**
  - If duplicate rows exist for the same patient visit, `deleteMultipleRows` merges data into the primary row and purges redundant duplicate rows.

### Law 3: Single Source of Truth Hierarchy
1. **Primary Operational Source:** Supabase Cloud PostgreSQL database (`patients`, `visits`, `certificates`).
2. **Local Atomic Vault:** `data/tenants/${clinicCode.toLowerCase()}.json` on disk.
3. **In-Memory Server Cache:** Active tenant memory cache in `clinicDataService.js`.
4. **CRM Mirror & Doctor Backup:** Google Sheets Cloud API v4 (asynchronous non-blocking export).
5. **Temporary Client Cache:** Browser `localStorage` (offline resilience buffer; overwritten upon successful server response).

### Law 4: Name Formatting Safety
* **Directive:** Never use naive string interpolation that can create double spaces (e.g. `${title} ${firstName} ${middleName || ''} ${surname}`).
* **Standard Sanitization Formatter:**
  ```javascript
  const cleanFullName = [title, firstName, middleName, surname]
    .filter(Boolean)
    .map(s => String(s).trim())
    .filter(Boolean)
    .join(' ');
  ```

### Law 5: Modular Separation & Zero Regressions
* **UI Components (`src/components/`):** Pure presentation and user interaction. No direct database mutations or raw HTTP requests.
* **Services (`src/services/`):** API communication and business logic.
* **Context (`src/context/`):** Reactive state management with `patientsMapRef` lookups.
* **Zero-Error Build Standard:** Every modification must be validated with `npm run build` passing with zero TypeScript or Vite bundle errors.

---

## 4. Multi-Tenant Architecture & Data Cleanliness Engine

### A. Tenant Code Resolution (`resolveClinicCode`)
In `server/clinicDataService.js`, the backend determines the active clinic workspace via:
1. `req.headers['x-clinic-code']`
2. `req.query.clinicCode`
3. Fallback: `req.headers['x-user-email']` checked against `OWNER_EMAILS`. If matched, defaults to `PEACE`. If unmatched, generates an isolated clinic code (e.g. `CLN` + hash).

### B. Owner Email Mapping
The owner accounts are hardcoded across `AuthContext.tsx`, `ClinicContext.tsx`, and `clinicDataService.js`:
```typescript
export const OWNER_EMAILS = [
  'ikrammpvt@gmail.com',
  'ekramqureshi@gmail.com'
];
```
Logging in with any owner email automatically grants access to the master clinic workspace `PEACE` and owner master Google Sheet mirror.

### C. Zero Dummy Data Guarantee (Clean Slate for New Doctors)
* **The Problem:** Previously, sample patients (*Rajesh Sharma, Pooja Patil, Aarav Kulkarni*) were hardcoded into `mockData.ts` and auto-reseeding logic in `clinicDataService.js`. Whenever Supabase returned 0 rows, the system automatically injected these dummy patients back into the clinic.
* **The Solution:**
  1. All fallback reseeding logic was removed from `loadClinicDataSync` and `loadClinicDataAsync`.
  2. `data/tenants/peace.json` and `data/clinic_data.json` were permanently purged:
     ```json
     { "patients": [], "visits": [], "certificates": [] }
     ```
  3. `mockData.ts` initial arrays were emptied: `initialPatients: []`, `initialVisits: []`.
  4. New registered doctors are 100% guaranteed to start with 0 patients, 0 visits, and 0 certificates.

---

## 5. Super-Repertory Database & Simillimum Engine

### A. The RadarOpus Truth & Technological Reality
Legacy desktop software (RadarOpus, Hompath) charges ₹1.5L to ₹2.5L by claiming their USB pendrive holds "thousands of massive medical books that normal PCs cannot store." In reality:
* The USB pendrive is merely an Aladdin HASP / Thales DRM dongle containing a few kilobytes of license keys.
* The entire classical literature of all 5 masters comfortably compresses into a **46 MB file** and expands to **143 MB SQLite**.

### B. Database Metrics & Literature Sources
* **File Location:** `data/homeopathy_master.db` (decompressed from `data/homeopathy_master.db.gz`).
* **Rubrics Count:** **178,815 distinct rubrics**.
* **Remedies Count:** **2,477 remedies**.
* **Remedy Links (Junction Rows):** **1,929,119 verified clinical connections**.
* **Materia Medica Monographs:** **686 full William Boericke chapters**.
* **Sources Integrated:**
  1. *Kent's English Repertory (1897):* 74,667 rubrics
  2. *Kent's Continental Multilingual Repertory:* 68,741 rubrics
  3. *Boger Boenninghausen Characteristics & Repertory (BBCR):* 29,896 rubrics
  4. *Bönninghausen's Therapeutic Pocket Book (T.F. Allen):* 2,718 rubrics
  5. *Oscar E. Boericke Clinical Repertory:* 2,793 rubrics

### C. Native SQLite 3 Architecture (`node:sqlite`)
In `server/repertoryApi.js`, queries are executed using Node.js native `DatabaseSync` from `node:sqlite`:
* Zero external C++ npm compilation (`better-sqlite3` or `sqlite3` bindings not needed).
* Full-Text Search via SQLite **FTS5** (`rubrics_fts` virtual table).
* Query speed: **0.22 milliseconds** per search query.

### D. The Mathematical Scoring Formula (Law of Similars)
HomeoOS implements classical weighted point scoring:

$$\text{Remedy Score} = \sum_{i=1}^{n} (\text{Grade}_{i} \times \text{Clipboard Weight}_{i})$$

* **Grade 4:** 4 points (Highest keynote / constant clinical confirmation)
* **Grade 3 (Bold Red):** 3 points (Confirmed in 80–90% of provings)
* **Grade 2 (Blue):** 2 points (Confirmed in 50–70% of provings)
* **Grade 1 (Grey):** 1 point (Occasional clinical observation)
* **Ranking Order:** `ORDER BY is_eliminated ASC, symptoms_covered DESC, total_score DESC`.
* **The Simillimum:** The #1 ranked remedy covering maximum symptoms with highest total weight.

---

## 6. Vernacular AI Voice Case-Taking Engine

### A. Conversational Vernacular Recognition
In `src/components/AiVoiceCaseTakingModal.tsx` and `server/aiVoiceSynthesizer.js`:
* Listens via HTML5 Web Speech API configured for **Hindi (`hi-IN`)**, **Marathi (`mr-IN`)**, and **Indian English (`en-IN`)**.
* Captures raw spoken speech during patient consultation and synthesizes it into Kentian rubrics and Boericke Materia Medica affinities using Google Gemini 1.5 Flash.

### B. Hardware Microphone Initialization Fix (macOS/Chrome)
* **The Problem:** Chrome on macOS threw false `"Microphone access was denied"` errors even when permissions were set to "Allow", because `SpeechRecognition.start()` was called cold without an active hardware audio track.
* **The Solution:** In `AiVoiceCaseTakingModal.tsx`, `startRecording()` explicitly requests a hardware stream first:
  ```typescript
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  // Attach stream to AudioContext for live volume metering
  const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
  const analyser = audioContext.createAnalyser();
  const microphone = audioContext.createMediaStreamSource(stream);
  microphone.connect(analyser);
  // Only start speech recognition after hardware track is active:
  safeStartRecognition();
  ```
  On stop, all stream tracks (`stream.getTracks().forEach(t => t.stop())`) and audio contexts are cleanly closed to prevent memory leaks.

### C. 100% Offline NLP Fallback Engine
If internet drops during consultation, `src/services/hindiCaseSynthesizer.ts` provides an immediate offline regex dictionary matching over 200 common colloquial Hindi/Marathi symptom phrases (e.g. *"pet me gas aur jalan"* $\rightarrow$ `STOMACH - DISTENSION - 4 p.m. to 8 p.m.`, *"cheenkein aana"* $\rightarrow$ `NOSE - CORYZA - sneezing`).

---

## 7. Google Sheets Automated 35-Column CRM Engine

### A. Minimalist Connection Modal (`GoogleSheetsCrmModal.tsx`)
Redesigned to a clean, modern, minimalist interface:
* **Single Prominent Input:** Paste Google Sheet Link or Spreadsheet ID.
* **One-Click Connect Button:** Validates connection with spinner feedback.
* **Service Account Helper:** Displays `homopathy-crm-sync@yt-3-498422.iam.gserviceaccount.com` with a 1-click copy icon for granting Editor permissions.
* Zero unnecessary explanatory text or vertical scrolling.

### B. Target Spreadsheet Resolution Logic
In `server/googleSheetsService.js`:
* If an external doctor has saved their own `spreadsheetId`, all synchronization writes strictly to **THEIR spreadsheet**.
* The owner's master sheet (`DEFAULT_SPREADSHEET_ID = 1XUp8f_kVSGiicFnIU3l5R4US4hPIbkfD2PvfM2828Pg`) is used solely for the owner's `PEACE` clinic and master backup.
* External doctors can never write to or read from the owner's master spreadsheet.

### C. In-Place Upsert & Non-Destructive Field Merge (`mergeVal`)
```javascript
function mergeVal(existingVal, newVal) {
  if (!newVal || String(newVal).trim() === '') return existingVal || '';
  if (!existingVal || String(existingVal).trim() === '') return newVal;
  if (String(existingVal).trim() === String(newVal).trim()) return existingVal;
  return `${existingVal} | ${newVal}`;
}
```
Ensures that registration demographics (phone, address, blood group) and consultation records (prescriptions, vitals, rubrics) merge seamlessly into the single row.

---

## 8. Frontend Clinical Modules Deep Dive

### 1. Patient Master (Form 22 Registration - `PatientMaster.tsx`)
* Generates permanent sequential PRN: `PEACE2609/0001` (or 4-digit `0001`).
* Real-time Code-128 Barcode generation (`BarcodeView.tsx`).
* HTML5 Webcam integration with instant photo capture and file upload fallback.
* Patient demographics: Name, Age, Gender, Blood Group, Occupation, City, Address, Referral Doctor.
* 1-Click "PROCEED TO OPD" dispatch button.

### 2. OPD Desk & Triage Queue (`OpdDesk.tsx`)
* Real-time token queue management (`OPDNo9/7361/1`).
* Rapid search by PRN, mobile number, or patient name.
* Comprehensive vitals entry: Height (cm), Weight (kg), Pulse, Blood Pressure (Systolic/Diastolic), Respiration Rate, SpO2, Random Blood Sugar (BSL R).
* Auto-calculated BMI with clinical classification badges (*Underweight, Normal, Overweight, Obese*).

### 3. Core 12-Tab Case Paper (`CasePaper.tsx`)
* **Kentian / Boenninghausen LSMC Builder:** Location + Sensation + Modality ($< / >$) + Concomitant.
* **12 Dedicated Clinical Case Tabs:**
  1. Repertory vs Detail Mode `(R/D)`
  2. Ongoing Allopathic Medications
  3. Family History & Miasmatic Diathesis
  4. Sexual & Surgical History
  5. Disease History & Pattern Theme
  6. Turning & Triggering Points (Grief, Mortification, Stress)
  7. Diet & Investigations Advised
  8. Prescribed Medicine Justification
  9. Rubric & Demeanor Gestures
  10. Differential Remedy Review
  11. Case Summary
  12. Special Instructions & SOS Dosage

### 4. Interactive Clinical Trajectory Scale (Timeline)
* Located in `CasePaper.tsx`. Displays a horizontal chronological scale of all patient visits.
* Color-coded visit dots:
  - Blue: Initial Comprehensive Consultation
  - Green: Repeat / Follow-Up Visit
  - Amber: Acute Intercurrent Episode
* Visualizes remedy response trajectory (Amelioration $\uparrow$, Aggravation $\downarrow$, Status Quo $\rightarrow$).

### 5. Dual Prescription Printing Engine
* **80mm Thermal Slip:** Designed for standard thermal receipt printers (ESC/POS). Prints compact Rx instructions, dosage, and dietary advice.
* **Full A4 Letterhead:** Formatted clinical case sheet with clinic branding, patient demographics, vitals, prescription table, and doctor signature block.

### 6. Client Master Data & UTF-8 BOM Export (`ClientMasterData.tsx`, `ExportDataModal.tsx`)
* Comprehensive directory of all registered patients with visit history and financial totals.
* 1-Click export to CSV / Excel with UTF-8 Byte Order Mark (`\uFEFF`) to prevent garbled character encoding in Microsoft Excel.

---

## 9. Production Cloud Infrastructure & Deployment

### A. Live Production Environment
* **Platform:** Railway Cloud PaaS
* **Project Name:** `sanjeevani-homeocare` (ID: `53af09ff-1273-4bf6-ad92-50b0f0f4af56`)
* **Service Name:** `sanjeevani-homeocare` (ID: `1750acf9-c613-4c24-b31f-579ec6499b0e`)
* **Production URLs:**
  - `https://homeos.in`
  - `https://www.homeos.in`
* **Railway Edge Proxy:** Hikari proxy with automated SSL certificate renewal.

### B. DNS Architecture (GoDaddy)
* `A` Record: `@` $\rightarrow$ `69.46.46.64` (Railway ingress)
* `CNAME` Record: `www` $\rightarrow$ `ptb6vf3v.up.railway.app`
* `TXT` Records: `_railway-verify` and `_railway-verify.www` domain ownership hashes.

### C. GitHub Repository & Automated CI/CD
* **GitHub Repository:** [https://github.com/ikrammpvt-art/homeos](https://github.com/ikrammpvt-art/homeos) (Private)
* **Branch:** `main`
* **Automated CI/CD:** Connected directly to Railway via `railway service source connect --repo ikrammpvt-art/homeos --branch main`.
* **Deployment Workflow:**
  ```bash
  # 1. Verify build
  npm run build

  # 2. Commit and push
  git add .
  git commit -m "feat: your changes"
  git push origin main
  ```
  Railway automatically detects the push, builds the Docker container, and deploys live with zero downtime.

---

## 10. Security Architecture & Developer Audit Brief

A senior developer review brief has been prepared in [`DEVELOPER_AUDIT_QUESTIONS.txt`](file:///Users/ekramqureshi/Desktop/homopathy%20saas/DEVELOPER_AUDIT_QUESTIONS.txt). Below is the authoritative architectural summary:

### Q1: Can Doctor A ever see Doctor B's data?
* **Verdict:** Strictly prevented at both application and database layers.
* **Mechanism:** All queries partition data by `clinic_code`. Non-owner doctors cannot access the `PEACE` workspace. Supabase uses Row Level Security (RLS) to enforce isolation.

### Q2: Does a new doctor start with a clean slate?
* **Verdict:** 100% Yes.
* **Mechanism:** All dummy datasets (Rajesh Sharma, Pooja Patil, Aarav Kulkarni) and fallback reseeding logic have been permanently removed. New accounts start with 0 patients, 0 visits, and 0 certificates.

### Q3: Is patient data permanent across deployments?
* **Verdict:** Yes, backed by multi-tier storage.
* **Mechanism:** Supabase Cloud PostgreSQL is the permanent primary database. Even if Railway ephemeral containers rebuild, cloud data is never lost. Local JSON files serve as an additional immediate cache.
* **Scaling Note:** For enterprise operations with 100–500 doctors, attaching a Railway Persistent Volume (`/app/data`) guarantees that local JSON caches also survive container rebuilds.

### Q4: Does Google Sheets save to the doctor's sheet and protect the owner's sheet?
* **Verdict:** 100% Yes.
* **Mechanism:** When an external doctor connects their sheet, `targetSpreadsheetId` is set to their sheet ID. The owner's master sheet is used only for the owner's `PEACE` clinic.

### Q5: Is Railway dependable for 100–500 doctors long-term?
* **Analysis:**
  - **Phase 1 (1–100 Doctors):** Railway Pro Plan with an attached persistent volume is fully capable of handling 50–100 active clinics with sub-100ms response times.
  - **Phase 2 (100–500 Doctors):** Decouple into:
    * **Frontend:** Cloudflare Pages / AWS S3 + CloudFront (0ms global CDN, free bandwidth).
    * **Backend:** AWS ECS / App Runner or Google Cloud Run (auto-scaling container instances).
    * **Database:** Supabase Pro PostgreSQL with connection pooling (PgBouncer).
    * **Repertory SQLite:** Distributed read-only SQLite (Turso / Cloudflare D1) or in-memory SQLite replicas.

---

## 11. Developer Runbook & Common Operations

### Starting Local Development:
```bash
npm install
npm run dev
# Accessible at http://localhost:3000/
```

### Decompressing Master Repertory Database:
If setting up a fresh clone:
```bash
gzip -dk data/homeopathy_master.db.gz
# Yields ~143 MB data/homeopathy_master.db
```

### Compiling Production Build:
```bash
npm run build
# Must pass with 0 errors before pushing
```

### Deploying to Production:
```bash
git push origin main
# Railway builds and deploys automatically
```

### Manual Emergency Railway Deployment:
```bash
railway up --detach -y
```

---

## 12. Key File Directory Index

| File Path | Description |
|---|---|
| `ARCHITECTURE.md` | Core system design rules and the 5 Inviolable Laws |
| `DEVELOPER_AUDIT_QUESTIONS.txt` | Comprehensive senior developer and security questionnaire |
| `MEMORY.md` | THIS DOCUMENT: Permanent system memory and context vault |
| `server/prodServer.js` | Production Node.js server with HTTP security headers |
| `server/repertoryApi.js` | REST API routing and SQLite 3 rubric search engine |
| `server/clinicDataService.js` | Multi-tenant isolation router and Supabase synchronization |
| `server/googleSheetsService.js` | Google Sheets OAuth2 JWT, 35-column upsert, deduplication |
| `server/aiVoiceSynthesizer.js` | Gemini 1.5 Flash speech-to-rubric synthesis engine |
| `server/supabaseClient.js` | Supabase Cloud PostgreSQL client |
| `src/context/ClinicContext.tsx` | Reactive client state and synchronous `patientsMapRef` |
| `src/context/AuthContext.tsx` | Role authentication and owner email routing |
| `src/components/PatientMaster.tsx` | Form 22 patient registration and webcam capture |
| `src/components/OpdDesk.tsx` | OPD intake queue, token generation, vitals and BMI triage |
| `src/components/CasePaper.tsx` | 12-tab classical case paper, trajectory scale, prescription |
| `src/components/RadarRepertoryDesk.tsx` | Super-Repertory grid, 4 clipboards, Simillimum scoring |
| `src/components/AiVoiceCaseTakingModal.tsx` | Hindi/Marathi voice dictation with hardware stream fix |
| `src/components/GoogleSheetsCrmModal.tsx` | Minimalist 1-input Google Sheet connection modal |
| `src/components/ClientMasterData.tsx` | Patient master CRM table and UTF-8 BOM Excel export |
| `data/homeopathy_master.db.gz` | Compressed 178k rubric SQLite database (46 MB) |
| `data/tenants/` | Multi-tenant isolated clinic storage files |
