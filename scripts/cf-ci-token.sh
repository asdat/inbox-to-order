#!/usr/bin/env bash
# Creates the Cloudflare API token that GitHub Actions deploys with and stores it as the
# CLOUDFLARE_API_TOKEN repo secret, then re-runs the failed CI jobs of the open PR.
#
#   ./scripts/cf-ci-token.sh [owner/repo]
#
# It opens the Cloudflare "Create token" page in Chrome with the name and permissions filled in.
# You click "Continue to summary", "Create Token" and "Copy". The script picks the token up from
# the clipboard, checks it with Cloudflare, stores it, and clears the clipboard.
# The token is never printed or written to a file.
set -euo pipefail

REPO=${1:-asdat/inbox-to-order}
NAME=inbox-to-order-github-actions
ACCOUNT_ID=6f45a47717bd2226c0f04e1a927012c2 # ASDAT personal Cloudflare account

die() { printf '\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }
for cmd in gha curl python3 pbpaste pbcopy; do command -v "$cmd" >/dev/null || die "$cmd is not installed"; done
gha auth status >/dev/null 2>&1 || die "gha is not logged in"

# What `wrangler deploy` needs for this Worker: script, custom domain, D1, R2, KV, Vectorize.
PERMS='[{"key":"workers_scripts","type":"edit"},{"key":"workers_routes","type":"edit"},{"key":"workers_r2","type":"edit"},{"key":"workers_kv_storage","type":"edit"},{"key":"d1","type":"edit"},{"key":"vectorize","type":"edit"},{"key":"workers_tail","type":"read"},{"key":"account_settings","type":"read"},{"key":"user_details","type":"read"},{"key":"memberships","type":"read"},{"key":"zone","type":"read"},{"key":"dns","type":"edit"}]'
ENC=$(python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1]))' "$PERMS")
URL="https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=${ENC}&name=${NAME}&accountId=${ACCOUNT_ID}"

before=$(pbpaste 2>/dev/null | shasum | cut -d' ' -f1)
open -a "Google Chrome" "$URL" 2>/dev/null || open "$URL"

cat <<EOF
Repo: $REPO
A Cloudflare "Create token" page opened in Chrome. Check it is your ASDAT account, then:
  1. click "Continue to summary", then "Create Token";
  2. click "Copy" next to the token.
Waiting for the token on the clipboard (up to 10 minutes, Ctrl+C to cancel)...
EOF

token=""
for _ in $(seq 1 300); do
  clip=$(pbpaste 2>/dev/null | tr -d '[:space:]')
  now=$(printf '%s' "$clip" | shasum | cut -d' ' -f1)
  if [[ $now != "$before" ]] && printf '%s' "$clip" | grep -Eq '^[A-Za-z0-9_-]{35,120}$'; then
    token=$clip
    break
  fi
  sleep 2
done
[[ -n $token ]] || die "No token appeared on the clipboard. Nothing changed."

status=$(curl -s -H "Authorization: Bearer $token" https://api.cloudflare.com/client/v4/user/tokens/verify \
  | python3 -c 'import sys, json; d = json.load(sys.stdin); print(d["result"]["status"] if d.get("success") else "invalid")')
[[ $status == active ]] || die "Cloudflare did not accept the clipboard content as an active token. Nothing changed."

printf '%s' "$token" | gha secret set CLOUDFLARE_API_TOKEN -R "$REPO"
token=""
pbcopy </dev/null
echo "✓ CLOUDFLARE_API_TOKEN set on $REPO, clipboard cleared"

# Re-run the failed jobs of the latest run on the open PR, so deploy-staging picks the token up.
branch=$(gha pr list -R "$REPO" --state open --limit 1 --json headRefName --jq '.[0].headRefName // empty')
if [[ -n $branch ]]; then
  run=$(gha run list -R "$REPO" --branch "$branch" --limit 1 --json databaseId,conclusion \
    --jq '.[0] | select(.conclusion == "failure") | .databaseId')
  if [[ -n $run ]]; then
    gha run rerun "$run" -R "$REPO" --failed
    echo "✓ re-running the failed CI jobs on $branch: https://github.com/$REPO/actions/runs/$run"
  fi
fi
echo "Old tokens named $NAME can be deleted at https://dash.cloudflare.com/profile/api-tokens"
