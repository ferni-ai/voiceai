#!/usr/bin/env bash
# Hermetic devcontainer bootstrap (zero prod credentials or laptop-only hooks).
set -euo pipefail

node --version && rustc --version && cargo --version && java -version 2>&1 | sed -n '1p'
corepack enable && corepack prepare pnpm@10.29.3 --activate
command -v firebase >/dev/null 2>&1 || npm install -g firebase-tools

pnpm install --frozen-lockfile
pnpm gen:lists
mkdir -p "${CARGO_TARGET_DIR:-$HOME/.cache/ferni-native/target}"
node --experimental-strip-types scripts/ci/native-bindings.ts ensure --build || echo "WARN: native-bindings ensure skipped; TS fallback active."

npx tsx scripts/voice-twin/run.ts --trials=1 --compact
echo "Ready (offline): verify via 'npx tsx scripts/agents/verify-local.ts' (VOICE_AGENT_HEALTH_PORT=${VOICE_AGENT_HEALTH_PORT:-8081})."
