# Learned turn-taking: frontier moves 51 and 52 (2026-12-29)

Seth asked (2026-12-29) for all of the "bigger lives" frontier moves to be done. This plan
covers two of them:

- **51**: a learned turn-taking model that decides, at each word boundary, whether Ferni should
  take the turn, backchannel, or stay silent. A/B it against today's end of turn. Done when
  cut-offs and late replies both fall.
- **52**: train that timing on consented Ferni calls, not only on public corpora. Done when the
  Ferni-trained model beats the public-trained one on held-out Ferni calls.

Production numbers and operational config stay in the private plan doc, because this repo is
public.

## What is on main

End of turn today is layered: Ink-2's own turn detection (`cartesia-cascade.ts`, profiles per
caller), then our holds (`unfinished-turn.ts`, `PAUSE_HOLD`, the turn keeper), with backchannels
timed separately (`SOUND_CONDUCTOR`). Two learned models are already wired, and both are off:

| Flag                         | What it runs                                                                                                                          | Where                                            |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `TURN_DETECTOR=cloud\|local` | LiveKit turn detector v1 (cloud) or v1-mini (local), on the transcript                                                                | `shared/turn-patience.ts` `sessionTurnDetection` |
| `TURN_DETECTOR_SOLE=on`      | Our own holds stand down while that model decides                                                                                     | `shared/turn-detector-sole.ts`                   |
| `LIVEKIT_EOT_V1_1=on`        | Turn detector v1.1 given the prior agent line, turn state and waveform hints, with a timeout fail-safe; feeds the wait into the holds | `speech/turn-taking/multimodal-eot.ts`           |

Neither one predicts "backchannel" as a third choice. Both decide only end or hold.

## Order

1. **A/B what is already built (move 51, first half).** The call session, and its turn
   detection, is created after `identifyUser` has run `applyCallerFlags` (STEP 4 in
   `voice-agent-entry/index.ts`, then `agent-setup.ts`). So a per-call flag can choose the model.
   One PR, flag off: put `TURN_DETECTOR` and `LIVEKIT_EOT_V1_1` on a cohort list, after checking
   that every reader reads them per call and not once at module load. Then the latency arm's
   treatment (`LATENCY_ARM_FLAGS`, #6386) can pick them, and a prod arm compares cut-offs (the caller
   resumes within 1 s of Ferni starting) and late replies (a reply gap past 700 ms) by arm. The same
   cohort entry lets the nightly arm try them on dev first. Turning on the prod arm is a prod secret
   change, so it needs Seth's go-ahead.
2. **Add the third choice (move 51, second half).** Report a backchannel probability beside
   end/hold, and let `SOUND_CONDUCTOR` read it in shadow first: log where the model would have
   backchanneled against where the conductor did. No sound changes until the shadow log agrees
   with the nightly sweep's listening-sound checks.
3. **Consent before data (move 52).** Training on callers' audio needs an opt-in that says what is
   kept and for how long, and a way to withdraw. The wording and retention are Seth's call (and
   counsel's), so this step is a decision, not a PR. Until then nothing is collected.
4. **Fine-tune on consented calls (move 52).** Only after step 3: label turn ends from consented
   calls (caller resumes = cut-off, long silence = late), hold out a slice, and compare the
   fine-tuned model with the public one on that slice. Training runs outside the agent; the agent
   only loads a model file behind a flag.

## How it is proven

- Step 1: the per-arm split of cut-offs and late replies in `turn_metrics`, from the prod arm.
  The nightly sweep can't show it, because scripted callers don't pause like people.
- Step 2: shadow agreement with the sweep's into-silence and over-words counts.
- Step 4: held-out accuracy and the same prod A/B as step 1.
- Eval spend goes through the "Cut Google Cloud costs" thread first. Runs ride the Sunday sweep.
