#!/usr/bin/env bash
# Switches the live demo from scripted answers to real models.
#
#   ./scripts/go-live.sh
#
# Run it on an up-to-date, clean `main`, after ./scripts/ci-secrets.sh. It opens the pages where you
# create each key; you click "Create" and "Copy", the script reads the clipboard. Then it:
#   1. stores the model keys as Worker secrets on staging and production;
#   2. records the demo history from real model runs on a local Worker (a few cents);
#   3. opens a pull request with the recorded history.
# Merging that pull request deploys production through CI. Nothing secret is printed or committed.
#
# Cloudflare access: the wrangler login if it is the ASDAT account, otherwise a temporary token.
set -euo pipefail
source "$(dirname "$0")/lib.sh"
ROOT=$(cd "$(dirname "$0")/.." && pwd)
API="$ROOT/apps/api"
PORT=8787
WORK=$(mktemp -d)
chmod 700 "$WORK"
DEV=""
cleanup() {
  [[ -z $DEV ]] || kill "$DEV" 2>/dev/null || true
  rm -rf "$WORK"
}
trap cleanup EXIT

need bun gha curl python3 pbpaste pbcopy openssl
gha auth status >/dev/null 2>&1 || die "gha is not logged in"
cd "$ROOT"
[[ -z $(git status --porcelain --untracked-files=no) ]] || die "Commit or stash your changes first"
git fetch -q origin main
[[ $(git rev-parse HEAD) == $(git rev-parse origin/main) ]] || die "Check out the latest main first"
! curl -s "http://localhost:$PORT/" -o /dev/null || die "Port $PORT is busy, stop the local server first"
bun install --frozen-lockfile >/dev/null

step "Cloudflare access"
cd "$API"
if bunx wrangler whoami 2>/dev/null | grep -q "$ACCOUNT_ID"; then
  echo "✓ wrangler is logged into the ASDAT account"
else
  cloudflare_token go-live-temporary
  export CLOUDFLARE_API_TOKEN=$COPIED CLOUDFLARE_ACCOUNT_ID=$ACCOUNT_ID
fi

step "Anthropic key"
echo "In Chrome: Create Key → Copy."
open_chrome https://platform.claude.com/settings/keys
from_clipboard '^sk-ant-[A-Za-z0-9_-]{20,}$'
ANTHROPIC=$COPIED
http_ok https://api.anthropic.com/v1/models "x-api-key: $ANTHROPIC" 'anthropic-version: 2023-06-01' \
  || die "Anthropic rejected the key"
echo "✓ accepted"

step "OpenAI key"
echo "In Chrome: Create new secret key → Copy."
open_chrome https://platform.openai.com/api-keys
from_clipboard '^sk-[A-Za-z0-9_-]{20,}$'
[[ $COPIED != sk-ant-* ]] || die "That is an Anthropic key"
OPENAI=$COPIED
COPIED=""
http_ok https://api.openai.com/v1/models "Authorization: Bearer $OPENAI" || die "OpenAI rejected the key"
echo "✓ accepted"

step "Worker secrets"
for env in staging production; do
  printf '%s' "$ANTHROPIC" | bunx wrangler secret put ANTHROPIC_API_KEY --env "$env" >/dev/null
  printf '%s' "$OPENAI" | bunx wrangler secret put OPENAI_API_KEY --env "$env" >/dev/null
  echo "✓ $env"
done

step "Record the demo history with real models"
(
  umask 077
  printf 'ANTHROPIC_API_KEY=%s\nOPENAI_API_KEY=%s\nSESSION_SECRET=%s\nEVALS_TOKEN=%s\n' \
    "$ANTHROPIC" "$OPENAI" "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" >"$WORK/dev.env"
)
bun run --cwd ../web build >/dev/null
bun run seed:local >/dev/null
bunx wrangler dev --port "$PORT" --env-file "$WORK/dev.env" >"$WORK/dev.log" 2>&1 &
DEV=$!
for _ in $(seq 1 60); do
  ! curl -sf "http://localhost:$PORT/api/health" -o /dev/null || break
  sleep 1
done
curl -sf "http://localhost:$PORT/api/health" -o /dev/null || { tail -20 "$WORK/dev.log"; die "The local Worker did not start"; }
bun run capture-history --target "http://localhost:$PORT" --mode live
kill "$DEV"
DEV=""
bun run check-deployable

step "Pull request"
cd "$ROOT"
bunx prettier --write apps/api/src/demo/history.ts >/dev/null
branch="chore/live-history-$(date +%Y%m%d-%H%M)"
git switch -qc "$branch"
git add apps/api/src/demo/history.ts
git commit -qm "chore: record the demo history from real model runs"
git push -qu origin "$branch"
gha pr create -R "$REPO" --base main --head "$branch" \
  --title "Record the demo history from real model runs" \
  --body "Replaces the scripted demo history with four real model runs, which unblocks the production deploy. Merging deploys https://orders.asdat.dev."

printf '\n\033[32mDone. When CI is green, merge the pull request: that deploys production.\033[0m\n'
[[ -z ${CLOUDFLARE_API_TOKEN:-} ]] || echo "Then delete the token inbox-to-order-ci-go-live-temporary at https://dash.cloudflare.com/profile/api-tokens"
