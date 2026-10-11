# Privacy operations draft

Prepared 12 October 2026. These are operational instructions for review by the operator, clinics and legal adviser. They are not signed terms or a compliance certification. No unverified privacy email address, vendor acceptance or statutory deadline is asserted here.

## Incident handling

1. Record when the incident was discovered, affected services, suspected access and the person coordinating response. Keep evidence in restricted storage; do not paste credentials or clinical records into tickets, public GitHub issues or chat logs.
2. Contain access: revoke exposed provider keys and sessions, disable the affected integration, restrict credentials and preserve a recoverable clinical backup. Deleting a secret from source is not revocation.
3. Determine the time window, affected clinics and record categories from provider access logs and application audit logs. Preserve uncertainty rather than declaring “no breach” without evidence.
4. Notify affected clinic operators promptly through verified contacts. Coordinate patient/regulator notifications with counsel using the rules applicable at the incident date. Assign a responsible person and track each applicable deadline.
5. Restore from verified backups, reconcile record counts and tenant ownership, test access controls, then re-enable processing. Record root cause, corrective actions and follow-up review.

Draft patient notice, to be filled with verified facts: “Your clinic is investigating an incident affecting [record categories] during [time period]. We have [containment action]. We will contact you with confirmed findings. For assistance, use [verified clinic contact].” Do not send this without clinic approval and an incident-specific assessment.

## Vendor register

For each vendor record the account/project owner, region, actual terms/DPA URL and revision, acceptance evidence/date, subprocessors, retention configuration, training/data-use configuration, access permissions and reviewer. Nothing in this review proves acceptance.

| Vendor | Intended processing | Current evidence / required action |
| --- | --- | --- |
| Railway | API hosting and local clinical files | Live service inspected; no durable volume. Region reported US West. Restore durable storage before deployment. |
| Supabase | Tenant clinical database | Configured endpoint authenticates but clinical tables were not found. Schema, project region, DPA and backup readiness need verification. |
| Google OAuth | Verified doctor identities | Signature/audience/verified-email checks implemented; production client configuration needs validation. |
| Google Sheets | Consented doctor-owned mirror | Clinic ownership checks and patient/vendor gates implemented. Review Google account security, sharing and terms; mirrored copies must be included in rights/retention actions. |
| Google Gemini | Consented transcript analysis | Known identifier redaction and approval gate implemented. Verify paid-account/data-use terms and actual configuration. |
| Groq | Consented audio transcription | Approval gate implemented. Raw audio can contain identifiers; verify vendor retention and terms. |
| Meta WhatsApp | Consented communication | Approval and patient gates implemented. Verify sender ownership, HMAC secret, token rotation and terms. |

## Patient requests and withdrawal

Publish the actual clinic contact and patient request URL. The new public form stores minimal contact details and an opaque receipt; it does not verify identity. Doctors must review the clinic queue, verify the requester through an established clinic channel, perform the authorized action and record the outcome. Recording completion is an attestation, not proof that external copies were erased.

The consent editor can record withdrawal. Confirm which purposes are withdrawn, stop optional processing, and assess lawful retention duties before deleting clinical records. Include Sheets, message stores, provider retention, exports and backups in the response. Avoid collecting government-ID numbers in the request form.

## Retention decisions required

Each clinic must approve retention periods and the applicable legal/clinical basis. Define separately clinical records, audio, messages, request logs, audit logs and backups. Define legal holds, review/notification steps, restore behavior and erasure of mirrored copies. No five/seven-year period or 48-hour notification rule is assumed universally applicable.

The current voice endpoint transcribes in memory and does not intentionally save uploaded raw audio to disk. This is not a guarantee about browser memory or vendor retention. A legacy owner-only recording remains separate. No automatic clinical-record deletion job has been introduced.

## Clinic agreement requirements

Before signing or publishing terms, establish the operator's legal identity and actual grievance contact. Document clinic/operator processing roles, the clinic's instructions, permitted subprocessors and international processing, security and access obligations, incident cooperation, retention, patient-rights support, exports and termination. Describe the doctor's responsibility for access to their Sheet without treating that responsibility as a waiver of the operator's own duties.

Do not advertise “legally bulletproof”, “DPDP-compliant” or “copyright-cleared” based on these code changes. Verify the applicable requirements and outstanding evidence first.
