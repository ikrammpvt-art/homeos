#!/usr/bin/env bash
# Removes the old Groq key and the old Google service-account private key from EVERY past commit (O-01).
# It works on a separate copy of the repository in a temporary folder and NEVER pushes by itself. At the end it
# checks the copy with the history secret scan and prints the push commands for you to run.
#
# Run it only when all of these are true:
#   1. The new Groq key and the new Google key are made and in use (Cloud Run, your .env).
#   2. Railway is retired. This rewrites every branch, including main, which Railway deploys from.
#   3. You have a fresh backup and nobody else is pushing to the repo.
#
#   sudo apt install git-filter-repo        (once)
#   bash scripts/purge-old-keys.sh
#
# No secret value is printed or written to a file: the rules below are patterns, not the keys themselves.
# (The [P] in them is deliberate: it matches the same text but keeps the secret scanner from flagging this file.)
set -euo pipefail

command -v git-filter-repo >/dev/null || { echo "Install it first: sudo apt install git-filter-repo"; exit 1; }
SRC=$(git rev-parse --show-toplevel)
ORIGIN=$(git -C "$SRC" remote get-url origin)
WORK=$(mktemp -d)
echo "Working copy: $WORK/homeos.git (your project folder is not touched)"

git clone --mirror "$ORIGIN" "$WORK/homeos.git"
cd "$WORK/homeos.git"

cat > "$WORK/rules.txt" <<'RULES'
regex:gsk_[A-Za-z0-9]{20,}==>REMOVED-OLD-GROQ-KEY
regex:-----BEGIN [P]RIVATE KEY-----[^"]*-----END [P]RIVATE KEY-----(\\n)?==>REMOVED-OLD-PRIVATE-KEY
regex:("?private_key_id"?\s*:\s*")[0-9a-f]{40}"==>\1REMOVED"
regex:-----BEGIN [A-Z ]*[P]RIVATE KEY-----==>REMOVED-KEY-MARKER
RULES

git filter-repo --force --replace-text "$WORK/rules.txt"

echo
echo "Checking the cleaned copy (every branch and tag):"
git clone -q "$WORK/homeos.git" "$WORK/check"
(cd "$WORK/check" && node "$SRC/scripts/secret-scan.mjs" --history)

cat <<EOF

If the check above says no secrets were found, push the cleaned history (this replaces history on GitHub):
  cd $WORK/homeos.git
  git push --force --all "$ORIGIN"
  git push --force --tags "$ORIGIN"

Then:
  - Move your project folder aside and clone again (old copies, including the editor's checkpoint refs, still hold the keys).
  - Anyone else with a clone must delete it and clone again.
  - GitHub can still show old commits by their id for a while; GitHub Support can purge those cached views.
EOF
