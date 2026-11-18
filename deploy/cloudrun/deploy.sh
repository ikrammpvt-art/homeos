#!/usr/bin/env bash
# Deploys the HomeoOS server to Google Cloud Run (Mumbai) and sets up the one-minute sheet copy.
# NOT yet run by the assistant. Read DEPLOY.md first; run the steps one at a time, not the whole file blindly.
#
#   1. Put your values in the variables below (none of them is a secret).
#   2. Create each secret ONCE with:  printf %s "THE-VALUE" | gcloud secrets create NAME --data-file=-
#      (type the value in your own terminal; never paste it into chat or a file)
#   3. Run:  bash deploy/cloudrun/deploy.sh deploy      then      bash deploy/cloudrun/deploy.sh scheduler
set -euo pipefail

PROJECT_ID="${PROJECT_ID:?set PROJECT_ID, your Google Cloud project id}"
REGION="asia-south1"                        # Mumbai
SERVICE="homeos-api"
SUPABASE_URL="${SUPABASE_URL:?set SUPABASE_URL, for example https://xxxx.supabase.co}"
SITE_ORIGINS="${SITE_ORIGINS:-https://homeos.tanush-medical.workers.dev,https://homeos.in,https://www.homeos.in}"   # every address the website is served from
MIN_INSTANCES="${MIN_INSTANCES:-0}"         # 0 = cheapest, first request after idle is slow; 1 = always ready, costs more
MAX_INSTANCES="${MAX_INSTANCES:-2}"         # hard ceiling on copies, so a traffic spike or a bug cannot run up a bill
MEMORY="1Gi"                                # the repertory unpacks to about 150 MB
GEMINI_MODEL="${GEMINI_MODEL:-gemini-2.5-flash}"   # the Gemini model tried first (not a secret)
VOICE_TRANSCRIBER="${VOICE_TRANSCRIBER:-english}"  # english = translated English (default); lemonfox = word for word in English letters; gemini = English with labels
LEMONFOX_REGION="${LEMONFOX_REGION:-}"              # eu = Lemonfox's EU servers; empty = its usual servers
RUN_SA_NAME="homeos-run"                    # the identity the live server runs as (made by the iam step)
RUN_SA="${RUN_SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"

# Secrets (names only; values live in Secret Manager, never in files).
# REQUIRED ones must exist. OPTIONAL ones are attached only if they exist, so a first deploy works before
# you have the Google service-account key or the AI keys (those features then answer "not configured").
REQUIRED_SECRETS="SUPABASE_A_SECRET_KEY SUPABASE_A_PUBLISHABLE_KEY CRON_SECRET"
# GROQ_API_KEY is left out on purpose: the app no longer uses Groq (Step 185), so a leftover secret is never attached.
OPTIONAL_SECRETS="GOOGLE_SERVICE_ACCOUNT_JSON LEMONFOX_API_KEY GEMINI_API_KEY MASTER_SPREADSHEET_ID GOOGLE_OAUTH_CLIENT_ID GOOGLE_OAUTH_CLIENT_SECRET SHEETS_TOKEN_KEY"

build_secrets_flag() {
  local list="" name
  for name in $REQUIRED_SECRETS; do
    gcloud secrets describe "$name" >/dev/null 2>&1 || { echo "Missing required secret: $name (create it first, see DEPLOY.md Part 2)" >&2; exit 1; }
    list="${list:+$list,}$name=$name:latest"
  done
  for name in $OPTIONAL_SECRETS; do
    if gcloud secrets describe "$name" >/dev/null 2>&1; then list="$list,$name=$name:latest"; else echo "Skipping optional secret $name (not created yet)" >&2; fi
  done
  echo "$list"
}

gcloud config set project "$PROJECT_ID" >/dev/null

case "${1:-}" in
  enable)
    gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com \
      secretmanager.googleapis.com cloudscheduler.googleapis.com sheets.googleapis.com
    ;;
  iam)
    # Run once. Two separate identities, on purpose:
    #  - the BUILD account (Google's default one) may build and store images. It cannot read any secret.
    #  - the RUN account (homeos-run, made here) is what the live server runs as. It has no project-wide
    #    roles at all; the deploy step lets it read only the named secrets. If the server were ever
    #    broken into, the attacker would get an identity that can do almost nothing.
    NUM="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
    BUILD_SA="${NUM}-compute@developer.gserviceaccount.com"
    for ROLE in roles/cloudbuild.builds.builder roles/artifactregistry.writer roles/logging.logWriter; do
      gcloud projects add-iam-policy-binding "$PROJECT_ID" --member "serviceAccount:$BUILD_SA" --role "$ROLE" --condition=None >/dev/null
      echo "granted $ROLE to the build account"
    done
    if ! gcloud iam service-accounts describe "$RUN_SA" >/dev/null 2>&1; then
      gcloud iam service-accounts create "$RUN_SA_NAME" --display-name "HomeoOS server (runs the live API)"
    fi
    echo "run account ready: $RUN_SA"
    ;;
  deploy)
    gcloud iam service-accounts describe "$RUN_SA" >/dev/null 2>&1 || { echo "Run the iam step first: bash deploy/cloudrun/deploy.sh iam" >&2; exit 1; }
    SECRETS="$(build_secrets_flag)"
    # The run account may read exactly the secrets being attached, and nothing else.
    for PAIR in ${SECRETS//,/ }; do
      NAME="${PAIR%%=*}"
      gcloud secrets add-iam-policy-binding "$NAME" --member "serviceAccount:$RUN_SA" --role roles/secretmanager.secretAccessor >/dev/null
      echo "run account may read secret $NAME"
    done
    # Builds the Dockerfile in the cloud and deploys it. --allow-unauthenticated only means "anyone can
    # reach the address"; every API route still demands a signed-in user (or the cron secret).
    gcloud run deploy "$SERVICE" \
      --source . \
      --region "$REGION" \
      --allow-unauthenticated \
      --port 3000 \
      --service-account "$RUN_SA" \
      --memory "$MEMORY" --cpu 1 \
      --min-instances "$MIN_INSTANCES" --max-instances "$MAX_INSTANCES" \
      --set-env-vars "^@^SUPABASE_A_URL=$SUPABASE_URL@TRUST_PROXY=1@NODE_ENV=production@ALLOWED_ORIGINS=$SITE_ORIGINS@GEMINI_MODEL=$GEMINI_MODEL@VOICE_TRANSCRIBER=$VOICE_TRANSCRIBER@LEMONFOX_REGION=$LEMONFOX_REGION" \
      --set-secrets "$SECRETS"
    gcloud run services describe "$SERVICE" --region "$REGION" --format='value(status.url)'
    # Keep the nightly backup job on the same code as the server (it reuses this image).
    if gcloud run jobs describe homeos-backup --region "$REGION" >/dev/null 2>&1; then
      IMAGE="$(gcloud run services describe "$SERVICE" --region "$REGION" --format='value(spec.template.spec.containers[0].image)')"
      gcloud run jobs update homeos-backup --region "$REGION" --image "$IMAGE" >/dev/null && echo "nightly backup job now uses the new image"
    fi
    ;;
  scheduler)
    URL="$(gcloud run services describe "$SERVICE" --region "$REGION" --format='value(status.url)')"
    SECRET="$(gcloud secrets versions access latest --secret=CRON_SECRET)"
    # Every minute: copy changed visits to Google Sheets. (The secret is stored inside the scheduler job;
    # only people with access to this Google Cloud project can see it.)
    if gcloud scheduler jobs describe homeos-sheets-sync --location "$REGION" >/dev/null 2>&1; then VERB=update; else VERB=create; fi
    # Output is discarded on purpose: the job's own YAML carries the cron secret in its headers, and printing
    # it would leak the secret into the terminal, Cloud Shell history and any pasted log.
    gcloud scheduler jobs "$VERB" http homeos-sheets-sync \
      --location "$REGION" --schedule "* * * * *" --time-zone "Asia/Kolkata" \
      --uri "$URL/api/cron/sheets-sync" --http-method POST \
      --headers "X-Cron-Secret=$SECRET" --attempt-deadline 120s >/dev/null
    echo "Scheduler job homeos-sheets-sync is set: every minute, POST $URL/api/cron/sheets-sync"
    ;;
  backup)
    # Nightly encrypted backup, kept OUTSIDE Supabase (Google Cloud Storage, Delhi). Run once, after
    # "deploy" (the job reuses the live server's image). Needs the secret BACKUP_PUBLIC_KEY = the contents
    # of backup-public.pem. The private key never comes here: it stays offline with the owner.
    BUCKET="${BACKUP_BUCKET:-${PROJECT_ID}-homeos-backups}"
    BACKUP_REGION="asia-south2"               # Delhi: a different region from the server and Supabase (Mumbai)
    KEEP_DAYS="${BACKUP_KEEP_DAYS:-30}"       # nobody, not even this job, can delete a backup younger than this
    BK_SA_NAME="homeos-backup"
    BK_SA="${BK_SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
    for NAME in SUPABASE_A_SECRET_KEY BACKUP_PUBLIC_KEY; do
      gcloud secrets describe "$NAME" >/dev/null 2>&1 || { echo "Missing secret $NAME (see DEPLOY.md Part 8)" >&2; exit 1; }
    done
    gcloud services enable storage.googleapis.com run.googleapis.com cloudscheduler.googleapis.com
    if ! gcloud storage buckets describe "gs://$BUCKET" >/dev/null 2>&1; then
      gcloud storage buckets create "gs://$BUCKET" --location "$BACKUP_REGION" \
        --uniform-bucket-level-access --public-access-prevention
    fi
    # Keep every backup at least KEEP_DAYS; delete backups older than a year (cost stays near zero).
    gcloud storage buckets update "gs://$BUCKET" --retention-period "${KEEP_DAYS}d" >/dev/null
    printf '{"rule":[{"action":{"type":"Delete"},"condition":{"age":365}}]}' > /tmp/homeos-backup-lifecycle.json
    gcloud storage buckets update "gs://$BUCKET" --lifecycle-file /tmp/homeos-backup-lifecycle.json >/dev/null
    rm -f /tmp/homeos-backup-lifecycle.json
    if ! gcloud iam service-accounts describe "$BK_SA" >/dev/null 2>&1; then
      gcloud iam service-accounts create "$BK_SA_NAME" --display-name "HomeoOS nightly backup (may only add files)"
    fi
    # The backup identity may ADD files to this one bucket. It cannot read, list, replace or delete them,
    # so a break-in through it cannot destroy or steal earlier backups.
    gcloud storage buckets add-iam-policy-binding "gs://$BUCKET" --member "serviceAccount:$BK_SA" --role roles/storage.objectCreator >/dev/null
    for NAME in SUPABASE_A_SECRET_KEY BACKUP_PUBLIC_KEY; do
      gcloud secrets add-iam-policy-binding "$NAME" --member "serviceAccount:$BK_SA" --role roles/secretmanager.secretAccessor >/dev/null
    done
    IMAGE="$(gcloud run services describe "$SERVICE" --region "$REGION" --format='value(spec.template.spec.containers[0].image)')"
    [ -n "$IMAGE" ] || { echo "Deploy the server first: bash deploy/cloudrun/deploy.sh deploy" >&2; exit 1; }
    gcloud run jobs deploy homeos-backup --region "$REGION" --image "$IMAGE" \
      --service-account "$BK_SA" --memory 2Gi --cpu 1 --task-timeout 30m --max-retries 1 \
      --command node --args "scripts/backup-db.mjs,--gcs,$BUCKET" \
      --set-env-vars "SUPABASE_A_URL=$SUPABASE_URL" \
      --set-secrets "SUPABASE_A_SECRET_KEY=SUPABASE_A_SECRET_KEY:latest,BACKUP_PUBLIC_KEY=BACKUP_PUBLIC_KEY:latest"
    # The scheduler starts the job as the same identity, which may start this one job and nothing else.
    gcloud run jobs add-iam-policy-binding homeos-backup --region "$REGION" --member "serviceAccount:$BK_SA" --role roles/run.invoker >/dev/null
    if gcloud scheduler jobs describe homeos-backup-nightly --location "$REGION" >/dev/null 2>&1; then VERB=update; else VERB=create; fi
    gcloud scheduler jobs "$VERB" http homeos-backup-nightly --location "$REGION" \
      --schedule "0 2 * * *" --time-zone "Asia/Kolkata" \
      --uri "https://run.googleapis.com/v2/projects/$PROJECT_ID/locations/$REGION/jobs/homeos-backup:run" \
      --http-method POST --oauth-service-account-email "$BK_SA" >/dev/null
    echo "Nightly backup set: 02:00 India time -> gs://$BUCKET (kept at least $KEEP_DAYS days)."
    echo "Running the first backup now (a few minutes)..."
    gcloud run jobs execute homeos-backup --region "$REGION" --wait
    gcloud storage ls -l "gs://$BUCKET/**" | tail -5
    ;;
  *)
    echo "Usage: bash deploy/cloudrun/deploy.sh enable | iam | deploy | scheduler | backup"
    exit 1
    ;;
esac
