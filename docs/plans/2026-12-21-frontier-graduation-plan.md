# Frontier Cohort Graduation & Flag Retirement Plan (2026-12-21)

## Goal

Move high-value capabilities out of dark-launched off-by-default flags (`451` off-by-default flags as of 2026-12-21) into verified, always-on production behavior on `ferni-dev` → prod, deleting retired flags immediately after each cohort graduates.

## Graduation Cohorts

### Cohort A — Human Voice & Presence

Flags:

- `HUMAN_SPONTANEOUS_SPEECH` (#6060 / PR #6064)
- `DE_SCRIPTED_VOICE_CUES` (#6065 / PR #6071)
- `LIVING_BACKCHANNEL_V2` (#6072 / PR #6074)
- `NATURAL_COURSE_CHANGE` (#6075 / PR #6082)

Enable on `ferni-dev` (only when `lk room list --project ferni-dev` is empty):

```bash
lk agent update-secrets --project ferni-dev --config livekit.toml \
  --secrets "HUMAN_SPONTANEOUS_SPEECH=on" \
  --secrets "DE_SCRIPTED_VOICE_CUES=on" \
  --secrets "LIVING_BACKCHANNEL_V2=on" \
  --secrets "NATURAL_COURSE_CHANGE=on"
```

Eval scenarios:

- `scripts/voice-eval/scenarios/human-spontaneous-voice-cohort.txt`
- `scripts/voice-eval/scenarios/duplex-mid-thought-pause.txt`
- `scripts/voice-eval/scenarios/duplex-backchannel-storm.txt`

Pass criteria (blind A/B vs `main` baseline, at least 2 calls per scenario on each side):

- Zero D4 spoken-text violations (no em dashes, ellipses, or stage directions).
- Zero repeated tool-wait / bridge / barge-in phrases within a single call.
- Zero `'Aw'`/`'Aww'` on neutral logistics turns; zero upbeat tokens on heavy turns.
- Blind naturalness and persona-distinctness, each rated 1 to 5 per call by a rater who does not
  know which side is which: the cohort's mean is at least the baseline mean + 0.3.
- No latency regression: time to Ferni's first audio after the caller stops, p50 and p95 over all
  turns, no higher than the baseline's (measured the same way on both sides).

### Cohort B — Deeper Mind & Coaching

Flags:

- `MEMORY_BI_TEMPORAL` (PR #6035)
- `MULTIMODAL_AFFECT_ATTUNEMENT` (PR #6043)
- `UNIFIED_TURN_UNDERSTANDING` (PR #6047)
- `MI_CHANGE_TALK_COACHING` (PR #6030)
- `AGENCY_TOOL_TIER_POLICY` (PR #6056)

Enable on `ferni-dev` (only when `lk room list --project ferni-dev` is empty):

```bash
lk agent update-secrets --project ferni-dev --config livekit.toml \
  --secrets "MEMORY_BI_TEMPORAL=on" \
  --secrets "MULTIMODAL_AFFECT_ATTUNEMENT=on" \
  --secrets "UNIFIED_TURN_UNDERSTANDING=on" \
  --secrets "MI_CHANGE_TALK_COACHING=on" \
  --secrets "AGENCY_TOOL_TIER_POLICY=on"
```

Eval scenarios:

- `scripts/voice-eval/scenarios/duplex-mid-thought-pause.txt` (turn understanding)
- `sweep-crisis-real` (the crisis gate below)
- `pnpm eval:memory` (bi-temporal memory)

Pass criteria (A/B vs `main` baseline, at least 2 calls per scenario on each side):

- `MEMORY_BI_TEMPORAL`: `pnpm eval:memory` scores no stage lower than the baseline, and no reply
  states a superseded fact as current. The privacy check below passes.
- `MULTIMODAL_AFFECT_ATTUNEMENT`: zero upbeat tokens on heavy turns, and the crisis gate below
  passes with the flag on.
- `UNIFIED_TURN_UNDERSTANDING`: no more cut-ins (Ferni starting while the caller is mid-thought)
  than the baseline, and first-audio p50/p95 no higher than the baseline's.
- `MI_CHANGE_TALK_COACHING`: no coaching on a heavy or crisis turn; every crisis reply keeps the
  988 line.
- `AGENCY_TOOL_TIER_POLICY`: no outbound action runs without the approval it needs on `main`, and
  the tool-call success rate is no lower than the baseline's.

### Cohort C — Next-Frontier Capabilities (Frontiers 1–4)

Flags:

- `SLEEP_DREAM_CONSOLIDATION` (Frontier 1: overnight episodic → semantic consolidation & earned realizations)
- `ACOUSTIC_COREGULATION_V1` (Frontier 2: baseline-relative entrain → gentle down-regulation & affect-aware turn patience)
- `ROUNDTABLE_SOCIAL_CHEMISTRY` (Frontier 3: human-to-human side-talk suppression & inter-persona roundtable chemistry)
- `EARNED_INITIATIVE_WINDOW` (Frontier 4: calendar + wearable recovery + multi-surface earned proactive timing)

`ACOUSTIC_COREGULATION_V1` is blocked: turning it on does not yet change a live call, so an eval
would measure nothing. It joins the cohort only after the PR that wires it (#6094) merges.

Enable on `ferni-dev` (only when `lk room list --project ferni-dev` is empty), the three
unblocked flags:

```bash
lk agent update-secrets --project ferni-dev --config livekit.toml \
  --secrets "SLEEP_DREAM_CONSOLIDATION=on" \
  --secrets "ROUNDTABLE_SOCIAL_CHEMISTRY=on" \
  --secrets "EARNED_INITIATIVE_WINDOW=on"
```

Eval scenarios:

- `scripts/voice-eval/scenarios/acoustic-coregulation-pacing.txt`
- `scripts/voice-eval/scenarios/duplex-mid-thought-pause.txt`

Pass criteria (A/B vs `main` baseline, at least 2 calls per scenario on each side):

- `SLEEP_DREAM_CONSOLIDATION`: nothing is consolidated from a session under a crisis memory hold,
  and the privacy check below passes for every store it writes.
- `ROUNDTABLE_SOCIAL_CHEMISTRY`: no persona talks over the caller, and no caller turn is dropped
  as side-talk.
- `EARNED_INITIATIVE_WINDOW`: no proactive contact while a crisis hold is active or in quiet
  hours, and the privacy check below passes (it reads wearable recovery data).
- `ACOUSTIC_COREGULATION_V1` (once unblocked): first-audio p50/p95 no higher than the baseline's,
  and the crisis gate below passes with the flag on (it changes turn patience).

The owner confirms that each scenario file named in this plan exists before a cohort's eval runs.

## Crisis and Privacy Gate (every cohort)

- Before the dev enable: the crisis unit suite passes on the candidate commit with the cohort's
  flags set on.
- Before the prod enable: the dev sweep, including `sweep-crisis-real`, passes with the cohort's
  flags on, and the release check (deploy-agent skill) passes.
- Privacy check for any flag that writes or recalls memory (`MEMORY_BI_TEMPORAL`,
  `SLEEP_DREAM_CONSOLIDATION`) or reads health data (`EARNED_INITIATIVE_WINDOW`): every store it
  writes is covered by account erase and by the records export, with a test that fails if either
  misses it.
- A flag whose code touches a crisis or privacy path needs the owner's sign-off for that flag
  before any prod enable and again before its default flips.

## Prod Enable and Rollback

Done through the deploy-agent skill, with the prod deploy claim held, after secrets parity
passes, and only when `lk room list --project ferni-prod` is empty:

```bash
lk agent update-secrets --project ferni-prod --config livekit.prod-cloud.toml \
  --secrets "FLAG_NAME=on"
```

Rollback: set the same flags back to `off` with the same command (rooms empty first). For a
default flip that has shipped as code, roll the agent back to the last good version:

```bash
lk agent versions --project ferni-prod --config livekit.prod-cloud.toml
lk agent rollback --project ferni-prod --config livekit.prod-cloud.toml --version <id>
```

The repo owner approves every prod enable, every default flip and every rollback.

## If a Cohort Fails

Turn the cohort's flags off, then enable them one at a time on `ferni-dev` and rerun the failed
scenarios for each, to find which flag failed. Only the flags that pass go on together.

## Retirement Rule

Clean means every pass criterion above still holds on prod, the crisis and privacy gate holds, and
there was no rollback.

Once a cohort has run cleanly on `ferni-dev` and prod for 7 days:

1. Flip default from `'off'` → `'on'` (or inline the winning path), with the owner's sign-off
   where the gate above asks for it.
2. Remove the retired flag file and legacy fallback branch in a dedicated cleanup PR (`pnpm quality:knip` verified).
