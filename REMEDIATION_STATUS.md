# Remediation status — 12 October 2026

The pasted plan is not fully implemented. The code fixes are deployed with verified durable Railway storage. Supabase and some external integrations remain pending. No legal-compliance certification is claimed.

| Plan item | Status | Evidence / next step |
| --- | --- | --- |
| Authentication, tenant isolation and record persistence defects | Deployed | Signed server sessions, verified Google identities, protected routes, role restrictions, conflict-aware saves, tenant PRNs and complete cloud record mapping. |
| Repository private | Verified | GitHub connector reported a private repository. |
| Secrets removed from current application source / environment template | Local source reviewed | Placeholder `.env.example`; leaked secrets still exist in Git history. |
| Rotate leaked keys and credentials | Partial | Signing key replaced; stored clinic passwords and PINs exposed in Git revoked. Provider keys still require account-level revocation and replacement. |
| Remove clinical files / rewrite Git history | Cleaned release history | Clinical JSON, old bundles and named consultation examples removed from rewritten history; provider token/private-key patterns redacted. Private original Git bundle retained. Cached GitHub objects and other copies require separate cleanup; key revocation remains necessary. |
| Repertory provenance | Partial | `PROVENANCE.md` records owner-supplied origins, upstream licence differences, actual source counts and file fingerprints. Digital-edition rights and modern additions remain unresolved. |
| India database migration | Pending | Configured Supabase REST endpoint returned missing-table errors. No live SQL migration or region move was completed. |
| Durable Railway storage | Active and verified | Persistent volume mounted at /app/persistent. Nine JSON files restored and byte-verified. Deployed API preserves both SANJEEVANI patients; PEACE, PONAM and MEDIA remain empty. |
| Consent screen | Deployed | Separate registration/clinical, WhatsApp, AI and Sheet choices; English/Hindi/Marathi notice and item labels; server-recorded timestamp and actor. Existing patients are not silently opted in. |
| Guardian verification | Partial | Clinic identity-check attestation is recorded; no phone OTP or government-ID verification was implemented. Do not claim automated identity verification. |
| WhatsApp opt-in enforcement | Deployed | Stored patient permission plus approved vendor required; queued summaries recheck at dispatch. Ambiguous phones and unknown patients cannot default into PEACE. |
| AI minimization / vendor gates | Deployed, limited | Known identifiers, email and phone scrubbed before Gemini; vendor gates deny by default. Raw audio necessarily reaches Groq when approved. Redaction is not guaranteed anonymization. |
| Sheet opt-in enforcement | Deployed | Automatic exports and event sync require patient permission and Google approval. Legacy unrestricted webhook disabled. |
| Vendor DPA acceptance / register | Pending | `PRIVACY_APPROVED_VENDORS` defaults empty. Set only after actual account terms and processing configuration are verified. No acceptance dates were invented. |
| Patient-rights public page and disposition workflow | Deployed, clinic verification required | `/patient-rights?clinic=CODE` accepts requests with opaque receipts; doctor-only clinic queue records identity-check attestation and outcome. Closure does not automatically export or erase records. Consent editor supports recording withdrawal. |
| Clinical retention / audio expiry | Pending | No automatic clinical deletion was introduced. Policy and implementation must include backups and mirrored copies. |
| Clinic contract, grievance contact, incident runbook | Draft operational guidance | `PRIVACY_OPERATIONS.md` provides incident steps, vendor register and retention/contract requirements. Actual operator details, accepted terms and legal review remain pending. |
| Deploy and validate live changes | Deployed with restricted integrations | New signing key and durable storage active. Health and access checks pass. Google client configured. SMTP sender, WhatsApp HMAC secret and Supabase schema are unavailable; those paths fail closed. |

Local validation: 44 automated checks pass; `npm run build` passes with no errors. Tests use isolated temporary storage, synthetic records and mocked providers. See `DEPLOYMENT_FIXES.md` for rollout requirements. Docker and Railway upload exclusions prevent copying private backups, mutable clinical files and raw audio into new images; therefore a data restore is mandatory before production rollout. Mutable files can now share `HOMEO_DATA_DIR`; the repertory database stays in the packaged `data/` directory.
