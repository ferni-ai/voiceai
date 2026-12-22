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

Pass criteria (blind A/B vs `main` baseline):
- Zero D4 spoken-text violations (no em dashes, ellipses, or stage directions).
- Zero repeated tool-wait / bridge / barge-in phrases within a single call.
- Zero `'Aw'`/`'Aww'` on neutral logistics turns; zero upbeat tokens on heavy turns.
- Blind naturalness & persona-distinctness score >= baseline + 0.3 with no latency regression.

### Cohort B — Deeper Mind & Coaching
Flags:
- `MEMORY_BI_TEMPORAL` (PR #6035)
- `MULTIMODAL_AFFECT_ATTUNEMENT` (PR #6043)
- `UNIFIED_TURN_UNDERSTANDING` (PR #6047)
- `MI_CHANGE_TALK_COACHING` (PR #6030)
- `AGENCY_TOOL_TIER_POLICY` (PR #6056)

Enable on `ferni-dev`:
```bash
lk agent update-secrets --project ferni-dev --config livekit.toml \
  --secrets "MEMORY_BI_TEMPORAL=on" \
  --secrets "MULTIMODAL_AFFECT_ATTUNEMENT=on" \
  --secrets "UNIFIED_TURN_UNDERSTANDING=on" \
  --secrets "MI_CHANGE_TALK_COACHING=on" \
  --secrets "AGENCY_TOOL_TIER_POLICY=on"
```

### Cohort C — Next-Frontier Capabilities (Frontiers 1–4)
Flags:
- `SLEEP_DREAM_CONSOLIDATION` (Frontier 1: overnight episodic → semantic consolidation & earned realizations)
- `ACOUSTIC_COREGULATION_V1` (Frontier 2: baseline-relative entrain → gentle down-regulation & affect-aware turn patience)
- `ROUNDTABLE_SOCIAL_CHEMISTRY` (Frontier 3: human-to-human side-talk suppression & inter-persona roundtable chemistry)
- `EARNED_INITIATIVE_WINDOW` (Frontier 4: calendar + wearable recovery + multi-surface earned proactive timing)

Eval scenarios:
- `scripts/voice-eval/scenarios/acoustic-coregulation-pacing.txt`
- `scripts/voice-eval/scenarios/duplex-mid-thought-pause.txt`

## Retirement Rule
Once a cohort has run cleanly on `ferni-dev` and prod for 7 days with zero regressions:
1. Flip default from `'off'` → `'on'` (or inline the winning path).
2. Remove the retired flag file and legacy fallback branch in a dedicated cleanup PR (`pnpm quality:knip` verified).
