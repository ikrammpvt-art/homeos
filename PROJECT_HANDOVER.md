# PROJECT HANDOVER & MASTER SPECIFICATION
# Homeos (homeos.in) - Modern Classical Homeopathy EMR, Voice AI & Super-Repertory

> **For any AI Assistant or Developer opening this folder on another Mac:**  
> This file contains the complete operational context, architecture, credentials, database details, domain setup, and instructions to run and develop Homeos with zero guesswork.

---

## 1. Quick Start on Any Mac (1-Click Run)

To run this entire system on any Mac:

### Method A (Double-Click - Recommended):
Double-click **`start_mac.command`** in Finder.  
*It will automatically check for Node.js, install packages if needed, decompress the master database if needed, start the local server on `http://localhost:3000/`, and open your browser automatically.*

### Method B (Terminal):
```bash
# 1. Install dependencies (if first time)
npm install

# 2. Start development server & repertory API
npm run dev
```
Open **`http://localhost:3000/`** in your browser.

---

## 2. Project Mission & Value Proposition

* **Replaces RadarOpus / Zeus Soft / Hompath:** Legacy systems that charge doctors ₹1,20,000 to ₹2,50,000+ per license and force physical USB hardware security dongles (HASP/Sentinel lock).
* **Zero Dongle Lockout:** Operates 100% offline directly on any Mac or Windows PC via local SQLite 3 with zero external hardware keys.
* **Vernacular Voice AI Dictation:** Built-in Web Speech API listening for Hindi (`hi-IN`), Marathi (`mr-IN`), and Indian English (`en-IN`), automatically converting conversational colloquial patient statements into structured Kentian rubrics and remedy scores.
* **Super-Repertory Parity:** Ingests **178,815 classical rubrics** and **1,929,119 remedy links** from all 5 classical masters (Kent, Boger, Bönninghausen, Boericke, and Allen).
* **Law of Similars Mathematical Scoring:**
  $$\text{Remedy Score} = \sum (\text{Grade} \times \text{Weight})$$
  Ranked by symptoms covered and total grade score to identify the single *Simillimum*.

---

## 3. Data & Cases Storage (100% Self-Contained in this Folder)

All patient cases, clinic records, and databases are stored locally in the **`data/`** directory inside this folder:

| File Path | Description | Details |
| :--- | :--- | :--- |
| **`data/clinic_data.json`** | **Master Patient & Consultation Cache** | All patient profiles (PRN), OPD visits, LSMC totality symptoms, functional matrix timelines, prescriptions, and certificates. Auto-syncs on every change. |
| **`data/homeopathy_master.db`** | **Master SQLite Repertory DB** | 150 MB SQLite 3 database with FTS5 search index (0.22ms execution), 178k rubrics, 1.93M links, 2,477 remedies, and 686 Boericke monographs. |
| **`data/homeopathy_master.db.gz`** | **Compressed DB for Git/Transfer** | 46 MB compressed archive of the master repertory database. Auto-decompresses on first run. |
| **`data/audit_logs.json`** | **Medical Audit Trail** | Tamper-evident logging of all doctor logins, patient record accesses, and prescription prints. |
| **`data/sheet_config.json`** | **Sync Configuration** | Webhook configuration for optional clinic backup sync. |
| **`data/backups/`** | **Automated Rolling Backups** | Timestamped snapshots of `clinic_data.json` kept on updates. |

---

## 4. Live Cloud Domain & Production Deployment

* **Official Brand Name:** **Homeos**
* **Live Production URL:** **`https://homeos.in`** (and **`https://www.homeos.in`**)
* **Cloud Platform:** Railway (`sanjeevani-homeocare` project)
* **Domain Registrar:** GoDaddy (`homeos.in`)
* **Live DNS Setup (Active on GoDaddy):**
  * `A` Record: `@` $\rightarrow$ `69.46.46.64`
  * `CNAME` Record: `www` $\rightarrow$ `ptb6vf3v.up.railway.app`
  * `TXT` Verification: `_railway-verify` $\rightarrow$ `railway-verify=0688f3e5e31c749a4d7906cdb3282d3aabf5af7d59d7230b50added4491a0c5e`
  * `TXT` Verification: `_railway-verify.www` $\rightarrow$ `railway-verify=db5fa2c6add852aef15037258e2e75a9dc372c92cabf0f8bb7226bfc14dc54ee`
* **SSL Certificates:** Issued by Let's Encrypt via Railway Hikari edge (HTTP/2 200).

---

## 5. Doctor & Staff Security Access Codes

* **Senior Doctor / Super-Admin Access Keys:**
  * `DOCTOR77`
  * `SANJEEVANI2026`
  * `DR-2026`
  * `KULKARNI100`
  * `HOMOEO99`
* **Front Desk / Staff PIN:** `1234`
* **Default Active Clinic Code:** `PEACE` (or `SANJEEVANI`)

---

## 6. Project Architecture & Directory Map

```
.
├── start_mac.command           # 1-Click macOS Finder Launcher
├── run.sh                      # Shell launch wrapper
├── PROJECT_HANDOVER.md         # THIS COMPLETE HANDOVER MANUAL
├── memory.md                   # Full master specification & case studies
├── package.json                # React 19, TypeScript, Vite 8, Tailwind v4
├── vite.config.ts              # Vite config embedded with Repertory API plugin
├── data/
│   ├── clinic_data.json        # ALL PATIENT CASES & VISITS (Local Master Cache)
│   ├── homeopathy_master.db    # SQLite 3 Super-Repertory (178k rubrics, 1.93M links)
│   ├── homeopathy_master.db.gz # Compressed Git archive
│   └── audit_logs.json         # Medical audit logs
├── server/
│   ├── repertoryApi.js         # Native node:sqlite API & FTS5 search engine
│   ├── clinicDataService.js    # Local case persistence & rolling backup engine
│   ├── prodServer.js           # Production HTTP server with asset caching
│   ├── auditService.js         # Medical audit trail service
│   ├── tokenService.js         # JWT session management
│   ├── otpService.js           # Doctor authentication service
│   └── rateLimiter.js          # In-memory IP rate limiting
└── src/
    ├── App.tsx                 # Main layout & navigation
    ├── context/
    │   ├── ClinicContext.tsx   # Global patient/case state synced with data/clinic_data.json
    │   ├── AuthContext.tsx     # Role-based auth (Doctor vs Receptionist)
    │   └── SecurityContext.tsx # Screen lock & security audit
    ├── components/
    │   ├── PatientMaster.tsx   # Form22 patient registration & HTML5 webcam
    │   ├── OpdDesk.tsx         # Token queue, vitals & auto-BMI triage
    │   ├── CasePaper.tsx       # 12-tab classical case paper & dual print engine
    │   ├── RadarRepertoryDesk.tsx # Synthesis grid, clipboards & Boericke MM
    │   ├── AiVoiceCaseTakingModal.tsx # Hindi/Marathi/English NLP voice case taking
    │   ├── FunctionalMatrixView.tsx # IFM 7-node functional matrix & lifeline
    │   └── CertificatesDesk.tsx # 6 printable medical certificates
    └── services/
        ├── hindiCaseSynthesizer.ts # Voice AI NLP translation to Kentian rubrics
        └── repertoryService.ts     # Client client for local SQLite API
```

---

## 7. Recent System Updates (Sept 2026)
* **PRN Shortened to 4-Digit Sequential (`0001`, `0002`...)**: Replaced long clinic prefixes (`PEACE.../00002`) with clean sequential numbers starting at `0001`. Form 22 PRN is now editable with auto-syncing CODE128 barcode.
* **1-Click Front-Desk Link with PIN**: Doctor can copy reception link (`?desk=reception&code=PEACE`) and share with receptionist. Secure 4-digit PIN verification (`1234`).
* **Hinglish Real-Time Voice Case Taking**: Transcripts are recorded in phonetic Hinglish/Marathi Latin alphabet directly without translating to English, persisting across saves and Google Sheets CRM sync.
* **Master Repertory Engine**: 178,815 rubrics, 1.93M remedy links, and 2,477 remedies running on local SQLite + FTS5 full-text search.

---

## 8. How to Transfer / Open on Your Laptop

### Method A: Instant AirDrop (Recommended for Mac to Mac)
1. In Finder on this Mac, right-click the folder **`homopathy saas`** on your Desktop.
2. Click **Share** > **AirDrop** and select your laptop.
3. Accept the transfer on your laptop.
4. On your laptop, open the folder and double-click **`start_mac.command`**.

### Method B: Copy to USB Pendrive
1. Copy the **`homopathy saas`** folder to any USB drive.
2. Paste it on your laptop's Desktop.
3. Double-click **`start_mac.command`**.

### Method C: Open in Google Antigravity on Your Laptop
* Open the **`homopathy saas`** folder in the Antigravity app on your laptop.
* Antigravity reads this `PROJECT_HANDOVER.md` and `memory.md` automatically, so it immediately knows the full conversation history, project context, and credentials.
