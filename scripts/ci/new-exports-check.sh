#!/usr/bin/env bash
# Pre-push warning for exports a change leaves unused; Quality Gates' knip ratchet stays the gate.
#   new-exports-check.sh <log> [command…]   (default: the check in new-exports-check.ts)
# Exits 0; skips past 30 s. Exit 1 counts as findings only after the check's count line, so a
# loader or import failure reads as "could not run", never as findings.
log=$1
shift
(($#)) || set -- node --import tsx scripts/ci/new-exports-check.ts
start=$SECONDS
"$@" >"$log" 2>&1 &
pid=$!
while kill -0 "$pid" 2>/dev/null && ((SECONDS - start < 30)); do sleep 0.2; done
if kill -0 "$pid" 2>/dev/null; then
  kill "$pid" && wait "$pid" 2>/dev/null
  echo "  ⚠️  unused-exports check skipped (slow, over 30 s; CI still checks)"
elif wait "$pid"; then
  echo "  ✓ no new unused exports ($((SECONDS - start)) s)"
elif (($? == 1)) && [[ $(tail -1 "$log") =~ ^new-exports-check:\ [1-9][0-9]*\ unused\ exports$ ]]; then
  echo "  ⚠️  exports this change leaves unused ($((SECONDS - start)) s); Quality Gates (knip) will likely fail on them:"
  sed '$d; s/^/       /' "$log"
  echo "       Remove each export (or its export keyword), or use it from production code."
else
  echo "  ⚠️  the unused-exports check could not run (CI still checks): $(tail -1 "$log")"
fi
rm -f "$log"
