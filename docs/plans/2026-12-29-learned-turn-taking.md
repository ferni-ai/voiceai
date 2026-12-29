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
timed separately (`SOUND_CONDUCTOR`). Six learned or acoustic turn models (plus one mode) are already wired,
and all are off by default:

| Flag                         | What it runs                                                                                                    | Where                                            |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `TURN_DETECTOR=cloud\|local` | LiveKit turn detector v1 (cloud) or v1-mini (local), on the transcript                                          | `shared/turn-patience.ts` `sessionTurnDetection` |
| `TURN_DETECTOR_SOLE=on`      | Our own holds stand down while that model decides                                                               | `shared/turn-detector-sole.ts`                   |
| `LIVEKIT_EOT_V1_1=on`        | Turn detector v1.1 given the prior agent line, turn state and waveform hints, with a timeout fail-safe          | `speech/turn-taking/multimodal-eot.ts`           |
| `SMART_TURN_VAD_EOT=on`      | LiveKit VAD plus the Smart-Turn ONNX model and VAP endpointing, in place of Ink-2's server end of turn          | `multi-agent/smart-turn-vad-eot.ts`              |
| `RUST_ACOUSTIC_EOT=on`       | Audio-native end of turn from the Rust perception path, fed into the overlap arbiter and the multimodal model   | `speech/turn-taking/rust-human-perception.ts`    |
| `LEARNED_EOU_TURN_TAKING=on` | A calibrated fusion of prosody and sentence-completeness features (#5189)                                       | `shared/learned-eou-adapter.ts`                  |
| `RUST_VAP_PROJECTION=on`     | 50 Hz voice activity projection: turn-shift probability **and a backchannel probability** with a trigger window | `speech/turn-taking/rust-vap-projection.ts`      |

Two more spend those predictions: `VAP_PRE_EOT_SPECULATION` (tightens the floor when the shift
probability is high, `multi-agent/vap-pre-eot-speculator.ts`) and `RUST_BREATH_VALLEY_BACKCHANNEL`
(fires backchannels only in a breath valley and stays quiet when VAP predicts a shift,
`multi-agent/breath-valley-backchannel.ts`).

So the three-way choice (take the turn, backchannel, stay silent) already exists as a predictor:
VAP's `pShift` and `pBackchannel`. What is missing is evidence. None of these has been A/B'd on
live callers, and nothing chooses between them.

## Order

1. **A/B what is already built (move 51, first half).** The call session, and its turn
   detection, is created after `identifyUser` has run `applyCallerFlags` (STEP 4 in
   `voice-agent-entry/index.ts`, then `agent-setup.ts`). So a per-call flag can choose the model.
   One PR, flag off: put the end-of-turn flags above on a cohort list, after checking that every
   reader reads them per call and not once at module load (any that can't move stay out, and the
   PR says why). Then the latency arm's treatment (`LATENCY_ARM_FLAGS`, #6386) can pick one, and a
   prod arm compares cut-offs (the caller resumes within 1 s of Ferni starting) and late replies
   (a reply gap past 700 ms) by arm. The same cohort entry lets the nightly arm try them on dev
   first. Turning on the prod arm is a prod secret change, so it needs Seth's go-ahead.
2. **Use the backchannel prediction that exists (move 51, second half).** No new predictor. With
   `RUST_VAP_PROJECTION` on in a dev arm, log in shadow where `pBackchannel` would have fired
   against where `SOUND_CONDUCTOR` and the breath-valley arbiter actually did. No sound changes
   until the shadow log agrees with the nightly sweep's listening-sound checks; then
   `RUST_BREATH_VALLEY_BACKCHANNEL` is the arm to A/B, not a new one.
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
