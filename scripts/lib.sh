# shellcheck shell=bash disable=SC2034
# Shared by the owner scripts. Source it, do not run it.
REPO=asdat/inbox-to-order
ACCOUNT_ID=6f45a47717bd2226c0f04e1a927012c2 # ASDAT Cloudflare account
COPIED=""

step() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
die() { printf '\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }
need() { local c; for c in "$@"; do command -v "$c" >/dev/null || die "$c is not installed"; done; }

# Waits for a new clipboard value matching a pattern; leaves it in COPIED and clears the clipboard.
from_clipboard() { # pattern
  local before clip
  before=$(pbpaste 2>/dev/null | tr -d '[:space:]' | shasum)
  echo "Waiting for the clipboard (up to 10 minutes, Ctrl+C to cancel)..."
  for _ in $(seq 1 600); do
    clip=$(pbpaste 2>/dev/null | tr -d '[:space:]')
    if [[ $(printf '%s' "$clip" | shasum) != "$before" && $clip =~ $1 ]]; then
      COPIED=$clip
      pbcopy </dev/null
      return
    fi
    sleep 1
  done
  die "Nothing suitable was copied. This step changed nothing."
}

open_chrome() { open -a "Google Chrome" "$1" 2>/dev/null || open "$1"; }

# Secrets go to curl through a config on stdin, so they never show up in the process list.
http_ok() { # url header...
  local url=$1 h
  shift
  for h in "$@"; do printf 'header = "%s"\n' "$h"; done | curl -sf -K - "$url" -o /dev/null
}

# What `wrangler deploy` needs for this Worker: script, custom domain, D1, R2, KV, Vectorize.
# Cloudflare cannot scope a token to one Worker; separate tokens still revoke and audit separately.
cloudflare_token() { # staging|production
  local perms enc
  perms='[{"key":"workers_scripts","type":"edit"},{"key":"workers_routes","type":"edit"},{"key":"workers_r2","type":"edit"},{"key":"workers_kv_storage","type":"edit"},{"key":"d1","type":"edit"},{"key":"vectorize","type":"edit"},{"key":"workers_tail","type":"read"},{"key":"account_settings","type":"read"},{"key":"user_details","type":"read"},{"key":"memberships","type":"read"},{"key":"zone","type":"read"},{"key":"dns","type":"edit"}]'
  enc=$(python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1]))' "$perms")
  echo "In Chrome (ASDAT account): Continue to summary → Create Token → Copy."
  open_chrome "https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=${enc}&name=inbox-to-order-ci-$1&accountId=${ACCOUNT_ID}"
  from_clipboard '^[A-Za-z0-9_-]{35,120}$'
  http_ok "https://api.cloudflare.com/client/v4/accounts/$ACCOUNT_ID/workers/scripts" "Authorization: Bearer $COPIED" \
    || die "Cloudflare did not accept this token for the ASDAT account. Nothing was stored."
  echo "✓ token accepted"
}
