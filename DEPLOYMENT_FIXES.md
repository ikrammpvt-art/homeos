# Security and persistence fixes: deployment

The source fixes are deployed to Railway as of 12 October 2026. Durable tenant storage is active and verified. Supabase schema work remains pending; cloud sync is explicitly disabled until the schema is ready. See DEPLOYMENT_REPORT.md for rollout checks and remaining integrations.

## Before deploying

1. Back up the Supabase database and live Railway JSON files. Inspection found no Railway volume; a private live JSON backup was captured. Provision durable storage, restore those records and verify counts before rollout. Set `HOMEO_DATA_DIR` to its mount path (for example `/app/persistent`); keep the packaged repertory database separate. Never deploy the new image into empty clinical storage.
2. Set a new, random `JWT_SECRET` of at least 32 characters on Railway. All previous tokens are rejected by the new session version. Do not use a value copied from the source code.
3. Set `GOOGLE_CLIENT_ID` on the server to the same OAuth client ID as the frontend's `VITE_GOOGLE_CLIENT_ID`. Google sign-in verifies the signature, issuer, audience, expiration and verified email. Arbitrary email/profile selection no longer signs users in.
4. Set `SUPABASE_SERVICE_ROLE_KEY` on Railway, with `SUPABASE_URL`. The server no longer falls back to an anonymous key. Never put a service-role key in a `VITE_` variable.
5. Configure `GMAIL_USER` / `GMAIL_APP_PASSWORD` or `SMTP_USER` / `SMTP_PASS` for email OTP. OTP delivery failures now fail closed. `ALLOW_DEV_OTP_PREVIEW` must be unset in production; production never returns preview codes.
6. Set `WHATSAPP_APP_SECRET` if WhatsApp webhooks are used. Incoming webhook messages require a valid Meta HMAC signature. Manual incoming-message simulation is disabled.
7. Run `server/migrations/20261012_tenant_security.sql` in the Supabase SQL editor. It is transactional and can be run again. It removes permissive public policies/grants, scopes PRN uniqueness to the clinic, adds tenant-linked certificates, enforces patient/visit/certificate clinic relationships, prevents records moving between clinics, and adds a service-only atomic PRN reservation function.
8. Deploy the new source and rebuilt `dist/` together. The Docker image uses the prebuilt `dist/` files. Run `npm test` and `npm run build` before creating that image.
9. Keep `PRIVACY_APPROVED_VENDORS` empty until the corresponding account terms and processing configuration have been reviewed. Supported gate names are `meta`, `google`, and `groq`. Existing patients without current consent do not receive automated messages, Sheet exports or cloud AI processing.

The migration intentionally stops and rolls back if existing records violate its constraints. Do not automatically delete or reassign clinical records to make it pass. Review duplicate PRNs within a clinic, certificates without patients, and visits whose clinic differs from their patient's clinic before retrying.

## Runtime behavior

- Shared master doctor keys and arbitrary first-time passwords no longer work. Existing doctors can sign in with verified Google, email OTP, or their saved doctor password.
- New clinics must configure staff credentials in Front Desk settings before staff can sign in. Existing clinics should rotate published/default staff PINs and passwords. The universal `1234` override has been removed, but a clinic that deliberately has `1234` saved still has that weak PIN until it is changed.
- Clinic codes cannot be renamed through staff settings because they identify stored clinical records.
- Receptionists can register patients and record intake/vitals. Clinical notes, prescriptions, certificates, audit-log reads, and sheet administration require a doctor session.
- Saves submit changed records with their original baseline. Unrelated edits merge; conflicting edits to the same field return HTTP 409. The interface retains edits locally and offers retry or download-and-reload.
- Failed cloud saves stay marked pending in the tenant file. Later loads retry them; an older cloud response cannot overwrite a newer pending local save.
- The JSON tenant vault requires one API instance with persistent storage at `HOMEO_DATA_DIR` (default `data/`). Cloud PRN reservations support concurrent requests through PostgreSQL; horizontal scaling of the complete save pipeline requires database transactions instead of per-instance JSON merging.
- Legacy Google Sheet rows belonging to different PRNs are never deduplicated merely because they share a phone number. Existing historically merged rows require manual recovery from backups; the code cannot reconstruct lost data.

## Verification completed locally

The automated suite runs against temporary synthetic data and mocked Google/Supabase services. Browser checks used an isolated synthetic clinic: verified email login, new patient plus OPD registration, vitals autosave, and persistence after reload. No real patient records were modified.

The SQL migration was reviewed but was not executed against the live database. Real Google OAuth, SMTP delivery, and Supabase policies must be checked after deployment.
