# Public pages review

Prepared 25 October 2026 on `jkexp`. These pages are local and uncommitted. They have not been published or entered in Google Console.

## Pages to review

- Information/home page: http://localhost:4173/about/
- Privacy policy: http://localhost:4173/privacy-policy/
- Terms of service: http://localhost:4173/terms/

After publication, the corresponding Google Branding values will be:

| Field | URL after deployment |
| --- | --- |
| Application home page | https://homeos.tanush-medical.workers.dev/about/ |
| Application privacy policy link | https://homeos.tanush-medical.workers.dev/privacy-policy/ |
| Application Terms of Service link | https://homeos.tanush-medical.workers.dev/terms/ |

The operator name **Mediaxlab** and contact **connectwithhomeos@gmail.com** come from the existing published HomeoOS privacy policy. Please confirm those details and the new wording before publication. The Google developer-notification email in the screenshot is a separate setting.

Public pages do not establish Google approval. The requirement for an owned, verified domain remains unresolved for the current `workers.dev` address. No migration to `homeos.in` is included.

## Design decisions

Reading this as public product information and policy documents for clinic staff and patients, using the existing clinical visual language in `DESIGN.md`.

- Energy 1: quiet headings and factual copy support reading about clinic records.
- Rhythm 2: the opening summary, paired definitions, connection details and contact section serve different reading tasks.
- Motion 1: links and theme changes respond directly; no entrance or looping animation.
- Color: existing teal identifies links and the app action; slate provides the document text and background.
- Typography: the system font follows DESIGN.md and keeps public documents independent of external font requests.
- Layout: a narrow document column keeps policy lines readable; definition pairs stack on small screens.
- Spacing: larger breaks separate policy topics; the phone header stacks rather than compressing controls.
- Controls: the optional theme button follows the same saved preference as the app; it stays hidden when JavaScript is disabled.
- Content: descriptions come from current code and project architecture; no customer counts, testimonials, certification claims or new pricing terms were invented.
- Assets: product name is text; no logo, photo, illustration, feature card or decoration was added.

## Verification evidence

- Build: `npx -p node@22.23.4 npm run build`, exit 0. Existing missing site-verification env warning remains; zero build errors.
- Unit tests: 46/46 passed with Node 22.23.4.
- Secret scan: no secrets found. `git diff --check` passed.
- HTTP: all three pages, both shared assets and internal destinations returned 200 from the built Vite preview. Each document had a distinct title and no React app root.
- Layout: 24 browser measurements across all three pages, light/dark themes and actual CSS viewport widths 320, 389, 767 and 1276px. No horizontal overflow; all visible controls at least 44px in each dimension.
- Contrast: computed foreground/background checks found no text below 4.5:1 in either theme at those widths.
- Keyboard: Tab reached the header, theme button, content links, contact and footer links. Focus outlines were visible during keyboard use. Enter on the skip link focused the main content; the following Tab reached the first content link.
- Click-through: each sign-in policy link opened its distinct public page; each page's sign-in link returned to the app. The app action returned to sign-in. About-page privacy/terms links, terms-to-privacy link, footer navigation and theme changes were exercised.
- External actions: Google policy and account-connections destinations are official Google URLs. Email link points to the existing published privacy contact. No message was sent or Google account setting changed.
- Console: no console entries on the public pages or sign-in snapshot used for the check.
- Storage: the public-page script reads/writes only `homeos_theme`; no account session, clinic row or API call is required to read these documents.

## Antislop delivery gate

User selected **during the work**. Each PASS describes the local implementation, not deployment or legal approval.

### Hard gate

- R-02 PASS: new HTML and visible link copy contain no em dash.
- R-03 PASS: all 24 browser layout measurements had no overflow and controls at least 44px.
- R-17 PASS: no unsourced user counts, performance numbers or uptime claims.
- R-18 PASS: no testimonials or invented people.
- R-23 PASS: the three requested pages and their links use text branding from the existing product; no new visual assets.
- R-24 PASS: internal navigation destinations and shared assets returned 200 and the document routes had distinct titles.
- R-25 PASS: computed contrast checks passed 4.5:1 across the measured themes and widths.
- R-26 PASS: internal links navigated, the theme changed, the skip link focused content; external links have real destinations.
- R-27 PASS: documents contain static text, with no data-fetching UI needing loading, empty or error states; the existing sign-in states are retained.
- R-28 PASS: no template FAQ.
- R-32 PASS: keyboard traversal and visible focus checked; skip-link activation verified.
- R-33 PASS: UI changes were authored in source with apply_patch; no source-rewriting helper script.
- R-34 PASS: both themes passed contrast/layout checks and the theme button changed the saved preference.
- R-35 PASS: built pages ran in Vite preview; navigation, theme and keyboard checks are recorded above; console snapshots were empty.
- R-36 PASS: technical claims about the grant and token storage were checked against googleDrive.js and sheetsApi.js; no compliance certification claimed.
- R-37 PASS: DESIGN.md supplied clinical colors, system type and restrained dials.
- R-38 PASS: operator/contact are sourced from the published policy, product behavior from code; no placeholder or fictional content presented as a feature.

### Purpose gate

- R-01 PASS: existing teal/slate palette; no gradient or ornamental color effect.
- R-04 PASS: no new icons.
- R-06 PASS: system font follows DESIGN.md and avoids a font-service dependency for policy reading.
- R-07 PASS: no background pattern.
- R-08 PASS: links have action labels without decorative arrows.
- R-09 PASS: no decorative badges or status dots.
- R-10 PASS: no glass or backdrop blur.
- R-12 PASS: no floating shadows; one document border separates text from the canvas.
- R-13 PASS: no glow.
- R-14 PASS: no feature-card grid; definition pairs describe actual clinic work.
- R-19 PASS: no animation; theme and links respond to deliberate input.
- R-22 PASS: no illustrations or stock visuals.

### Liveliness

- Dials PASS: Energy 1 / Rhythm 2 / Motion 1 stated and reflected in the document layout.
- Focal point PASS: each page has one h1 introducing its task.
- Whitespace PASS: topic breaks and document margins establish reading structure.
- Accent PASS: teal is reserved for navigable links, focus and the app action.
- Identity PASS: clinic-specific definitions and the Drive-copy explanation use the clinical product voice.
- Design Read PASS: stated before implementation and grounded in DESIGN.md.

### Craftsmanship and quality locks

- C-1 PASS: major choices have written reasons above.
- C-2 PASS: controls have verified actions or real external destinations.
- C-3 PASS: sections explain clinic work, data handling, use conditions and contact; no filler marketing sections.
- C-4 PASS: two themes, four widths and keyboard use verified.
- C-5 PASS: factual product behavior checked; no invented social proof.
- R-05 PASS: narrative, definitions, connection and contact structures follow the content.
- R-11 PASS: 8px control radii match DESIGN.md; documents stay rectangular.
- R-15 PASS: labels name actions, including Open HomeoOS and Read the privacy policy.
- R-16 PASS: new copy uses concrete clinic language without marketing buzzwords.
- R-20 PASS: the clinical palette, record vocabulary and Google-copy explanation are specific to HomeoOS.
- R-21 PASS: working light/dark choice uses the app's saved theme preference.
- R-29 PASS: one teal accent plus slate/white neutrals.
- R-30 PASS: uses this project's DESIGN.md, not another product's interface.
- R-31 PASS: reasons for color, typography, structure, spacing, controls and assets are recorded above.

## Still unverified

Owner approval of public wording and contact details, deployment of these files, Google ownership/branding approval, saved Console values, publication of the OAuth app, and a real sheet connection. No code or database access-control change was made by this chunk.
