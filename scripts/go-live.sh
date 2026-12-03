#!/usr/bin/env bash
# Switches the live demo from scripted answers to real models, in one run.
#
#   ./scripts/go-live.sh
#
# It asks for three values (typed hidden, never echoed or written to git):
#   - Anthropic API key, OpenAI API key
#   - a Cloudflare API token for CI deploys (Enter to skip)
# Then it:
#   1. stores the model keys as Worker secrets on production and staging;
#   2. stores the Cloudflare token as the CLOUDFLARE_API_TOKEN repo secret;
#   3. records the demo history from real model runs on a local Worker;
#   4. deploys staging and production with real models;
#   5. resets the production and staging demo data and checks one sample end to end;
#   6. commits the recorded history and pushes it to the PR branch.
#
# Needs: bun, gha (gh logged in as the repo owner), macOS Keychain entries
# inbox-to-order-production / inbox-to-order-staging with EVALS_TOKEN.
set -euo pipefail

REPO=asdat/inbox-to-order
PROD=https://orders.asdat.dev
STAGING=https://inbox-to-order-staging.asdat.workers.dev
ROOT=$(cd "$(dirname "$0")/.." && pwd)
API="$ROOT/apps/api"
LOG="$ROOT/.wrangler-go-live.log"

step() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
die() { printf '\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

for cmd in bun gha security curl; do command -v "$cmd" >/dev/null || die "$cmd is not installed"; done
gha auth status >/dev/null 2>&1 || die "gha is not logged in"
ACCOUNT_ID=6f45a47717bd2226c0f04e1a927012c2
(cd "$API" && bunx wrangler whoami 2>/dev/null | grep -q "$ACCOUNT_ID") \
  || die "wrangler is not logged into the ASDAT Cloudflare account ($ACCOUNT_ID). Run: bunx wrangler login"

step "Keys"
read -rsp "Anthropic API key: " ANTHROPIC_API_KEY; echo
read -rsp "OpenAI API key: " OPENAI_API_KEY; echo
[[ $ANTHROPIC_API_KEY == sk-ant-* ]] || die "That does not look like an Anthropic key (sk-ant-…)"
[[ $OPENAI_API_KEY == sk-* ]] || die "That does not look like an OpenAI key (sk-…)"
echo "Cloudflare API token for CI: press Enter to skip, then run 'bun scripts/cf-ci-token.ts' to create it."
read -rsp "Cloudflare API token (Enter to skip): " CF_TOKEN; echo

curl -sf https://api.anthropic.com/v1/models -H "x-api-key: $ANTHROPIC_API_KEY" \
  -H 'anthropic-version: 2023-06-01' >/dev/null || die "Anthropic rejected the key"
curl -sf https://api.openai.com/v1/models -H "Authorization: Bearer $OPENAI_API_KEY" >/dev/null \
  || die "OpenAI rejected the key"
if [[ -n $CF_TOKEN ]]; then
  curl -sf https://api.cloudflare.com/client/v4/user/tokens/verify -H "Authorization: Bearer $CF_TOKEN" \
    | grep -q '"active"' || die "Cloudflare rejected the token"
fi
echo "✓ keys accepted"

step "Worker secrets"
cd "$API"
for env in production staging; do
  printf '%s' "$ANTHROPIC_API_KEY" | bunx wrangler secret put ANTHROPIC_API_KEY --env "$env" >/dev/null
  printf '%s' "$OPENAI_API_KEY" | bunx wrangler secret put OPENAI_API_KEY --env "$env" >/dev/null
  echo "✓ $env"
done

if [[ -n $CF_TOKEN ]]; then
  step "Repo secret"
  printf '%s' "$CF_TOKEN" | gha secret set CLOUDFLARE_API_TOKEN -R "$REPO"
  echo "✓ CLOUDFLARE_API_TOKEN"
fi

step "Record the demo history with real models"
touch .dev.vars
grep -vE '^(ANTHROPIC_API_KEY|OPENAI_API_KEY)=' .dev.vars > .dev.vars.tmp || true
{ cat .dev.vars.tmp; echo "ANTHROPIC_API_KEY=$ANTHROPIC_API_KEY"; echo "OPENAI_API_KEY=$OPENAI_API_KEY"; } > .dev.vars
rm .dev.vars.tmp
chmod 600 .dev.vars
bun run --cwd ../web build >/dev/null
bun run seed:local >/dev/null
bunx wrangler dev --port 8787 >"$LOG" 2>&1 &
DEV=$!
trap 'kill $DEV 2>/dev/null || true' EXIT
for _ in $(seq 1 60); do curl -sf http://localhost:8787/ >/dev/null && break; sleep 1; done
curl -sf http://localhost:8787/ >/dev/null || die "local Worker did not start, see $LOG"
bun run capture-history --target http://localhost:8787 --mode live
kill $DEV; trap - EXIT
bun run check-deployable

step "Deploy staging and production"
bun run deploy:staging 2>&1 | tail -3
bun run deploy:production 2>&1 | tail -3

step "Reset demo data"
reset() { # url keychain-account
  local token; token=$(security find-generic-password -a "$2" -s EVALS_TOKEN -w)
  for path in reset reindex; do
    curl -sf -X POST "$1/api/admin/$path" -H "Authorization: Bearer $token" \
      -H 'content-type: application/json' -d '{}' >/dev/null || die "$1 admin/$path failed"
  done
  echo "✓ $1"
}
reset "$PROD" inbox-to-order-production
reset "$STAGING" inbox-to-order-staging

step "Smoke test on production"
JAR=$(mktemp)
curl -sf -c "$JAR" -H 'content-type: application/json' \
  -d '{"email":"rep@office.demo","password":"demo-orders-2026"}' "$PROD/api/auth/login" >/dev/null
ID=$(curl -sf -b "$JAR" -X POST -H 'content-type: application/json' -d '{}' \
  "$PROD/api/samples/of-clean-1/send" | bun -e 'console.log(JSON.parse(await Bun.stdin.text()).messageId)')
STATUS=received
for _ in $(seq 1 40); do
  STATUS=$(curl -sf -b "$JAR" "$PROD/api/messages/$ID" \
    | bun -e 'console.log(JSON.parse(await Bun.stdin.text()).message.status)')
  [[ $STATUS == received || $STATUS == processing ]] || break
  sleep 3
done
rm -f "$JAR"
[[ $STATUS == awaiting_approval ]] || die "sample ended as '$STATUS' (expected awaiting_approval)"
echo "✓ a sample became a draft on real models"

step "Commit the recorded history"
cd "$ROOT"
git add apps/api/src/demo/history.ts
if git diff --cached --quiet; then
  echo "history unchanged"
else
  git commit -qm "chore: record the demo history from real model runs

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
  git push -q
  echo "✓ pushed"
fi

printf '\n\033[32mDone. %s now runs on real models.\033[0m\n' "$PROD"
