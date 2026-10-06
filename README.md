# HomeoOS (homeos.in)

> **Enterprise Classical Homeopathy SaaS, Multi-Tenant EMR, Super-Repertory (178k Rubrics), AI Voice Dictation & Practice Management Operating System**

[![Production Status](https://img.shields.io/badge/Production-Live-success?style=for-the-badge&logo=railway)](https://homeos.in)
[![Domain](https://img.shields.io/badge/Domain-homeos.in-blue?style=for-the-badge)](https://www.homeos.in)
[![Node.js](https://img.shields.io/badge/Node.js-v20%2B-green?style=for-the-badge&logo=node.js)](https://nodejs.org/)
[![React](https://img.shields.io/badge/React-19.3-61DAFB?style=for-the-badge&logo=react)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.0-3178C6?style=for-the-badge&logo=typescript)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4.3-38B2AC?style=for-the-badge&logo=tailwind-css)](https://tailwindcss.com/)
[![SQLite 3 FTS5](https://img.shields.io/badge/SQLite_3-FTS5_0.22ms-003B57?style=for-the-badge&logo=sqlite)](https://www.sqlite.org/)
[![Supabase](https://img.shields.io/badge/Supabase-Cloud_PostgreSQL-3ECF8E?style=for-the-badge&logo=supabase)](https://supabase.com/)
[![Google Sheets CRM](https://img.shields.io/badge/Google_Sheets-35--Column_Totality-34A853?style=for-the-badge&logo=google-sheets)](https://developers.google.com/sheets/api)

---

## Table of Contents

1. [Executive Summary & Value Proposition](#1-executive-summary--value-proposition)
2. [Core System Architecture & The 4 Data Layers](#2-core-system-architecture--the-4-data-layers)
3. [The 5 Inviolable System Laws (Architectural Guardrails)](#3-the-5-inviolable-system-laws-architectural-guardrails)
4. [Exhaustive Feature & Module Breakdown](#4-exhaustive-feature--module-breakdown)
   - [Form 22: Patient Registration & Master Data](#41-form-22-patient-registration--master-data)
   - [OPD Desk, Token Queue & Vitals Triage](#42-opd-desk-token-queue--vitals-triage)
   - [Clinical Case Paper (12 Core Dimensions)](#43-clinical-case-paper-12-core-dimensions)
   - [Radar Super-Repertory Desk (178,815 Rubrics)](#44-radar-super-repertory-desk-178815-rubrics)
   - [AI Voice Case Taking & Synthesis Engine](#45-ai-voice-case-taking--synthesis-engine)
   - [WhatsApp Cloud CRM & Automated Communication](#46-whatsapp-cloud-crm--automated-communication)
   - [Medical Certificates Desk](#47-medical-certificates-desk)
   - [Google Sheets 35-Column CRM Integration](#48-google-sheets-35-column-crm-integration)
   - [Client Master Data Directory & Analytics](#49-client-master-data-directory--analytics)
5. [The Canonical 35-Column Google Sheets Totality Schema](#5-the-canonical-35-column-google-sheets-totality-schema)
6. [Master Repertory Database Engine & Statistics](#6-master-repertory-database-engine--statistics)
7. [Security, Roles & Access Control](#7-security-roles--access-control)
8. [Directory & File Hierarchy Guide](#8-directory--file-hierarchy-guide)
9. [Installation, Local Setup & Execution](#9-installation-local-setup--execution)
10. [Configuration & Environment Variables (`.env`)](#10-configuration--environment-variables-env)
11. [Production Deployment & Cloud Infrastructure](#11-production-deployment--cloud-infrastructure)
12. [Troubleshooting & Operational FAQ](#12-troubleshooting--operational-faq)

---

## 1. Executive Summary & Value Proposition

### The Problem in Classical Homeopathy Practice
Legacy clinical software programs (e.g., RadarOpus, Hompath, Zeus Soft, MacRepertory) dominate the homeopathic sector while imposing severe friction on practicing clinicians:
* **Exorbitant Licensing Fees:** Costing between **₹1,20,000 to ₹2,50,000+** per practitioner.
* **Physical Hardware Lockout (Dongle Dependency):** Enforcing proprietary USB hardware security keys (HASP/Sentinel dongles). If the physical USB dongle is lost, broken, or unsupported on newer operating systems (such as Apple Silicon macOS), the clinician is completely locked out of their clinical history.
* **Obsolete Interfaces & Disconnected Workflows:** Built on legacy desktop frameworks with dated UI metaphors, lacking cloud accessibility, mobile responsiveness, electronic prescription printing, or modern patient communication.

### The HomeoOS Solution
**HomeoOS (`homeos.in`)** is a web-native, zero-dongle clinical operating system built specifically for classical and constitutional homeopaths. It integrates an entire clinic's operational lifecycle into a single high-performance system:
1. **Zero Dongle Lockout:** Operates 100% locally or in the cloud without proprietary hardware keys.
2. **Super-Repertory Parity:** Embedded SQLite 3 database indexing **178,815 classical rubrics** and **1,929,119 remedy links** across all 5 classical masters (Kent, Boger, Bönninghausen, Boericke, Allen) with sub-millisecond FTS5 search.
3. **Vernacular AI Voice Dictation:** Real-time conversational intake in Hindi (`hi-IN`), Marathi (`mr-IN`), and Indian English / Hinglish (`en-IN`), automatically synthesized into structured Kentian rubrics, physical generals, and remedy scores via Gemini 1.5 Flash.
4. **Single-Row 35-Column Totality CRM:** Automatically mirrors registration and multi-visit clinical data into a synchronized Google Spreadsheet with zero-latency in-memory background queuing.
5. **Multi-Tenant Strict Isolation:** Supports multi-doctor clinics with total database partitioning by `clinic_code`.

---

## 2. Core System Architecture & The 4 Data Layers

HomeoOS connects four distinct data layers to deliver instantaneous UI updates, resilient offline functionality, and authoritative cloud persistence:

```
┌────────────────────────────────────────────────────────────────────────┐
│               LAYER 1: FRONTEND CLIENT INTERFACE                       │
│    • React 19.3 + TypeScript + Vite 8 + Tailwind CSS v4                │
│    • In-memory State & Synchronous Cache (ClinicContext.tsx)           │
│    • Scoped Browser Offline Storage (`homoeo_tenant_${code}_*`)        │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │ HTTP / JSON API (REST)
                                    ▼
┌────────────────────────────────────────────────────────────────────────┐
│               LAYER 2: BACKEND ENGINE & CLOUD API                      │
│    • Node.js ESM Server (`prodServer.js` / Vite Dev Plugin)            │
│    • Unified API Router & FTS5 Search (`repertoryApi.js`)              │
│    • Multi-Tenant Storage Router (`clinicDataService.js`)              │
│    • Background Queue & Exponential Backoff (`googleSheetsService.js`) │
│    • Vernacular AI Case Synthesizer (`aiVoiceSynthesizer.js`)          │
│    • WhatsApp Meta Cloud Webhook & Automation (`whatsappCloudService`) │
└──────────────┬──────────────────────────────┬──────────────────────────┘
               │                              │
               ▼                              ▼
┌──────────────────────────────┐┌────────────────────────────────────────┐
│ LAYER 3: DATABASE & REPERTORY││ LAYER 4: CRM & MIRROR LAYER            │
│ • Master SQLite 3 Database   ││ • Google Sheets (OAuth2 Service Acct)  │
│   (178,815 Rubrics, FTS5)    ││ • 35-Column Single-Row Totality        │
│ • Tenant Supabase PostgreSQL ││ • Non-blocking In-Memory Retry Queue   │
│   (Cloud RLS Partitioning)   ││ • Meta WhatsApp Cloud API              │
│ • Tenant Vault JSON Backups  ││   (Automated Welcome & Check-ins)      │
└──────────────────────────────┘└────────────────────────────────────────┘
```

### The 4 Data Layers Defined:
* **Layer 1: Frontend Client:** The presentation tier delivering instantaneous interaction with optimistic state updates. It manages local component lifecycles, active clinical contexts, and temporary browser storage cache.
* **Layer 2: Backend Cloud Engine:** The business and routing layer. It verifies cryptographic JWT authentication, enforces multi-tenant boundary checks, routes full-text repertory searches via native SQLite bindings, interfaces with AI inference engines (Gemini Flash, Groq Whisper), and dispatches background tasks.
* **Layer 3: Database & Repertory Layer:** The authoritative persistence tier. It houses the 150 MB compressed master repertory (`data/homeopathy_master.db`), tenant-scoped cloud PostgreSQL tables on Supabase, and local tenant JSON vaults (`data/tenants/*.json`).
* **Layer 4: CRM & Mirror Layer:** The external mirror and communication tier. It maintains synchronized 35-column Google Sheets for doctor record keeping and handles automated patient messaging through Meta's WhatsApp Cloud API.

---

## 3. The 5 Inviolable System Laws (Architectural Guardrails)

Every developer and AI agent working on HomeoOS must strictly enforce these five architectural laws:

### Law 1: Absolute Multi-Tenant Isolation
* Every patient profile, OPD visit, prescription item, and certificate belongs exclusively to its `clinic_code` (e.g., `PEACE`, `SANJEEVANI`, `CLN519`).
* **Owner Whitelist:** Only verified owner emails (`ikrammpvt@gmail.com`, `ekramqureshi@gmail.com`) can access the master `PEACE` clinic workspace and master Google Sheet.
* **Non-Owner Doctors:** Non-owner clinicians are strictly partitioned into their own clinic workspace (`DOC_${prefix}`). They start with **0 patients**, receive `directUrl: null` until they connect their own Google Sheet, and can **never** see, read, or overwrite `PEACE` records or the owner's master spreadsheet.
* **Storage Partitioning:** Frontend stores data under `homoeo_tenant_${clinicCode}_patients`; backend saves to `data/tenants/${clinicCode.toLowerCase()}.json`.

### Law 2: Google Sheets Single-Row 35-Column Totality
* Every patient consultation is recorded as **EXACTLY ONE ROW** in the doctor's Google Sheet tab. Registration and consultation are never split into separate rows.
* **Smart In-Place Upsert:** Receptionist intake (Form 22) creates or updates the row for Visit #1. Subsequent doctor consultations merge into that **same existing row** in place.
* **Totality Field Merging (`mergeVal`):** Non-empty values are merged so demographic data (Columns A to M) and clinical case history (Columns N to AI) exist cohesively in a single row.
* **Normalization Engine:**
  * `normalizePrn(prn)`: Strips leading zeros (`"0001"` $\rightarrow$ `"1"`).
  * `normalizeName(name)`: Strips honorifics (`Mr.`, `Dr.`, `Mrs.`), removes punctuation, and collapses whitespace (`"Mr. Rajesh   Sharma"` $\rightarrow$ `"rajesh sharma"`).
  * `normalizePhone(phone)`: Strips country codes and symbols to match the core 10 digits.
* **Auto-Deduplication:** If redundant rows exist for the same patient and visit number, data is consolidated into the primary row, and redundant rows are purged via `deleteMultipleRows`.

### Law 3: Clean Single Source of Truth
* **Database / Tenant Storage** is the primary operational source of truth.
* **Google Sheets** is an automated CRM export mirror and backup.
* **Browser LocalStorage** is a transient offline cache. When the server responds with authoritative state, cloud data takes precedence.

### Law 4: Name & Identifier Safety
* Never construct patient names using naive string interpolation (e.g., `${title} ${firstName} ${middleName || ''} ${surname}`), which creates illegal double spaces (`"Mr. Ekram  Qureshi"`).
* **Always use the safe normalizer:**
  ```typescript
  const cleanFullName = [title, firstName, middleName, surname]
    .filter(Boolean)
    .map(s => String(s).trim())
    .filter(Boolean)
    .join(' ');
  ```

### Law 5: Modular Separation of Concerns
* **UI Components (`src/components/`)**: Pure rendering and user input capture. UI components never make direct database modifications or construct raw multi-tenant file paths.
* **Services (`src/services/`)**: Centralized client communication with backend endpoints (Google Sheets sync, Repertory queries, Photo storage, Vernacular Voice AI).
* **Contexts (`src/context/`)**: Reactive state management with synchronous lookup references (`patientsMapRef`) to eliminate race conditions between patient registration and visit assignment.
* **Server Engines (`server/`)**: Authentication, multi-tenant enforcement, rate limiting, and external API gateways.

---

## 4. Exhaustive Feature & Module Breakdown

### 4.1. Form 22: Patient Registration & Master Data
* **File:** [`src/components/PatientMaster.tsx`](file:///Users/ekramqureshi/Desktop/homopathy%20saas/src/components/PatientMaster.tsx)
* **Sequential PRN Generation:** Assigns sequential 4-digit patient registration numbers (`0001`, `0002`, `0003`...) per clinic. PRN remains fully editable with duplicate prevention.
* **Dynamic Code128 Barcode:** Automatically generates and renders SVG/Canvas Code128 barcodes via `jsbarcode` for thermal patient card printing.
* **HTML5 Webcam Integration & Cloud Storage:**
  * Captures live patient photos using native browser media devices.
  * Provides an instant 0ms preview for the receptionist.
  * Uploads to Supabase Cloud Storage under the isolated path `patient-photos/${clinicCode}/${prn}.jpg`.
  * Stores lightweight cloud URLs in patient records with graceful backward compatibility for legacy base64 strings.
* **Demographics & Identification:** Full capture of Name, Honorific, Guardian Type (Father, Husband, Mother, Guardian) & Name, Mother's Name, Gender, Age with unit (Years/Months/Days), Date of Birth, Contact Details, Street Address, City, State, Pin Code, Blood Group, Occupation, Marital Status, and Referring Doctor.

### 4.2. OPD Desk, Token Queue & Vitals Triage
* **File:** [`src/components/OpdDesk.tsx`](file:///Users/ekramqureshi/Desktop/homopathy%20saas/src/components/OpdDesk.tsx)
* **Daily Token Queue:** Manages the active clinic queue with status tags (`Waiting`, `In Consultation`, `Completed`).
* **Comprehensive Vitals Recording:**
  * Blood Pressure (Systolic / Diastolic with stage classification)
  * Pulse Rate (BPM)
  * Oxygen Saturation ($\text{SpO}_2\%$)
  * Body Temperature (°F / °C)
  * Respiratory Rate
  * Height (cm) & Weight (kg) with **automated BMI calculation and clinical category** (Underweight, Normal, Overweight, Obese)
  * Waist-to-Hip Ratio
  * Blood Sugar Fasting & Post-Prandial (mg/dL)
* **Reception Desk Access:** Generates a direct receptionist portal link (`?desk=reception&code=${clinicCode}`) protected by a secure 4-digit PIN (`1234`).

### 4.3. Clinical Case Paper (12 Core Dimensions)
* **File:** [`src/components/CasePaper.tsx`](file:///Users/ekramqureshi/Desktop/homopathy%20saas/src/components/CasePaper.tsx)
* Comprehensive classical homeopathy case record organized into 12 dedicated clinical sections:
  1. **Chief Complaints (LSMC Totality):** Location, Sensation, Modality (Aggravation/Amelioration), and Concomitants.
  2. **Associated Complaints:** Secondary pathological conditions and functional disturbances.
  3. **Ongoing Medication:** Current allopathic or ayurvedic medicines, dosage, and tapering plans.
  4. **Family History & Diathesis:** Hereditary predispositions (Hypertension, Diabetes, Cancer, Tuberculosis, Asthma) and miasmatic trends.
  5. **Sexual & Surgical History:** Obstetric, menstrual, reproductive history, past operations, and trauma.
  6. **Disease History & Chronology:** Evolution of past illnesses, suppressing treatments, and vaccine responses.
  7. **Turning & Triggering Points (Aetiology):** Emotional shocks, grief, mortification, financial losses, or acute life transitions.
  8. **Physical Generals:** Thermal state (Hot / Chilly / Ambithermal), Appetite, Thirst, Cravings, Aversions, Sleep patterns, Dream motifs, Stool, Urine, Sweat distribution, Skin symptoms, and Side affinity (Left / Right / Diagonal).
  9. **Mind Languages & Dispositions:** Intellectual functioning, emotional reactions, sensitivities, fears, anxieties, anger disposition, and subconscious patterns.
  10. **Functional Matrix & Lifeline:** 7-Node Functional Medicine matrix (Assimilation, Defense/Repair, Structural, Communication, Biotransformation, Energy, Transport) and chronological life trajectory.
  11. **Prescriptions & Posology:** Remedy selection, Potency (`30C`, `200C`, `1M`, `10M`, `50M`, `CM`, `LM 0/1`, `Q`), dosage instructions, dietetic restrictions (raw onions, garlic, camphor, strong scents), and days supply.
  12. **Review & Clinical Notes:** Follow-up evaluation criteria based on Hering's Law of Cure.
* **Dual Print Engine:**
  * **Thermal Slip Print (80mm):** Compact prescription slip with barcode, clinic header, Rx items, and dosage instructions.
  * **Full Clinical Case Paper (A4):** Complete multi-page legal clinical report including case history, generals, and timeline.

### 4.4. Radar Super-Repertory Desk (178,815 Rubrics)
* **File:** [`src/components/RadarRepertoryDesk.tsx`](file:///Users/ekramqureshi/Desktop/homopathy%20saas/src/components/RadarRepertoryDesk.tsx)
* **Sub-Millisecond Search:** Powered by local SQLite 3 FTS5 full-text search engine executing in **0.22ms**.
* **Classical Authors Integrated:** Kent, Boger, Bönninghausen, Boericke, and Allen.
* **Interactive 4-Clipboard System:**
  * Clipboard 1: **Mentals / Mind Rubrics** (Weight: 4x)
  * Clipboard 2: **Physical Generals** (Weight: 3x)
  * Clipboard 3: **Particular Symptoms** (Weight: 2x)
  * Clipboard 4: **Causations / Ailments From** (Weight: 5x)
* **Mathematical Repertorization Matrix:**
  $$\text{Remedy Score} = \sum (\text{Grade} \times \text{Clipboard Weight})$$
  Calculates remedy coverage count and total grade sum to pinpoint the constitutional *Simillimum*.
* **Boericke Materia Medica Drawer:** Instant access to 686 comprehensive remedy monographs directly from the repertory table.

### 4.5. AI Voice Case Taking & Synthesis Engine
* **File:** [`src/components/AiVoiceCaseTakingModal.tsx`](file:///Users/ekramqureshi/Desktop/homopathy%20saas/src/components/AiVoiceCaseTakingModal.tsx)
* **Vernacular Dictation:** Real-time Web Speech recognition in Hindi (`hi-IN`), Marathi (`mr-IN`), and Indian English / Hinglish (`en-IN`).
* **Continuous Audio Buffer:** 1-hour continuous watchdog with auto-restart handling browser speech engine timeouts.
* **Hardware Stream Pre-Acquisition:** Acquires hardware audio tracks via `navigator.mediaDevices.getUserMedia` and pipes through an `AudioContext` volume analyzer before starting speech recognition, completely eliminating false "not-allowed" microphone errors on Chrome/macOS.
* **Gemini 1.5 Flash Synthesis:** Post-consultation endpoint (`/api/ai-voice-analyze`) parses conversational Hindi/Marathi dialogue into:
  * Chief complaints broken down by Location, Sensation, and Modalities
  * Physical generals extraction (Thermal, Thirst, Desires)
  * Sankaran/Kentian mind languages
  * Top candidate remedies with potency suggestions
  * 100% offline keyword matching fallback if network drops

### 4.6. WhatsApp Cloud CRM & Automated Communication
* **File:** [`src/components/WhatsAppDeskModal.tsx`](file:///Users/ekramqureshi/Desktop/homopathy%20saas/src/components/WhatsAppDeskModal.tsx) & [`server/whatsappCloudService.js`](file:///Users/ekramqureshi/Desktop/homopathy%20saas/server/whatsappCloudService.js)
* **Official Meta WhatsApp Cloud API Integration:** Sends direct template and session messages from the clinic's verified business number.
* **Automated Welcome Greeting:** Dispatched upon Form 22 intake with patient PRN, appointment confirmation, and clinic address.
* **Follow-up Reminders:** Automated reminders scheduled according to the doctor's revisit date.
* **AI Doctor Assistant:** Evaluates incoming patient queries and drafts suggested clinical replies for doctor approval.

### 4.7. Medical Certificates Desk
* **File:** [`src/components/CertificatesDesk.tsx`](file:///Users/ekramqureshi/Desktop/homopathy%20saas/src/components/CertificatesDesk.tsx)
* 6 Standardized Medical Certificate Formats:
  1. Medical Fitness Certificate
  2. Medical Leave / Illness Certificate
  3. Fitness to Resume Duty Certificate
  4. Specialist Referral Letter
  5. Extension of Medical Leave
  6. Custom Clinical Attestation
* Automated demographic pre-population with official clinic letterhead and digital signature blocks.

### 4.8. Google Sheets 35-Column CRM Integration
* **File:** [`src/components/GoogleSheetsCrmModal.tsx`](file:///Users/ekramqureshi/Desktop/homopathy%20saas/src/components/GoogleSheetsCrmModal.tsx) & [`server/googleSheetsService.js`](file:///Users/ekramqureshi/Desktop/homopathy%20saas/server/googleSheetsService.js)
* Connects via Google Cloud Service Account OAuth2 JWT.
* **Non-Blocking Queue:** Doctor save actions return `{ success: true, queued: true }` in under **20ms**. All Google API network latency runs asynchronously in the background.
* **Exponential Backoff:** Automatically handles Google API rate limits (HTTP 429) with exponential retry backoff.

### 4.9. Client Master Data Directory & Analytics
* **File:** [`src/components/ClientMasterData.tsx`](file:///Users/ekramqureshi/Desktop/homopathy%20saas/src/components/ClientMasterData.tsx)
* Comprehensive clinic registry supporting real-time search across PRN, Name, Phone Number, City, and Prescription History.
* Quick-action buttons to reopen case papers, schedule return visits, or print patient identification cards.
* Data export to JSON and CSV.

---

## 5. The Canonical 35-Column Google Sheets Totality Schema

Every patient visit is mirrored into exactly one row across 35 columns (Columns A through AI):

| Col | Index | Header Name | Description & Data Source |
| :---: | :---: | :--- | :--- |
| **A** | `0` | **Date & Time** | Timestamp of intake or consultation (`DD/MM/YYYY, HH:MM:SS`) |
| **B** | `1` | **Visit Type** | `New Client` or `Follow-up (Visit #N)` |
| **C** | `2` | **PRN** | Clean sequential Patient Registration Number (`0001`, `0002`...) |
| **D** | `3` | **Client Full Name** | Formatted name: `[title, firstName, middleName, surname]` |
| **E** | `4` | **Age** | Numerical age with unit (e.g., `25 Years`, `6 Months`) |
| **F** | `5` | **Gender** | `Male`, `Female`, or `Other` |
| **G** | `6` | **Phone** | Normalized 10-digit primary contact phone number |
| **H** | `7` | **City** | Residential city / town |
| **I** | `8` | **Address** | Full residential address (House No, Building, Area) |
| **J** | `9` | **Blood Group** | Blood group classification (`A+`, `B+`, `O+`, etc.) |
| **K** | `10` | **Occupation** | Patient profession / vocational background |
| **L** | `11` | **Marital Status** | `Single`, `Married`, `Divorced`, `Widowed` |
| **M** | `12` | **Ref By** | Referring physician, existing client, or `SELF` |
| **N** | `13` | **Visit #** | Sequential visit number for this specific patient (`1`, `2`, `3`...) |
| **O** | `14` | **OPD Token** | Daily OPD token sequence string (e.g., `T-01`, `OPD-102`) |
| **P** | `15` | **Chief Complaints** | Primary pathology with Location, Sensation, and Modalities |
| **Q** | `16` | **Associated Complaints** | Secondary complaints and concomitant symptoms |
| **R** | `17` | **Family History** | Hereditary conditions (HTN, Diabetes, Cancer, TB, Asthma) |
| **S** | `18` | **Disease History & Pattern** | Chronological disease progression and suppressed conditions |
| **T** | `19` | **Ongoing Medicine** | Allopathic / other drugs currently taken |
| **U** | `20` | **Sexual & Surgical History** | Surgeries, reproductive/menstrual symptoms |
| **V** | `21` | **Turning & Triggering Points** | Emotional shocks, aetiologies, and life turning points |
| **W** | `22` | **Physical Generals** | Thermal state, appetite, thirst, cravings, aversions, sleep, dreams |
| **X** | `23` | **Mind Dispositions** | Mental temperament, sensitivities, fears, dispositions |
| **Y** | `24` | **Prescribed Medicines & Potency** | Formatted list: `Remedy Name Potency` (e.g., `Lycopodium 200C`) |
| **Z** | `25` | **Dosage & Instructions** | Globule counts, timing, repetition, and dietetic restrictions |
| **AA** | `26` | **Vitals** | Formatted summary: `BP: 120/80, Pulse: 72, SpO2: 99%, BMI: 22.4` |
| **AB** | `27` | **Investigation & Diet Advised** | Lab tests requested, dietary & lifestyle advice |
| **AC** | `28` | **Doctor Notes & Review** | Private doctor clinical observations and follow-up plan |
| **AD** | `29` | **Summary & Rubrics** | Core synthesized rubrics and Kentian evaluation summary |
| **AE** | `30` | **Fees Charged** | Consultation fee amount in INR (₹) |
| **AF** | `31` | **Audio Transcript** | Authentic verbatim Hinglish / Vernacular consultation recording |
| **AG** | `32` | **Before Case Taking** | Preliminary observation notes prior to formal consultation |
| **AH** | `33` | **After Case Taking** | Post-consultation synthesis & prognosis evaluation |
| **AI** | `34` | **Instructions to Follow** | Specific dos and don'ts provided to the patient |

---

## 6. Master Repertory Database Engine & Statistics

The HomeoOS super-repertory is built directly on SQLite 3 with native Node.js ESM database bindings (`node:sqlite`) and full-text search indexing (FTS5).

```
┌────────────────────────────────────────────────────────────────────────┐
│             SQLITE 3 SUPER-REPERTORY (178,815 RUBRICS)                 │
├────────────────────────────┬────────────────────────────┬──────────────┤
│ Table                      │ Description                │ Record Count │
├────────────────────────────┼────────────────────────────┼──────────────┤
│ `rubrics`                  │ Classical symptom rubrics  │ 178,815      │
│ `remedies`                 │ Homeopathic pharmacopoeia  │ 2,477        │
│ `rubric_remedies`          │ Rubric-to-remedy gradings  │ 1,929,119    │
│ `rubrics_fts`              │ FTS5 Full-Text Index       │ Indexed      │
│ `materia_medica`           │ Boericke Materia Medica    │ 686 remedies │
└────────────────────────────┴────────────────────────────┴──────────────┘
```

### Automatic Decompression Pipeline:
To maintain lightweight Git repository size while providing instant local performance, the database is stored in version control as a compressed Gzip archive:
* **Archive File:** `data/homeopathy_master.db.gz` (approx. 37 MB)
* **Uncompressed Database:** `data/homeopathy_master.db` (approx. 143 MB - 150 MB)
* When the server boots (via `start_mac.command`, `prodServer.js`, or `repertoryApi.js`), it automatically checks if `data/homeopathy_master.db` exists. If missing, it decompresses the archive automatically in ~1.5 seconds.

---

## 7. Security, Roles & Access Control

### Role-Based Access Control (RBAC) Matrix

| Capability / Resource | Super-Admin / Owner | Senior Doctor | Reception Desk |
| :--- | :---: | :---: | :---: |
| Access Master `PEACE` Clinic Data | **Full** | Denied | Denied |
| Access Isolated Clinic Workspace | **Full** | **Full** | Limited |
| View Master Google Sheet | **Full** | Denied | Denied |
| Connect Dedicated Google Sheet | **Full** | **Full** | Denied |
| Form 22 Patient Intake & Photos | **Full** | **Full** | **Full** |
| OPD Queue & Vitals Recording | **Full** | **Full** | **Full** |
| 12-Tab Clinical Case Paper | **Full** | **Full** | Denied |
| Prescriptions & Materia Medica | **Full** | **Full** | Denied |
| AI Voice Consultation Recording | **Full** | **Full** | Denied |
| Radar Repertory Engine & FTS5 | **Full** | **Full** | Denied |
| WhatsApp CRM Desk | **Full** | **Full** | View/Send |
| Medical Certificates Desk | **Full** | **Full** | View Only |

### Senior Doctor Super-Admin Access Keys:
* `DOCTOR77`
* `SANJEEVANI2026`
* `DR-2026`
* `KULKARNI100`
* `HOMOEO99`

### Reception Staff Access:
* **PIN:** `1234`
* **URL Parameter:** `?desk=reception&code=YOUR_CLINIC_CODE`

### Additional Security Controls:
* **Cryptographic JWT Tokens:** Signed via `tokenService.js` with expiration and role verification.
* **Rate Limiting:** Protects OTP endpoints and API routes against brute-force attacks via `rateLimiter.js`.
* **Screen Lock / Idle Timeout:** Auto-locks active doctor consultation desks after inactivity with instant password/PIN recovery.
* **Tamper-Evident Medical Audit Trail:** Logs all record creation, modification, and printing to `data/audit_logs.json`.

---

## 8. Directory & File Hierarchy Guide

```
homopathy saas/
├── server/                               # Node.js ESM Backend Server Tier
│   ├── prodServer.js                     # Production HTTP server with gzip compression & caching
│   ├── repertoryApi.js                   # REST API routes, FTS5 search & authentication handlers
│   ├── clinicDataService.js              # Multi-tenant clinic data vault & Supabase synchronization
│   ├── googleSheetsService.js            # Service Account OAuth2 JWT, 35-col upsert & retry queue
│   ├── aiVoiceSynthesizer.js             # Gemini 1.5 Flash speech intake & Kentian rubric synthesis
│   ├── groqWhisperService.js             # High-throughput audio transcription gateway
│   ├── whatsappCloudService.js           # Meta WhatsApp Cloud API automation & webhook handler
│   ├── supabaseClient.js                 # Cloud PostgreSQL client with health cache & fallback
│   ├── auditService.js                   # Medical audit trail event logger
│   ├── otpService.js                     # One-time passcode generation & email verification
│   ├── tokenService.js                   # JWT session signing & cryptographic verification
│   └── rateLimiter.js                    # In-memory IP rate limiter protecting sensitive routes
├── src/                                  # React 19 + TypeScript Frontend Tier
│   ├── App.tsx                           # Root application layout, navigation tabs & modal mounts
│   ├── index.css                         # Tailwind CSS v4 styling & typography
│   ├── components/                       # Clinical UI Modules & Modals
│   │   ├── PatientMaster.tsx             # Form 22 patient intake, webcam capture & barcode engine
│   │   ├── OpdDesk.tsx                   # Token queue, vitals triage, BMI calculation & desk link
│   │   ├── CasePaper.tsx                 # 12-dimension classical case paper & dual print engine
│   │   ├── RadarRepertoryDesk.tsx        # Super-Repertory matrix, 4 clipboards & Boericke MM
│   │   ├── AiVoiceCaseTakingModal.tsx    # Vernacular Hindi/Marathi speech recording & synthesis
│   │   ├── WhatsAppDeskModal.tsx         # Direct WhatsApp chat console & automated messaging
│   │   ├── CertificatesDesk.tsx          # 6 printable medical fitness and sickness certificates
│   │   ├── GoogleSheetsCrmModal.tsx      # Minimalist single-field Google Sheet link modal
│   │   ├── ClientMasterData.tsx          # Master patient directory, visit history & export
│   │   ├── DailyOpdSheet.tsx             # Daily clinic register view & accounting summary
│   │   ├── FunctionalMatrixView.tsx      # IFM 7-node functional matrix and clinical lifeline
│   │   ├── LanguagesOfMindModal.tsx      # Sankaran/Kent mind language exploration tool
│   │   ├── PhysicalGeneralsModal.tsx     # Physical generals modal selector
│   │   ├── PrescriptionPrintModal.tsx    # Dedicated prescription print preview
│   │   ├── ScreenLockOverlay.tsx         # Inactivity screen security lock overlay
│   │   ├── SecurityAuditModal.tsx        # Tamper-evident medical audit log viewer
│   │   └── StaffAccessModal.tsx          # Clinic staff credentials & reception PIN manager
│   ├── context/                          # Global React State Contexts
│   │   ├── AuthContext.tsx               # Doctor & receptionist authentication state
│   │   ├── ClinicContext.tsx             # Scoped multi-tenant patient/visit state & caching
│   │   ├── SecurityContext.tsx           # Session idle timeout & security monitoring
│   │   └── ThemeContext.tsx              # Dark / light theme toggle
│   ├── services/                         # Client-Side Service Connectors
│   │   ├── googleSheetsSyncService.ts    # Google Sheets event dispatcher
│   │   ├── hindiCaseSynthesizer.ts       # Voice AI NLP parsing & offline fallback
│   │   ├── photoStorageService.ts        # Supabase Storage webcam photo uploader
│   │   ├── repertoryService.ts           # Client connector for SQLite FTS5 queries
│   │   ├── transliteration.ts            # Phonetic Devanagari to English transliteration
│   │   └── whatsappService.ts            # WhatsApp message dispatcher
│   └── types/                            # TypeScript interfaces & clinical contracts
│       └── index.ts                      # Core interfaces (Patient, OpdVisit, Vitals, Rubric)
├── data/                                 # Persistent Local Data Storage
│   ├── tenants/                          # Isolated clinic vaults (e.g. peace.json, sanjeevani.json)
│   ├── clinics.json                      # Registered clinic registry and credentials
│   ├── homeopathy_master.db.gz           # Compressed master repertory archive (37 MB)
│   ├── homeopathy_master.db              # Uncompressed SQLite repertory database (143 MB)
│   └── audit_logs.json                   # Medical audit trail records
├── scripts/                              # Maintenance, Migration & Build Utilities
│   ├── clean_dummy_supabase.js           # Purges dummy test records from Supabase PostgreSQL
│   ├── migrate_to_supabase.js            # Migrates local JSON data into Supabase Cloud
│   ├── build_super_database.py           # Rebuilds master SQLite repertory from raw CSV sources
│   └── export_data.ts                    # Batch export tool for clinic records
├── start_mac.command                     # 1-Click macOS Finder execution launcher
├── run.sh                                # Shell script wrapper for Unix/macOS
├── package.json                          # Package dependencies and npm execution scripts
├── vite.config.ts                        # Vite configuration with embedded repertory API middleware
├── tsconfig.json                         # TypeScript compiler configuration
├── ARCHITECTURE.md                       # Architectural system design and the 5 inviolable laws
└── README.md                             # THIS MASTER DOCUMENT
```

---

## 9. Installation, Local Setup & Execution

### Prerequisites
* **macOS, Linux, or Windows (WSL2)**
* **Node.js:** `v20.0.0` or higher (`v22` / `v24` LTS recommended)
* **npm:** `v10.0.0` or higher

---

### Option A: 1-Click Launch on macOS (Recommended)
1. Navigate to the `homopathy saas` folder on your Mac.
2. Double-click **`start_mac.command`**.
3. The launcher will automatically:
   * Verify Node.js and npm
   * Install missing packages if `node_modules` is not found
   * Decompress the master repertory database (`homeopathy_master.db.gz` $\rightarrow$ `homeopathy_master.db`)
   * Start the development server on `http://localhost:3000`
   * Open your default web browser automatically

---

### Option B: Terminal Setup (Developers & Linux/Windows)

```bash
# 1. Clone or navigate to the project directory
cd "/path/to/homopathy saas"

# 2. Install dependencies
npm install

# 3. Decompress the master repertory database (if not already decompressed)
if [ ! -f "data/homeopathy_master.db" ]; then
  gzip -dk data/homeopathy_master.db.gz
fi

# 4. Start the local development server (includes embedded SQLite API)
npm run dev
```

Open your browser to: **`http://localhost:3000`**

---

### Option C: Production Build & Local Production Server

```bash
# 1. Build the production client bundle
npm run build

# 2. Launch the standalone production HTTP server
npm start
```

The production server starts on `http://localhost:3000` (or the port specified by `$PORT`).

---

## 10. Configuration & Environment Variables (`.env`)

Create or update a `.env` file in the root directory to configure cloud features:

```env
# ==============================================================================
# SERVER & NETWORK
# ==============================================================================
PORT=3000
HOST=0.0.0.0
NODE_ENV=production

# ==============================================================================
# GEMINI AI (Vernacular Voice Intake & Case Synthesis)
# ==============================================================================
# Get your API key from Google AI Studio: https://aistudio.google.com/
GEMINI_API_KEY=your_gemini_api_key_here
GEMINI_MODEL=gemini-1.5-flash

# ==============================================================================
# GROQ CLOUD (High-Speed Whisper Audio Transcription)
# ==============================================================================
# Optional: Get your key from https://console.groq.com/
GROQ_API_KEY=your_groq_api_key_here

# ==============================================================================
# SUPABASE CLOUD (Multi-Tenant Cloud PostgreSQL & Photo Storage)
# ==============================================================================
# Found in your Supabase Project Settings -> API
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_ANON_KEY=your_supabase_anon_key
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key

# ==============================================================================
# GOOGLE CLOUD (Google Sheets CRM Mirror & Single Sign-On)
# ==============================================================================
# Google Service Account JSON or credentials with Google Sheets API enabled
GOOGLE_PROJECT_ID=your_google_project_id
GOOGLE_CLIENT_ID=your_google_client_id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your_google_client_secret

# ==============================================================================
# META WHATSAPP CLOUD API (Automated Patient CRM)
# ==============================================================================
# Meta for Developers WhatsApp Business Account credentials
WHATSAPP_PHONE_NUMBER_ID=your_meta_phone_number_id
WHATSAPP_ACCESS_TOKEN=your_meta_whatsapp_access_token
WHATSAPP_VERIFY_TOKEN=your_custom_webhook_verify_token
```

---

## 11. Production Deployment & Cloud Infrastructure

HomeoOS is deployed on **Railway Cloud PaaS** connected to the official production domain **`homeos.in`**.

### Production Setup Details
* **Platform:** Railway (`sanjeevani-homeocare` project)
* **Live URLs:**
  * Primary: **`https://homeos.in`**
  * Subdomain: **`https://www.homeos.in`**
* **Edge Proxy:** Railway Hikari edge proxy with automated Let's Encrypt SSL certificates (HTTP/2 enabled).
* **DNS Configuration (GoDaddy):**
  * `A` Record: `@` $\rightarrow$ `69.46.46.64`
  * `CNAME` Record: `www` $\rightarrow$ `ptb6vf3v.up.railway.app`
  * `TXT` Records: `_railway-verify` and `_railway-verify.www` verification hashes.

### Deploying Updates via Railway CLI

```bash
# 1. Verify build compiles with zero errors
npm run build

# 2. Deploy directly to Railway production
railway up --detach -y
```

---

## 12. Troubleshooting & Operational FAQ

### Q1: "Microphone access was denied" error on Chrome/macOS
* **Cause:** Chrome on macOS requires an active hardware microphone track before the Web Speech API recognizer starts cold.
* **Resolution:** HomeoOS resolves this automatically via `AiVoiceCaseTakingModal.tsx`. It calls `navigator.mediaDevices.getUserMedia({ audio: true })` first and attaches to an `AudioContext` volume meter before starting speech recognition. If prompted by macOS, ensure microphone access is toggled **ON** in:
  * `System Settings` $\rightarrow$ `Privacy & Security` $\rightarrow$ `Microphone` $\rightarrow$ `Google Chrome`.

### Q2: Master Repertory Database is missing or empty
* **Resolution:** Ensure `data/homeopathy_master.db` is decompressed from `data/homeopathy_master.db.gz`. Run:
  ```bash
  gzip -dk data/homeopathy_master.db.gz
  ```
  The resulting file `data/homeopathy_master.db` must be approximately **143 MB - 150 MB**.

### Q3: How do new doctors connect their own Google Sheet?
1. Open the clinic desk and click the **Google Sheet icon** in the top navigation bar.
2. Share the Google Sheet with the Service Account email displayed in the modal:
   * `homopathy-crm-sync@yt-3-498422.iam.gserviceaccount.com` (give **Editor** permissions).
3. Paste the Google Sheet URL or Spreadsheet ID into the modal and click **Connect**.
4. The system validates editor access and establishes the 35-column mirror immediately.

### Q4: How is data backed up?
1. **Local Tenant Vault:** Every clinic save writes an atomic update to `data/tenants/${clinicCode.toLowerCase()}.json`.
2. **Rolling File Snapshots:** Backups are maintained in `data/backups/`.
3. **Cloud Mirror:** Synchronized to the doctor's connected Google Sheet in real time.
4. **Cloud Database:** Synchronized with Supabase Cloud PostgreSQL when provisioned.

---

## License & Operational Notice

HomeoOS is clinical software designed for registered homeopathic practitioners, clinics, and medical researchers. 

* **Clinical Responsibility:** Homeopathic remedy recommendations synthesized by the AI Voice engine are clinical decision-support suggestions intended to assist qualified homeopaths. The final prescription remains the sole professional responsibility of the attending practitioner.
* **Copyright © 2026 HomeoOS (`homeos.in`). All rights reserved.**
