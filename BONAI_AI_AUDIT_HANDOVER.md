# HomeoOS — Code Review & Security Audit Submission Package
> Prepared for Senior Developer & AI Auditor Review (bonai ai)

---

## 1. Product Overview (What HomeoOS Does)
**HomeoOS (`homeos.in`)** is a web-native, multi-tenant clinical electronic medical record (EMR), Super-Repertory, and patient CRM SaaS built for classical homeopathic doctors. It replaces legacy ₹2,50,000+ ($3,000) proprietary desktop systems (RadarOpus, Hompath) that force doctors to carry physical USB DRM dongles. HomeoOS provides:
- Form 22 Patient Registration with auto-generating sequential PRNs, Code-128 barcodes, and HTML5 webcam capture.
- OPD Queue & Vitals Triage with auto-calculated BMI classification.
- A 12-Tab Classical Case Paper featuring Kentian/Boenninghausen LSMC totality builders, miasmatic tracking, and a horizontal chronological patient trajectory timeline.
- A vernacular AI Voice Case-Taking assistant listening in Hindi, Marathi, and English to synthesize colloquial symptoms into Kentian rubrics using Gemini 1.5 Flash.
- An embedded 178,815-rubric SQLite Super-Repertory with 1.93M remedy links and sub-millisecond FTS5 search.
- Dual prescription printing (80mm thermal receipt slips and full A4 clinic letterheads).
- Real-time automated CRM synchronization into each doctor's private Google Sheet via a 35-column single-row totality mirror.
- Automated Meta WhatsApp Cloud API follow-up notifications.

---

## 2. Tech Stack, Infrastructure & Current Scale
- **Frontend:** React 19, TypeScript 7, Vite 8, Tailwind CSS v4. State managed via `ClinicContext` with synchronous in-memory ref maps (`patientsMapRef`) and `localStorage` offline buffer.
- **Backend:** Node.js v22/v24 ESM runtime (`express`/native HTTP handlers) with native `node:sqlite` (`DatabaseSync` — zero external C++ build bindings).
- **Databases:**
  1. *Super-Repertory SQLite 3* (`data/homeopathy_master.db`): 143MB local read-only database with 178k rubrics and FTS5 index.
  2. *Supabase Cloud PostgreSQL*: Relational tables (`clinics`, `patients`, `visits`, `certificates`, `audit_logs`) with Row Level Security (RLS).
  3. *Local Tenant JSON Vaults* (`data/tenants/*.json`): Atomic local filesystem persistence fallback.
- **Third-Party Integrations:** Google Sheets API v4 (Service Account JWT OAuth2), Meta WhatsApp Business Cloud API v21.0, Google Gemini API.
- **Hosting & Deployment:** Railway Cloud PaaS (Docker container on Railway Metal, US-West) behind Railway Hikari Edge Proxy with automated Let's Encrypt SSL (`https://homeos.in`). DNS managed via GoDaddy.
- **Scale:** Currently serving pilot clinics (~5–10 active doctors, 1,000+ patient visits), preparing to scale commercially to 100–500 doctors.

---

## 3. Repository Link & Access
- **GitHub Repository:** `https://github.com/ikrammpvt-art/homeos`
- **Primary Branch:** `main` (clean, building with 0 errors via `tsc && vite build`)
- **Railway Service:** `sanjeevani-homeocare` (linked to GitHub repo for automated CI/CD deployments)
*(Note: Repository is currently private. Collaborator access can be granted by inviting the auditor's GitHub handle at `github.com/ikrammpvt-art/homeos/settings/access`)*

---

## 4. Top 5 Core Files to Review

### 1. `server/clinicDataService.js` (Multi-Tenancy & Data Isolation Core)
- **Role:** Handles tenant code resolution (`resolveClinicCode`), distinguishes master owner emails (`ikrammpvt@gmail.com`, `ekramqureshi@gmail.com`) from external doctors, and coordinates bidirectional synchronization between Supabase Cloud PostgreSQL and local `data/tenants/*.json`.
- **Review Focus:** Can an external doctor ever spoof headers (`x-clinic-code`, `x-user-email`) or query parameters to access another clinic's data (IDOR)? What happens during Supabase connection timeouts?

### 2. `src/context/ClinicContext.tsx` (Global Client State & Race Condition Prevention)
- **Role:** Central React context managing all patient arrays, active OPD visits, autosave debouncing, sequential PRN generation, and offline `localStorage` caching.
- **Review Focus:** Does `patientsMapRef` adequately eliminate race conditions between rapid receptionist vitals entry and doctor consultation saves? Does state rehydration from `localStorage` risk hydrating stale or cross-tenant data?

### 3. `server/repertoryApi.js` (REST API & SQLite FTS5 Engine)
- **Role:** Core backend router (1,700+ lines). Handles rubric searches, patient/visit CRUD, audit logging, and external webhooks.
- **Review Focus:** Are all private routes properly authenticated? Are SQLite FTS5 queries fully parameterized to prevent SQL injection? Does `node:sqlite` cause event loop blocking under concurrent load?

### 4. `server/googleSheetsService.js` (Google Sheets 35-Column CRM Mirror)
- **Role:** Synchronizes clinic visits into the doctor's private Google Sheet. Implements the 35-Column Single-Row Totality rule, in-place upsert (`mergeVal`), and auto-deduplication (`deleteMultipleRows`).
- **Review Focus:** Under high clinic volume or Google HTTP 429 rate limits, does the in-memory FIFO queue safely back off without dropping visits? Can an external doctor ever leak rows into the owner's master spreadsheet?

### 5. `server/whatsappCloudService.js` (Meta WhatsApp Cloud API Integration)
- **Role:** Handles automated patient welcome messages, post-consultation summaries, follow-up check-ins, and inbound webhook processing.
- **Review Focus:** Handling Meta's 24-hour customer service window (Utility Templates vs session messages), scheduled delay queues, and webhook signature verification (`hub.verify_token` and SHA-256 app secret HMAC).

---

## 5. What We've Tested & What We Suspect / Worry About

### What We Have Tested:
- Full end-to-end clinical workflow: Form 22 registration $\rightarrow$ OPD queue token assignment $\rightarrow$ Case Paper consultation $\rightarrow$ Dual prescription print $\rightarrow$ Google Sheets live sync.
- Production compilation (`npm run build` compiles in ~600ms with 0 TypeScript/bundle errors).
- Automated CI/CD deployment pipeline on Railway via GitHub pushes.
- FTS5 rubric query speeds: executing in `0.22ms` on local SQLite.

### Top 5 Concerns & Suspicious Areas for Auditor Inspection:
1. **Multi-Tenant Leakage Risks:** When Doctor A (Clinic `PEACE`) and Doctor B (Clinic `SANJEEVANI` or a new doctor) use the app concurrently, is there ANY loophole where data crosses boundaries in cache, API responses, or Google Sheets?
2. **Ephemeral Containers vs. Data Durability:** On Railway PaaS, Docker containers rebuild on every deployment. We use Supabase Cloud PostgreSQL as the primary source of truth, but how resilient is the fallback to local disk vaults (`data/tenants/*.json`) if Supabase is temporarily unreachable?
3. **Race Conditions on Concurrent Saves:** If a receptionist edits Form 22 demographics at 08:00:00 PM and the doctor saves a consultation prescription at 08:00:02 PM, does the doctor's save risk overwriting newly entered vitals/demographics?
4. **Google Sheets 429 Rate Limiting & Queue Resilience:** Google Sheets API limits requests to 60 requests/minute per project. Does our in-memory queue need Redis/BullMQ to guarantee 100% zero-data-loss durability during clinic peak hours?
5. **Auth Token Security & Header Spoofing:** Sessions currently rely on browser tokens and client-sent headers. Are private endpoints vulnerable to Insecure Direct Object Reference (IDOR) if a user tampers with headers?

---

## 6. Project Directory Structure

```text
├── package.json
├── tsconfig.json
├── vite.config.ts
├── Dockerfile
├── ARCHITECTURE.md
├── MEMORY.md
├── DEVELOPER_AUDIT_QUESTIONS.txt
├── server/
│   ├── prodServer.js             # Static production file server & security headers
│   ├── repertoryApi.js           # REST API routing & SQLite FTS5 search
│   ├── clinicDataService.js      # Multi-tenant data router & Supabase sync
│   ├── googleSheetsService.js    # Google Sheets OAuth2 JWT & 35-col upsert
│   ├── aiVoiceSynthesizer.js     # Gemini 1.5 Flash speech-to-rubric synthesis
│   ├── whatsappCloudService.js   # Meta WhatsApp Cloud API CRM service
│   ├── supabaseClient.js         # Supabase PostgreSQL client
│   ├── supabaseSchema.sql        # Cloud PostgreSQL database schema
│   ├── tokenService.js           # JWT authentication & validation
│   └── rateLimiter.js            # Request throttling & IP rate limiting
├── data/
│   ├── homeopathy_master.db.gz   # Compressed 178k rubric SQLite database (46MB)
│   ├── clinics.json              # Clinic registry & staff credentials
│   ├── tenants/                  # Multi-tenant clinic data files (peace.json, etc.)
│   └── whatsapp/                 # Stored WhatsApp conversation histories
├── src/
│   ├── App.tsx                   # Master router & view switcher
│   ├── context/
│   │   ├── AuthContext.tsx       # Auth state, staff PINs, owner mapping
│   │   └── ClinicContext.tsx     # Global reactive state & synchronous ref lookups
│   ├── components/
│   │   ├── PatientMaster.tsx     # Form 22 registration & webcam
│   │   ├── OpdDesk.tsx           # OPD token queue & vitals/BMI triage
│   │   ├── CasePaper.tsx         # 12-tab case paper & trajectory timeline
│   │   ├── RadarRepertoryDesk.tsx# Super-Repertory grid & Simillimum engine
│   │   ├── AiVoiceCaseTakingModal.tsx # Web Speech API vernacular dictation
│   │   ├── GoogleSheetsCrmModal.tsx   # Minimalist Google Sheet connection UI
│   │   ├── PrescriptionPrintModal.tsx # 80mm thermal & A4 print generator
│   │   └── WhatsAppDeskModal.tsx      # WhatsApp CRM & AI clinical assistant desk
│   ├── services/
│   │   ├── repertoryService.ts   # SQLite API client
│   │   ├── googleSheetsSyncService.ts # Google Sheets client dispatcher
│   │   └── whatsappService.ts    # WhatsApp API client
│   └── types/
│       └── index.ts              # Core TypeScript contracts (Patient, OpdVisit, etc.)
```

---

## 7. Security & Sanitization Assurance
- All live API secrets (`GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `WHATSAPP_ACCESS_TOKEN`, `GOOGLE_CLIENT_SECRET`) are stored strictly in `.env` and Railway Cloud Environment Variables (excluded via `.gitignore`).
- No production database credentials or real patient PII are exposed in this document or client repositories.
