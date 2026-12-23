# shellcheck shell=bash
# The nightly flag arm (docs/plans/2026-11-26-nightly-flag-arms.md, design 1), sourced by
# run-nightly.sh. With NIGHTLY_ARM_FLAGS="A=on B=on", every lane line whose capability is in
# NIGHTLY_ARM_CAPS (default: depth) is called a second time, right after its ordinary call, as a
# fresh eval caller whose own flag overrides (scripts/cohorts.ts override, dev database only) set
# those flags. Only COHORT_FLAGS names can be armed, and the agent applies them only with
# COHORT_FLAGS=on. Arm calls are labelled x<TAG><label>, which the scorecard's *-<TAG>* globs never
# match, so the night's verdicts stay the agent's own; arm-report.mjs compares the two arms (NO DATA
# unless the night's dev logs show "Cohort flags applied" for the armed flags) and its table is
# appended to REPORT.md and COMMENT.md. Overrides are cleared when the sweep finishes.
ARM_FLAGS=${NIGHTLY_ARM_FLAGS:-} ARM_CAPS=${NIGHTLY_ARM_CAPS:-depth} ARM_TAG=x$TAG ARM_DB=""

arm_on() { [ -n "$ARM_FLAGS" ]; }
# arm_wants CAP: the line's capability is armed
arm_wants() { local c caps; read -ra caps <<< "$ARM_CAPS"; for c in "${caps[@]}"; do [ "$c" = "$1" ] && return 0; done; return 1; }

# Checks the flag words and finds dev's database once; refuses prod's '(default)'.
arm_check() {
  local w
  for w in $ARM_FLAGS; do
    case $w in [A-Z]*=?*) ;; *) echo "run-nightly: NIGHTLY_ARM_FLAGS words are FLAG=value (got '$w')" >&2; return 1 ;; esac
    case ${w%%=*} in *[!A-Z0-9_]*) echo "run-nightly: bad flag name in '$w'" >&2; return 1 ;; esac
    case ${w#*=} in *[!a-z0-9_-]*) echo "run-nightly: bad flag value in '$w'" >&2; return 1 ;; esac
  done
  [ "$DRY" = 1 ] && return 0
  ARM_DB=$(node "$EVAL/eval-database.mjs" dev) || return 1
  [ -n "$ARM_DB" ] && [ "$ARM_DB" != '(default)' ] || { echo "run-nightly: dev resolves to '$ARM_DB', not a dev database; no arm" >&2; return 1; }
}

# arm_uid SCENARIO: a fresh eval caller id for one arm call
arm_uid() { printf 'voice-eval-arm-%s-%s-%s' "$1" "$(date +%Y%m%d%H%M%S)" "$(od -An -N2 -tx1 /dev/urandom | tr -d ' \n')"; }

# arm_cohorts CMD UID: scripts/cohorts.ts override / clear-override for every armed flag, on dev only
arm_cohorts() {
  local cmd=$1 uid=$2 w args
  [ -n "$ARM_DB" ] && [ "$ARM_DB" != '(default)' ] || return 1
  for w in $ARM_FLAGS; do
    args=("$cmd" "$uid" "${w%%=*}")
    [ "$cmd" = override ] && args+=("${w#*=}")
    FIRESTORE_DATABASE=$ARM_DB npx tsx "$ROOT/scripts/cohorts.ts" "${args[@]}" --project "$GCP" --apply \
      >> "$OUT/arm/cohorts.log" 2>&1 || return 1
  done
}

# arm_prepare SCENARIO: a new armed caller, its overrides written; prints the uid. The uid is
# recorded before any override is written, so arm_clear reaches a caller whose write half failed.
arm_prepare() {
  local uid; uid=$(arm_uid "$1")
  mkdir -p "$OUT/arm" && printf '%s\n' "$uid" >> "$OUT/arm/uids" && arm_cohorts override "$uid" && printf '%s' "$uid"
}

# Clears every armed caller's overrides (finish): none outlive the night.
arm_clear() {
  local uid
  [ -f "$OUT/arm/uids" ] || return 0
  while read -r uid; do arm_cohorts clear-override "$uid" || log "arm: clearing $uid failed (see arm/cohorts.log)"; done < "$OUT/arm/uids"
}

# The arm calls' files (the run json, not its score, judge or seed files), NUL-separated
arm_runs() {
  local f
  for f in "$EVAL"/out/*-"$ARM_TAG"*.json; do
    case $f in *.seed.json | *.score.json | *.judge*.json | *.agent-room.json) continue ;; esac
    [ -f "${f%.json}.score.json" ] && printf '%s\0' "$f"
  done
}
do_arm_judge() {
  arm_runs | JUDGE_K=2 JUDGE_MODEL=pro GCP_PROJECT=$GCP xargs -0 -n 1 -P 4 node "$EVAL/judge.mjs" >> "$OUT/arm/judge.log" 2>&1 \
    || log "arm: some judge calls failed (see arm/judge.log)"
}
# Copies each arm call and its ordinary twin (same scenario, tonight's TAG) to arm/on and arm/off.
do_arm_collect() {
  local f sc
  mkdir -p "$OUT/arm/on" "$OUT/arm/off"
  while IFS= read -r -d '' f; do
    sc=$(basename "$f"); sc=${sc%%-"$ARM_TAG"*}
    cp -p "${f%.json}".*json "$f" "$OUT/arm/on/" 2> /dev/null
    cp -p "$EVAL"/out/"$sc"-"$TAG"*.json "$OUT/arm/off/" 2> /dev/null
  done < <(arm_runs)
}
do_arm_report() {
  local m
  node "$HERE/arm-report.mjs" "$OUT/arm/off" "$OUT/arm/on" "$ARM_FLAGS" "$OUT/logs/cloud-agents.json" \
    > "$OUT/arm/REPORT.md" 2>> "$OUT/arm/report.log" || return 1
  for m in REPORT.md COMMENT.md; do
    [ -f "$OUT/$m" ] && printf '\n%s\n' "$(cat "$OUT/arm/REPORT.md")" >> "$OUT/$m"
  done
}
