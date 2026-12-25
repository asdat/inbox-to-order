#!/usr/bin/env bash
# Moves the CI secrets from the repository to the GitHub environments, one Cloudflare token each.
#
#   ./scripts/ci-secrets.sh
#
# Twice (staging, then production) it opens the Cloudflare "Create token" page in Chrome with the name
# and permissions filled in. You click "Continue to summary", "Create Token" and "Copy". The script
# takes the token from the clipboard, checks it, stores it and clears the clipboard. Then it:
#   - lets only `main` use the production environment;
#   - blocks force pushes to `main` and its deletion;
#   - deletes the repository-wide secrets.
# Nothing secret is printed or written to a file. Safe to run again.
set -euo pipefail
source "$(dirname "$0")/lib.sh"

need gha curl python3 pbpaste pbcopy security
gha auth status >/dev/null 2>&1 || die "gha is not logged in"

step "Staging evals token"
evals=$(security find-generic-password -a inbox-to-order-staging -s EVALS_TOKEN -w) \
  || die "No EVALS_TOKEN for inbox-to-order-staging in the Keychain"
[[ $evals != local-dev-only* ]] || die "The staging EVALS_TOKEN is the public development value"

step "Production only from main"
# Before any production secret exists. The PUT replaces the environment's settings, so reviewers and
# the wait timer are sent back as they are.
environment="repos/$REPO/environments/production"
gha api "$environment" --jq '{
    wait_timer: ([.protection_rules[]? | select(.type == "wait_timer") | .wait_timer][0] // 0),
    prevent_self_review: ([.protection_rules[]? | select(.type == "required_reviewers") | .prevent_self_review][0] // false),
    reviewers: [.protection_rules[]? | select(.type == "required_reviewers") | .reviewers[] | {type, id: .reviewer.id}],
    deployment_branch_policy: {protected_branches: false, custom_branch_policies: true}
  }' | gha api -X PUT "$environment" --input - >/dev/null
policies="$environment/deployment-branch-policies"
list_policies() { gha api "$policies" --jq '.branch_policies[] | "\(.id) \(.type):\(.name)"'; }
while read -r id name; do
  [[ -z $id || $name == branch:main ]] || gha api -X DELETE "$policies/$id"
done <<<"$(list_policies)"
[[ $(list_policies) == *" branch:main"* ]] || gha api -X POST "$policies" -f name=main -f type=branch >/dev/null
[[ $(list_policies | cut -d' ' -f2-) == branch:main ]] || die "The production branch policy is not exactly main"
echo "✓ production accepts main only"

for env in staging production; do
  step "Cloudflare token for $env"
  cloudflare_token "$env"
  printf '%s' "$COPIED" | gha secret set CLOUDFLARE_API_TOKEN -R "$REPO" --env "$env"
  printf '%s' "$ACCOUNT_ID" | gha secret set CLOUDFLARE_ACCOUNT_ID -R "$REPO" --env "$env"
  COPIED=""
done
printf '%s' "$evals" | gha secret set EVALS_TOKEN -R "$REPO" --env staging
evals=""

step "Protect main"
# No pull request requirement: the playtest bot and evals-publish commit reports to main directly.
if [[ -z $(gha api "repos/$REPO/rulesets" --jq '.[] | select(.name == "protect-main") | .id') ]]; then
  printf '%s' '{"name":"protect-main","target":"branch","enforcement":"active",
    "conditions":{"ref_name":{"include":["~DEFAULT_BRANCH"],"exclude":[]}},
    "rules":[{"type":"deletion"},{"type":"non_fast_forward"}]}' \
    | gha api -X POST "repos/$REPO/rulesets" --input - >/dev/null
fi
echo "✓ main cannot be force-pushed or deleted"

step "Remove the repository secrets"
for name in $(gha secret list -R "$REPO" --json name --jq '.[].name'); do
  case $name in
    CLOUDFLARE_API_TOKEN | CLOUDFLARE_ACCOUNT_ID | EVALS_TOKEN)
      gha secret delete "$name" -R "$REPO"
      echo "✓ deleted $name"
      ;;
    *) echo "! left $name alone, it is not one of ours" ;;
  esac
done

cat <<EOF

Done. One thing is left for you: revoke the old tokens named "inbox-to-order-github-actions" at
https://dash.cloudflare.com/profile/api-tokens (only the two "inbox-to-order-ci-…" ones are used now).
EOF
