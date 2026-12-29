#!/usr/bin/env bash
# Alert the operator from a GitHub Actions job: writes one Cloud Logging entry carrying
# `opsAlert: <key>` to the github-ops-alerts log, which the "Ferni ops alert" policy
# (monitoring/ops-alert-policy.json) matches and emails, rate-limited. It replaces the
# Slack webhooks (Slack was removed). The repo is public, so numbers and details go in
# the private log entry only: nothing here is echoed into the run log.
#
# usage: scripts/ci/ops-alert.sh <key> <summary> [details-json]
# Needs gcloud signed in with roles/logging.logWriter. Fails when the entry isn't written.
set -euo pipefail

key=${1:?usage: ops-alert.sh <key> <summary> [details-json]}
summary=${2:?usage: ops-alert.sh <key> <summary> [details-json]}
details=${3:-'{}'}
[[ $key =~ ^[a-z0-9:_.-]+$ ]] || { echo "::error::ops-alert key must be lower-case [a-z0-9:_.-]" >&2; exit 2; }

run_url="${GITHUB_SERVER_URL:-https://github.com}/${GITHUB_REPOSITORY:-}/actions/runs/${GITHUB_RUN_ID:-}"
payload=$(jq -cn --arg k "$key" --arg m "$summary" --arg run "$run_url" --argjson d "$details" \
  '$d + {opsAlert: $k, message: $m, runUrl: $run, source: "github-actions"}')

"${GCLOUD:-gcloud}" logging write github-ops-alerts "$payload" \
  --payload-type=json --severity=ERROR --project="${OPS_ALERT_PROJECT:-johnb-2025}" > /dev/null
echo "Operator alert '$key' written to the github-ops-alerts log."
