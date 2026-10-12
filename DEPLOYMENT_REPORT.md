# Deployment report — 12 October 2026

The security and consent release is live at https://homeos.in. Railway's GitHub deployment reported success, with a persistent volume mounted at `/app/persistent`. The final cleaned-history release retains the same storage and includes the follow-up voice-fallback safeguards.

## Verified

- `npm test`: 44 checks passed using temporary synthetic data and mocked providers.
- `npm run build`: passed with no errors; the optional site-verification environment placeholder still produces a warning.
- Restored-registry production startup, health endpoint and protected routes passed local smoke checks.
- `/healthz`: HTTP 200 with `{ "ok": true }` on homeos.in.
- Unauthenticated clinic-data request: HTTP 401.
- Public patient-rights page: HTTP 200.
- All nine clinical JSON backup files were restored and compared byte for byte against a private download from the volume before rollout.
- Deployed authenticated API reads returned two SANJEEVANI patients and no visits/certificates. PEACE, PONAM and MEDIA were empty. Counts matched both the earlier and fresh private backups.

## Access after credential revocation

The signing key was replaced. Stored clinic passwords and PINs exposed in historical Git files were revoked, including default staff credentials. Doctors should use verified Google sign-in and configure new staff access in Front Desk settings. Do not reuse exposed passwords or PINs. Staff password/PIN sign-in remains unavailable until new credentials are saved.

## Restricted integrations

Supabase sync is explicitly disabled because the configured project returned missing-table errors and its SQL tools were unavailable. Tenant JSON on the persistent volume is the current operational store; use one API instance. The cloud schema and India-region migration are still pending.

Google OAuth client ID is configured. Email OTP has no SMTP sender configured. WhatsApp has no webhook HMAC app secret configured. Optional external processing remains denied until patient consent and reviewed vendor approval are present. Do not silently enable these features using old leaked provider credentials.

## Remaining security and legal work

Provider keys for Supabase, Meta, Google, Groq and Gemini still require account-level revocation/replacement where exposed. Rewritten Git history removes the detected secrets and clinical payloads from the release's reachable commits, but cached GitHub objects, old clones and prior deployment images can retain copies. Coordinate cache removal with GitHub and rotate keys regardless of repository privacy.

Repertory digital-edition licensing, accepted vendor terms, retention, grievance contacts and contract review remain unresolved. The guardian flow records a clinic attestation, not an automated OTP/government-ID verification. These limits are recorded in PROVENANCE.md, PRIVACY_OPERATIONS.md and REMEDIATION_STATUS.md; no legal-compliance certification is claimed.

Patient-photo follow-up: direct browser Supabase uploads were removed after a secret key was found in a VITE variable. New captured photos are compressed locally and saved in protected tenant records. External stock-image URLs now render initials instead of unrelated portraits. The configured Supabase project reported no storage buckets. The exposed browser key differs from the server key and still requires revocation. Build and Docker checks reject detected secrets in browser assets.
