# HomeOS landing page: brief for the UI developer (DRAFT v1, 2026-11-03)

Owner: Mediaxlab (HomeOS). Status: draft for owner review. Nothing here is live.
Every line marked **[OWNER]** needs a real fact from the owner before launch. Do not fill those with made-up numbers, names or quotes.

---

## 1. What the page is for

**Product:** HomeOS, a web app for classical homeopathy clinics in India. Doctors and front-desk staff use it to register patients, run the OPD queue, write case papers, search the repertory, and print prescriptions and certificates.

**Who reads the page:**
1. Homeopathic doctors who run their own clinic (main reader, decides to sign up).
2. Clinic receptionists and assistants (use it every day, do not decide).
3. Google's reviewers (they check that a public home page explains the app and links the privacy policy).

**What we want the reader to do:**
- Main action: **Sign in** (existing users) or **Ask for access** (new clinics). **[OWNER]** Pick one: open sign-up, or "contact us for access". Today the app needs a one-time activation PIN from us, so "Ask for access" is the honest default.
- Second action: read how the clinic's data is kept (privacy section).

**Where it lives:** the public home page, before sign-in. The app itself stays at the sign-in screen after the visitor clicks "Sign in".

---

## 2. Look and feel (from `DESIGN.md`, must follow)

| Item | Rule |
|---|---|
| Mood | Calm, clinical, trustworthy. Energy 1 of 5. No hype. |
| Background | `#f8fafc` (slate-50); cards `#ffffff` with 1px `#e2e8f0` border |
| Text | Headings `#0f172a`; body `#475569` / `#64748b` |
| Main colour | Deep teal `#0f766e` (buttons, links); hover `#134e4a` |
| State colours | Emerald `#059669`, amber `#d97706`, rose `#e11d48`. Only for status, never decoration |
| Not allowed | Blue-to-purple gradients, neon, glass blur on content, rainbow badges, big floating shadows |
| Font | Inter / system-ui. Monospace only for IDs like a PRN |
| Radius | 8px buttons/cards, 12px large panels. No pill-shaped cards |
| Motion | Colour fades of 150ms only. No bouncing, no scroll-triggered animations |
| Dark mode | Supported. Reuse the theme switch already in `public/public-pages.js` (`homeos_theme`) |

Images: real screenshots of the app with **fake patient data only** (never a real patient's name, face or phone number). No stock photos of smiling doctors, no AI-generated people, no 3D blobs.

---

## 3. Page structure (top to bottom)

### 3.1 Header (sticky, white, thin border underneath)
- Left: the Homeos logo. Never add a "by Mediaxlab" label (owner rule, 2026-11-04).
- Right: links `Features`, `Privacy`, `Contact`; theme switch; button **Sign in** (teal outline).
- Mobile: links fold into a menu button; "Sign in" stays visible.

### 3.2 Hero
- **Headline:** Clinic records for homeopathy practice
- **Sub-line:** Register patients, run the OPD queue, write the case paper and print the prescription, all in one place your whole clinic can use.
- **Buttons:** **Ask for access** (solid teal) · **Sign in** (outline)
- **Small line under buttons:** Works in the browser on a computer, tablet or phone. Nothing to install.
- **Right side / below on mobile:** one screenshot of the OPD queue or case paper, inside a plain bordered frame.

### 3.3 "A day in the clinic" (how it works, 4 steps in a row; stacked on mobile)
1. **Reception registers the patient.** Name, age, contact and photo. Every patient gets a clinic number (PRN) and a HomeOS Patient ID.
2. **The patient joins the OPD queue.** Staff record triage and vitals before the doctor sees them.
3. **The doctor takes the case.** A 12-tab case paper keeps complaints, history, mind, physical generals and notes for each visit.
4. **Prescription and follow-up.** Print the prescription with dose and timing, and set the next visit date.

### 3.4 Features (card grid: 3 columns desktop, 2 tablet, 1 phone)
Each card: small line icon (one colour, teal), title, 1–2 lines.

| Title | Text |
|---|---|
| Patient register | Find any patient and open their full visit history. **[OWNER]** confirm search fields (name, phone, PRN). |
| OPD queue | See who is waiting, who is with the doctor and who is done, for today and past days. |
| Case paper | Twelve sections for classical case taking, saved visit by visit. |
| Repertory | Search 178,815 rubrics across 2,477 remedies and copy rubrics into the case. |
| Voice case taking (optional) | Record the consultation in Hindi, Marathi or English and get a draft case summary. The doctor checks and edits it before it is saved. |
| Prescriptions | Print a clean prescription with remedy, potency, dose and timing. |
| Certificates | Prepare medical and fitness certificates for the doctor to sign. |
| WhatsApp desk (optional) | Message patients from the clinic's WhatsApp number. **[OWNER]** confirm what it sends (reminders?). |
| Copy in Google Sheets (optional) | Keep a spreadsheet copy of visits in the clinic owner's own Google Drive. One row per visit. |

Note for the developer: mark "optional" features with a small grey tag, not a coloured badge. **[OWNER]** confirm which optional features are switched on for new clinics.

### 3.5 Roles ("Built for the whole clinic", 3 columns)
- **Clinic owner:** sets up the clinic, adds staff, chooses who can see what.
- **Doctor:** case paper, repertory, prescriptions, certificates.
- **Receptionist:** registration and the OPD queue. Receptionists cannot open the case paper or repertory.

### 3.6 Patient data and privacy (important for trust and for Google)
Plain bordered panel, no shield icons or padlock art.
- Each clinic sees only its own patients. The database itself blocks one clinic from reading another clinic's records.
- Staff sign in with their own account. New staff need a one-time activation PIN.
- The Google Drive copy is optional. HomeOS can only touch the files it creates; it does not ask for your whole Drive.
- Disconnecting Google stops future copies. It does not delete the spreadsheet you already have.
- Links: **Read the privacy policy** (`/privacy-policy/`) · **Read the terms** (`/terms/`)

**[OWNER]** Only add "data stored in India (Mumbai)" after the new servers are live there. Do not claim it before.

### 3.7 Proof (leave empty until real)
- Space for 1–3 short quotes from real doctors using HomeOS, with name, clinic and city, **with their written permission**.
- Space for one real number (for example clinics or visits recorded).
- **[OWNER]** If we have none yet, the developer removes this section completely. Do not ship placeholder quotes or "Trusted by 1000+ clinics".

### 3.8 Pricing (optional section)
**[OWNER]** Price, free trial (yes/no), what is included. If not decided, replace the section with one line: "Write to us for pricing for your clinic."

### 3.9 Questions (accordion, 5–6 items)
- **Do I need to install anything?** No. HomeOS opens in Chrome, Edge or Safari.
- **Can my receptionist use it?** Yes. The owner adds staff and each person signs in with their own account.
- **Does the AI write the prescription?** No. Voice case taking makes a draft summary. The doctor reviews it and decides the prescription.
- **Can I take my data out?** Yes. The clinic can export records, and the optional Google Sheets copy stays in the owner's Drive.
- **Does it work in Hindi or Marathi?** Voice case taking understands Hindi, Marathi and English. **[OWNER]** confirm whether the screens are English only.
- **How do I start?** Write to us at connectwithhomeos@gmail.com and we will set up your clinic.

### 3.10 Final call to action (plain teal-tinted band)
- Line: Set up HomeOS for your clinic.
- Buttons: **Ask for access** · **Sign in**

### 3.11 Footer
- The Homeos logo (no "by Mediaxlab" label)
- Links: About (`/about/`), Privacy policy (`/privacy-policy/`), Terms (`/terms/`), Contact `connectwithhomeos@gmail.com`
- Line: Patients should contact their treating clinic about their care or records.
- **[OWNER]** Registered business address and phone, if you want them shown.

---

## 4. Buttons and where they go

| Button | Goes to |
|---|---|
| Sign in | The app's sign-in screen (current root `/` today; the developer confirms the final path with us) |
| Ask for access | `mailto:connectwithhomeos@gmail.com?subject=HomeOS access for my clinic` (or a form later, **[OWNER]**) |
| Privacy / Terms / About | `/privacy-policy/`, `/terms/`, `/about/` (pages already exist) |

---

## 5. Technical rules (hard limits, the site will block anything else)

The site's security policy (`public/_headers`) only allows:
- Scripts from our own site. **No** Google Analytics, Hotjar, chat widgets, CDN scripts or inline `<script>`.
- Fonts from our site or Google Fonts only.
- Images from our site (plus `data:`). Put all images in the repo; no hot-linking.
- No iframes (no embedded YouTube/Maps). Link out instead.

Build it like the existing pages: static HTML in `public/<page>/index.html`, sharing `public/public-pages.css` and `public/public-pages.js`. No login or patient data on this page. **[OWNER]** If the developer prefers React, tell us first: the home page path is currently the app's sign-in screen and moving it needs a code change on our side.

---

## 6. Mobile, accessibility, performance

- Check at 320, 390, 768 and 1280px wide. No sideways scrolling.
- Tap targets at least 44×44px. Text at least 16px for body on phones.
- Text contrast at least 4.5:1, in light and dark mode.
- Keyboard: every link and button reachable with Tab, visible focus ring, a "Skip to content" link (the existing pages have one).
- Screenshots need `alt` text that says what the screen shows.
- Page weight under ~1 MB; images in WebP/AVIF with width and height set.

## 7. Search and sharing

- Title: `HomeOS | Clinic records for homeopathy practice`
- Description: `Patient registration, OPD queue, case paper, repertory, prescriptions and certificates for homeopathy clinics.`
- Open Graph image 1200×630: wordmark + one screenshot (fake data).
- Favicon: reuse the existing app icon.

## 8. What the developer should hand back

1. Desktop and mobile designs (Figma or images) for review first.
2. Then the HTML/CSS in `public/`, light and dark mode.
3. A short list of every image used and where it came from.

## 9. Open questions for the owner (fill before launch)
1. Ask for access vs open sign-up?
2. Pricing and trial?
3. Any real doctor quotes we have permission to use?
4. Which optional features (voice, WhatsApp, Sheets) are on for new clinics?
5. Screens in English only, or also Hindi/Marathi?
6. Business address/phone in the footer?
7. Final domain for launch (today: the workers.dev test site; homeos.in later).
