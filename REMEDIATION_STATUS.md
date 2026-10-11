# Remediation status — 12 October 2026

The pasted plan is not fully implemented. Local source fixes are distinct from live infrastructure changes. No legal-compliance certification is claimed.

| Plan item | Status | Evidence / next step |
| --- | --- | --- |
| Authentication, tenant isolation and record persistence defects | Fixed locally | Signed server sessions, verified Google identities, protected routes, role restrictions, conflict-aware saves, tenant PRNs and complete cloud record mapping. |
| Repository private | Verified | GitHub connector reported a private repository. |
| Secrets removed from current application source / environment template | Local source reviewed | Placeholder `.env.example`; leaked secrets still exist in Git history. |
| Rotate all leaked keys | Pending | Provider keys must be revoked and replaced; source removal alone does not revoke a key. |
| Remove current clinical files / purge Git history | Local tracking removal staged; history purge pending | Nine tracked clinical JSON files were privately backed up and removed from the index while preserved on disk. Earlier secrets and records remain in history; controlled history cleanup and key revocation are still required. |
| Repertory provenance | Partial | `PROVENANCE.md` records owner-supplied origins, upstream licence differences, actual source counts and file fingerprints. Digital-edition rights and modern additions remain unresolved. |
| India database migration | Pending | Configured Supabase REST endpoint returned missing-table errors. No live SQL migration or region move was completed. |
| Durable Railway storage | Pending, deployment blocker | Live service has no mounted volume. A private compressed backup of its nine JSON data files was captured before changes. Preserve and restore those records into durable storage before deployment. |
| Consent screen | Implemented locally | Separate registration/clinical, WhatsApp, AI and Sheet choices; English/Hindi/Marathi notice and item labels; server-recorded timestamp and actor. Existing patients are not silently opted in. |
| Guardian verification | Partial | Clinic identity-check attestation is recorded; no phone OTP or government-ID verification was implemented. Do not claim automated identity verification. |
| WhatsApp opt-in enforcement | Implemented locally | Stored patient permission plus approved vendor required; queued summaries recheck at dispatch. Ambiguous phones and unknown patients cannot default into PEACE. |
| AI minimization / vendor gates | Implemented locally, limited | Known identifiers, email and phone scrubbed before Gemini; vendor gates deny by default. Raw audio necessarily reaches Groq when approved. Redaction is not guaranteed anonymization. |
| Sheet opt-in enforcement | Implemented locally | Automatic exports and event sync require patient permission and Google approval. Legacy unrestricted webhook disabled. |
| Vendor DPA acceptance / register | Pending | `PRIVACY_APPROVED_VENDORS` defaults empty. Set only after actual account terms and processing configuration are verified. No acceptance dates were invented. |
| Patient-rights public page and disposition workflow | Implemented locally, clinic verification required | `/patient-rights?clinic=CODE` accepts requests with opaque receipts; doctor-only clinic queue records identity-check attestation and outcome. Closure does not automatically export or erase records. Consent editor supports recording withdrawal. |
| Clinical retention / audio expiry | Pending | No automatic clinical deletion was introduced. Policy and implementation must include backups and mirrored copies. |
| Clinic contract, grievance contact, incident runbook | Draft operational guidance | `PRIVACY_OPERATIONS.md` provides incident steps, vendor register and retention/contract requirements. Actual operator details, accepted terms and legal review remain pending. |
| Deploy and validate live changes | Pending | Production JWT secret, OTP sender, webhook HMAC secret, durable data and database schema need readiness checks. |

Local validation: 42 automated checks pass; `npm run build` passes with no errors. Tests use isolated temporary storage, synthetic records and mocked providers. See `DEPLOYMENT_FIXES.md` for rollout requirements. Docker and Railway upload exclusions prevent copying private backups, mutable clinical files and raw audio into new images; therefore a data restore is mandatory before production rollout. Mutable files can now share `HOMEO_DATA_DIR`; the repertory database stays in the packaged `data/` directory.
