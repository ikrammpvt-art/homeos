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
RUN_SA_NAME="homeos-run"                    # the identity the live server runs as (made by the iam step)
RUN_SA="${RUN_SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"

# Secrets (names only; values live in Secret Manager, never in files).
# REQUIRED ones must exist. OPTIONAL ones are attached only if they exist, so a first deploy works before
# you have the Google service-account key or the AI keys (those features then answer "not configured").
REQUIRED_SECRETS="SUPABASE_A_SECRET_KEY SUPABASE_A_PUBLISHABLE_KEY CRON_SECRET"
OPTIONAL_SECRETS="GOOGLE_SERVICE_ACCOUNT_JSON GROQ_API_KEY GEMINI_API_KEY MASTER_SPREADSHEET_ID GOOGLE_OAUTH_CLIENT_ID GOOGLE_OAUTH_CLIENT_SECRET SHEETS_TOKEN_KEY"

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
      --set-env-vars "^@^SUPABASE_A_URL=$SUPABASE_URL@TRUST_PROXY=1@NODE_ENV=production@ALLOWED_ORIGINS=$SITE_ORIGINS" \
      --set-secrets "$SECRETS"
    gcloud run services describe "$SERVICE" --region "$REGION" --format='value(status.url)'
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
  *)
    echo "Usage: bash deploy/cloudrun/deploy.sh enable | iam | deploy | scheduler"
    exit 1
    ;;
esac
