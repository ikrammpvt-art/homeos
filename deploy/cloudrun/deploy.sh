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
SITE_ORIGINS="${SITE_ORIGINS:-https://homeos.in,https://www.homeos.in}"   # add your pages.dev address while testing
MIN_INSTANCES="${MIN_INSTANCES:-0}"         # 0 = cheapest, first request after idle is slow; 1 = always ready, costs more
MAX_INSTANCES="${MAX_INSTANCES:-2}"         # hard ceiling on copies, so a traffic spike or a bug cannot run up a bill
MEMORY="1Gi"                                # the repertory unpacks to about 150 MB

# Secrets (names only; values live in Secret Manager, never in files).
# REQUIRED ones must exist. OPTIONAL ones are attached only if they exist, so a first deploy works before
# you have the Google service-account key or the AI keys (those features then answer "not configured").
REQUIRED_SECRETS="SUPABASE_A_SECRET_KEY SUPABASE_A_PUBLISHABLE_KEY CRON_SECRET"
OPTIONAL_SECRETS="GOOGLE_SERVICE_ACCOUNT_JSON GROQ_API_KEY GEMINI_API_KEY MASTER_SPREADSHEET_ID"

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
      secretmanager.googleapis.com cloudscheduler.googleapis.com
    ;;
  iam)
    # Run once. Lets the server read its secrets and lets Cloud Build build from source in a new project.
    NUM="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
    SA="${NUM}-compute@developer.gserviceaccount.com"
    for ROLE in roles/secretmanager.secretAccessor roles/cloudbuild.builds.builder roles/artifactregistry.writer roles/logging.logWriter; do
      gcloud projects add-iam-policy-binding "$PROJECT_ID" --member "serviceAccount:$SA" --role "$ROLE" --condition=None >/dev/null
      echo "granted $ROLE to $SA"
    done
    ;;
  deploy)
    SECRETS="$(build_secrets_flag)"
    # Builds the Dockerfile in the cloud and deploys it. --allow-unauthenticated only means "anyone can
    # reach the address"; every API route still demands a signed-in user (or the cron secret).
    gcloud run deploy "$SERVICE" \
      --source . \
      --region "$REGION" \
      --allow-unauthenticated \
      --port 3000 \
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
    gcloud scheduler jobs "$VERB" http homeos-sheets-sync \
      --location "$REGION" --schedule "* * * * *" --time-zone "Asia/Kolkata" \
      --uri "$URL/api/cron/sheets-sync" --http-method POST \
      --headers "X-Cron-Secret=$SECRET" --attempt-deadline 120s
    ;;
  *)
    echo "Usage: bash deploy/cloudrun/deploy.sh enable | iam | deploy | scheduler"
    exit 1
    ;;
esac
