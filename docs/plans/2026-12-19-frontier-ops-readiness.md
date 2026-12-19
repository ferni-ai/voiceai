# Frontier ops readiness: dev flag parity and Ferni calling in his own voice

Date: 2026-12-19. Issues: #5566 (move 1) and #5570 (move 5) of #5565.
Docs only: nothing here changes behaviour. Every command below is for a person
to run with the `deploy-agent` skill's gates (rooms empty, one `--secrets` per key).

## Part A: where the dev agent's flags differ from prod's (#5566)

### Sources

- The nightly parity report, `<details>Flags, dev vs prod</details>` in the
  comments on issue #2407 (latest: 2026-12-18 08:43Z, comment 7835293318; also
  2026-12-14, -16, -17). It comes from `pnpm ops:secrets-parity`.
- `scripts/ops/secrets-parity.ts` and `secrets-parity-lib.ts`: it reads key
  names with `lk agent secrets` (LiveKit never returns values) and each agent's
  `EFFECTIVE_SETTINGS` boot line (`src/config/effective-settings.ts`), which
  prints flags as words (`on`, `off`, `shadow`) and anything secret-shaped as
  `<set>`. A key in `FLAG_MANIFEST` (`src/config/flag-manifest.ts`) is a flag;
  `scripts/ops/secrets-parity-allowlist.json` lists keys that may differ.
- Flag specs: `src/config/flags/*.ts`, `src/config/flag-manifest*.ts`.

Caveat: the 2026-12-18 run shows dev's boot SHA as `unknown` (a deploy without
`.build-sha`). The 2026-12-17 run (dev at `df000c4b8`, prod at `14ade1230`)
lists the same differences, so the table below holds for both.

When the drift appeared: the two crisis classifier keys first differ on
2026-12-16; the six prod-only keys and `MEMORY_ONE_STORE` first differ on
2026-12-17. Prod was flipped ahead of dev, so dev's nightly has been
measuring a different agent from the one people talk to for 2 to 3 days.

### The mismatches that matter (prod on, dev not)

| Key | Dev | Prod | Risk while they differ | Recommendation |
|---|---|---|---|---|
| `CRISIS_CLASSIFIER_EVERYDAY_RULES` | off | on | High. Dev's crisis false-alarm count is measured without the rules prod uses for call requests, goodbyes and meta talk, so dev overstates prod's false alarms and can't catch a miss the rules cause. | Align dev to prod. |
| `CRISIS_CLASSIFIER_HEAVY_FEELINGS` (#2469) | off | on | High. Prod reads heavy feelings with no words about dying as risk none, with the severe-read backstop (`services/safety/crisis-heavy-feelings.ts`). A miss here is a safety miss nobody on dev would see. | Align dev to prod, then run the crisis scenarios (`scripts/voice-eval/scenarios/crisis-relay.txt` and the crisis eval) on dev. |
| `LIVEKIT_EOT_V1_1` (#4562) | unset (off) | on | High. End of turn: prod uses the v1.1 multimodal detector with Smart Turn v2 fallback (`speech/turn-taking/multimodal-eot.ts`). Dev's turn-taking numbers describe a detector prod no longer runs. | Align dev to prod. |
| `FULL_DUPLEX_OVERLAP_ARBITER` (#4562) | unset (off) | on | High. Barge-in and backchannel handling (`speech/turn-taking/overlap-arbiter.ts`); interruptions sound different on prod. | Align dev to prod. |
| `TASTE2_BOUNDARY_TRUNCATION` (#4562) | unset (off) | on | Medium. Decides what history keeps after a barge-in (`delivered-boundary-ledger.ts`); a wrong cut is one source of "invented" recall of words never heard. | Align dev to prod. |
| `MEMORY_ONE_STORE` (#3682) | shadow | on | High for invented memories: prod serves recall from the canonical facts store (`memory/recall/one-store-reader.ts`), dev only shadows it. | Align dev to prod. |
| `IN_CALL_SUPERSESSION` (#3682) | unset (off) | on | Medium. In-call contradiction overlay on recall. Its flag file still says "keep off until live recall cutover gates pass", yet prod has it on. | Align dev to prod, and ask the memory owner to confirm prod should stay on (or turn prod off) and update the flag's `context`. |
| `SPEECH_DIRECTOR` | `on` | `live` | Medium. `on` is not a valid mode (`speech/tts-gateway/director/gate.ts` accepts `off`, `shadow`, `live`), so dev silently runs the default `shadow`: dev never voices the director's prosody that prod voices. | Align dev to `live`. |
| `CALLER_RECOGNITION` | unset (off) | on | Low to medium. Phone caller recognition. | Align dev to prod. |
| `RETURNING_CALLER` (#4639) | unset (off) | on | Low to medium. Unverified phone callers get a first name and one-line summary (`returning-caller.ts`). | Align dev to prod. |

### Values the report can't show (hidden in the boot log)

`CARTESIA_MODEL`, `FERNI_VOICE_EMOTION`, `FERNI_VOICE_SPEED`, `TURN_LENGTH`,
`WORKER_RECYCLE_RSS_MB` differ by value. The report only knows they differ.

- `CARTESIA_MODEL`, `FERNI_VOICE_EMOTION`, `FERNI_VOICE_SPEED`: how Ferni sounds.
  Humanness scores from dev mean nothing for prod until these match. Align
  dev to prod's values; whoever last set prod (the change is recorded in that
  release's PR) supplies them. Not in the commands below: I can't read values.
- `TURN_LENGTH` is a flag in `flag-manifest.ts` but shows no word, so one side
  holds a value the boot line prints as `<set>`. Check both sides' value and
  set dev to prod's.
- `WORKER_RECYCLE_RSS_MB`: a memory ceiling; differing is legitimate if dev's
  workers are sized differently. Add it to the allowlist with a reason.

### Dev only: keep as experiments under test

On dev, off on prod (the report's "Only on dev" with `dev=on prod=off`):
`ACTION_CLAIM_STREAM`, `ALIVE_GUEST_REACTIONS`, `AMBIENT_ROOM_WINKS`,
`CRISIS_UNFINISHED_RELAY`, `DEVILS_ADVOCATE_MODE`, `DIRECTOR_PERSONA_AWARE`,
`DIRECTOR_SEES_SCENE`, `DUAL_PROCESS_COGNITION`, `EVAL_CALIBRATION_FEEDBACK`,
`EXPRESSIVE_REGISTERS`, `FOLLOW_THROUGH_JOB`, `GROUP_CALL`,
`LIFE_OUTCOME_LEDGER`, `MID_THOUGHT_PIVOTS`, `ONTOLOGY_CLAIM_V2`,
`ONTOLOGY_COMPOUNDING_WIRES`, `OUTREACH_PONDERED_NOTES`,
`OUTREACH_VOICE_COMPILER`, `PERSONA_SIGNATURE_QUIRKS`, `QUIRK_BUDGET_V1`,
`SILENT_WHISPER_BUS`, `SPECIALIST_TOOLS`, `WELLBEING_AFTER_CALL`,
`WORLD_FACTS_IN_CALL`.

Keep these on dev: that is what dev is for. Two need a decision date:

- `CRISIS_UNFINISHED_RELAY` (#2469) changes crisis behaviour on dev only (the
  2026-12-08 prod 988-script false alarm on a clipped relay). While it is on,
  dev's crisis false-alarm count is better than prod's. Promote it to prod
  after the crisis eval, or report dev's crisis numbers with it noted.
- `DUAL_PROCESS_COGNITION`, `SPECIALIST_TOOLS`, `EXPRESSIVE_REGISTERS` change
  most replies; while on, dev's invented-memory and invented-call counts are
  not prod's. Note them on the nightly scorecard.

Dev-only keys that are not flags (values hidden) but are read by the build and
touch end of turn or the model: `CASCADE_TURN_EAGER`,
`CASCADE_MAX_ENDPOINTING_MS`, `SMART_TURN_VAD_EOT`, `RUST_ACOUSTIC_EOT`,
`VAP_PRE_EOT_SPECULATION`, `AUDIO_DIRECT_TURN`, `HUMAN_TURN_RHYTHM`,
`TURN_SHAPE`, `DUPLEX_FAST_YIELD`, `GEMINI_MODEL`, `GEMINI_LOCATION` (each has
readers under `src/`, checked with `git grep`). If dev's `GEMINI_MODEL` is
not prod's default, every dev number is about another model. Read dev's
values from its `EFFECTIVE_SETTINGS` line; remove any that are not a planned
experiment.

Cleanup: 19 keys are "set on both, read by neither" (`ADAPTIVE_DELIVERY`,
`BACKCHANNELS`, `USE_OPENAI_REALTIME`, ...). Harmless today, but they read as
live switches. Remove them in one go on both agents.

### Commands (dev only; flag-like keys only; no secret values)

Rooms must be empty first (`lk room list --project ferni-dev`); each update
restarts the agent, so run them as one command.

```bash
lk agent update-secrets --project ferni-dev --config livekit.toml \
  --secrets "CRISIS_CLASSIFIER_EVERYDAY_RULES=on" \
  --secrets "CRISIS_CLASSIFIER_HEAVY_FEELINGS=on" \
  --secrets "LIVEKIT_EOT_V1_1=on" \
  --secrets "FULL_DUPLEX_OVERLAP_ARBITER=on" \
  --secrets "TASTE2_BOUNDARY_TRUNCATION=on" \
  --secrets "MEMORY_ONE_STORE=on" \
  --secrets "IN_CALL_SUPERSESSION=on" \
  --secrets "SPEECH_DIRECTOR=live" \
  --secrets "CALLER_RECOGNITION=on" \
  --secrets "RETURNING_CALLER=on"
```

Then: rerun `pnpm ops:secrets-parity` (as in the `deploy-agent` skill) and
expect only the hidden-value keys and the dev-only experiments; run the
nightly (or `scripts/voice-eval/run.sh dev long-day parity-aligned`) and
record crisis false alarms, invented memories and invented calls as the new
baseline. Rollback is the same command with each key set to dev's old word
(`off`, or `shadow` for `MEMORY_ONE_STORE`, `on` for `SPEECH_DIRECTOR`).

## Part B: Ferni calling the user in his own voice (#5570)

### How a call reaches the user's phone today

| Path | Where it runs | Flags read there | Voice |
|---|---|---|---|
| "Ferni, call me" in a call: `callUser` tool → `call-user-adapter.ts` → `scheduleProactiveCall` → `initiateCall` (`services/outreach/conversational-calls.ts`) | Voice agent (LiveKit) | `TOOLS_REAL_CALL_USER` (`tools/domains/telephony/index.ts`), `CALL_USER_LIVE_AGENT`, `CALL_PLACED_HONEST_REPLY`, `CALL_ME_MOVES_TO_PHONE` | Live persona over LiveKit SIP when `CALL_USER_LIVE_AGENT=on` and SIP is configured; otherwise Twilio `<Say voice="Polly.Joanna">` |
| Proactive check-in from the tick: `proactive-tick.ts` → `default-deps.ts` → `placeSelfCall` (`proactive-channels/self-call.ts`) | UI server (Cloud Run `john-bogle-ui`, `src/api/scheduled-jobs/background-delivery-jobs.ts`) | `PROACTIVE_CHANNELS` (+ `PROACTIVE_CHANNELS_USERS` secret, cohort flags) | Always live (signed dispatch + SIP) |
| Any other `scheduleProactiveCall` to the user's own verified phone (reminders, follow-ups, the per-minute scheduled-calls job, the daily scheduler) | Both, wherever it's called | `CALL_PROACTIVE_LIVE_AGENT` | Live with the flag; Twilio `<Say>` without |

`ringsWithLiveAgent` (`services/outreach/live-agent-call.ts`) only rings live
when the dialled number equals the account's verified phone, re-read through
`userReach`; any other number keeps Twilio.

### What's on

Prod web server, from `deploy/ui-server/env.yaml` (replaced on every deploy):
`PROACTIVE_CHANNELS=on`, `CALL_HOURS_GUARD=on`, `COHORT_FLAGS=on`,
`FAMILY_CHECKIN_STOP=on`, `SMS_CRISIS_SCREEN=on`, `MINOR_CARE_SHARED_HOLD=on`,
`ON_BEHALF_DNC_CHECK=on`. `CALL_PROACTIVE_LIVE_AGENT` is **not** there, so
prod's non-tick proactive calls still use Twilio `<Say>`.

Dev web server (`.github/workflows/deploy-ui-dev.yml`, `--set-env-vars`): no
`PROACTIVE_CHANNELS` and no `CALL_PROACTIVE_LIVE_AGENT`, so the tick does not
run on dev at all.

Voice agents: `TOOLS_REAL_CALL_USER`, `CALL_USER_LIVE_AGENT`,
`CALL_PLACED_HONEST_REPLY`, `CALL_ME_MOVES_TO_PHONE`, `CHECKIN_WAITS_FOR_DUE`,
`PROACTIVE_COOLDOWN`, `PROACTIVE_BUDGET` do not appear in the parity report,
so dev and prod agree on each (all set the same, or all unset; the code
default for every one is off). Which one it is needs one read of each
agent's `EFFECTIVE_SETTINGS` boot line; I can't reach LiveKit from here.
`TOOLS_REAL_CALL_USER` is also a cohort flag (`services/platform/cohort-flags.ts`),
so it may be on for Seth alone.

### Guardrails, checked in code

- Opt-in: `outreachPreferences.proactiveFrequency` (`gentle` default; `light`
  allows no calls; `off` stops all) and per-channel consent
  (`proactive-channels/channel-policy.ts`, `outreach-consent.ts`).
- Quiet hours: 21:00 to 08:00 in the user's own zone always, plus their own
  window and the menu's; no time zone means no texts or calls (`channel-policy.ts`).
  `scheduleProactiveCall` defers by callee hours (`CALL_HOURS_GUARD`, `deferred-calls.ts`).
- Caps: at most one call per rolling 24 h (`CAPS` in `channel-policy.ts`), three
  days of no calls after a missed or declined call.
- STOP and do-not-call: `opt-outs.ts`, read before any send; unreadable means
  held (fail closed, `proactive-tick.ts`). `scheduleProactiveCall` also runs
  `ownerRefusal` (opt-outs) and refuses 911/988/N11 numbers.
- Crisis quiet days: `triggers.ts` and `pondered-triggers.ts` drop every
  trigger within `CRISIS_QUIET_DAYS` (14, `human-transfer/crisis-signals.ts`).
- Check-in timing: `CHECKIN_WAITS_FOR_DUE` (no "how did it go" before the day),
  `PROACTIVE_COOLDOWN` (one check-in per commitment per 3 days),
  `PROACTIVE_BUDGET` (one proactive ask per call).

### What's left before prod

1. **Crisis quiet days on the `scheduleProactiveCall` path.** I found no call to
   `hadCrisisWithin` there (only in the tick's triggers). With
   `CALL_PROACTIVE_LIVE_AGENT=on`, a scheduled reminder or follow-up could ring
   live inside the 14 days. Add the check in `scheduleProactiveCall` for
   non-user-requested calls, behind the same flag, with a test that fails
   without it. (A user's own "call me" should still ring.)
2. **Daily cap on that path.** The one-call-a-day cap lives in
   `channel-policy.ts` and only the tick uses it. Either route those calls
   through the policy or count them in the outreach log.
3. **Twilio Polly `<Say>` fallbacks to delete once live calls are proven**
   (each speaks a voice that isn't Ferni's): `conversational-calls.ts:336-347`
   and `:683`, `agents/shared/tool-executors/scheduling-executor.ts:366`,
   `services/outreach/sip-bridge.ts:208` (Polly.Matthew greeting). Keep the
   plain error lines (`dispatch-failed-call.ts`, `sip-bridge.ts:183,214`) until
   there is a live failure path. One PR per file group, after both flags are
   on in prod for a week with no Twilio-path calls logged.
4. **Dev parity for the web server.** Add `PROACTIVE_CHANNELS=on` and
   `CALL_PROACTIVE_LIVE_AGENT=on` to the dev `--set-env-vars` list so the tick
   and the live path can be tested on dev before prod.
5. **The opener.** The AI review on #2543 flagged that "Your words: ..." in
   `liveCallReason` may make Ferni read the message back. Listen for it on the
   dev test call; if he parrots it, reframe as intent.
6. **Turn the three agent flags on in dev** if the boot line shows them off,
   and hear a call (script below).

### Dev test-call script for Seth

Before: rooms empty; Seth's dev account has a verified phone and a time zone;
it's inside 08:00 to 21:00 his time; dev agent has `TOOLS_REAL_CALL_USER=on`,
`CALL_USER_LIVE_AGENT=on`, `CALL_PLACED_HONEST_REPLY=on`, `CALL_ME_MOVES_TO_PHONE=on`.

1. Start a dev call in the app. Say: "Ferni, can you call my phone?"
   - Hear: he says he's calling now, and does not say it connected.
2. The phone rings within about 10 s. Answer it.
   - Hear: Ferni's own voice (Cartesia), live, opening with why he called; he
     answers a question back. Fail: a robotic voice reading a script.
3. Check the app call ends once the phone is answered (`CALL_ME_MOVES_TO_PHONE`)
   and Ferni carries on the thread from the app call.
4. Text STOP from his phone to the dev Twilio number; then repeat step 1.
   - Expect: no ring; Ferni says he can't call.
5. Logs: `Live agent call` (LiveAgentCall) and a `live_agent_answered` outcome
   on the `scheduled_calls` row; no Twilio call SID for that call.
6. Proactive path (after item 4 above ships): set a commitment due now for
   Seth's dev user and let the tick run; expect a live call, then a second
   trigger the same day is held (`daily limit reached` or call cap).
7. Run `scripts/voice-eval/run.sh dev long-day call-me-live` once and paste
   the numbers in #5570.

### Prod flip

Agent flags (after the dev call passes, rooms empty on prod):

```bash
lk agent update-secrets --project ferni-prod --config livekit.prod-cloud.toml \
  --secrets "TOOLS_REAL_CALL_USER=on" \
  --secrets "CALL_USER_LIVE_AGENT=on" \
  --secrets "CALL_PLACED_HONEST_REPLY=on" \
  --secrets "CALL_ME_MOVES_TO_PHONE=on"
```

Also set `CALL_PROACTIVE_LIVE_AGENT=on` there only after items 1 and 2 land.
The web server reads it from `deploy/ui-server/env.yaml`, so its prod flip is a
reviewed PR adding `CALL_PROACTIVE_LIVE_AGENT: "on"` (a hand edit on Cloud Run
is wiped by the next deploy).

`CHECKIN_WAITS_FOR_DUE`, `PROACTIVE_COOLDOWN` and `PROACTIVE_BUDGET` are read
by the voice agent; flip them on prod only after a dev nightly shows asks per
call and no early check-ins, with the same command shape.

### Rollback

- Agent: the same `update-secrets` command with each key `=off` (one
  restart). If a deploy is at fault, `lk agent rollback --project ferni-prod
  --config livekit.prod-cloud.toml --version <id>`.
- Web server: revert the env.yaml PR; the next deploy replaces the env.
- With the flags off, calls fall back to Twilio `<Say>`: honest
  (`CALL_PLACED_HONEST_REPLY` says it's a recorded message) but not his voice.
  That is why item 3 waits until the live path has a week on prod.
