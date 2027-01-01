/**
 * The turn-taking and reply-timing flags a cohort or an override may set, spread into
 * COHORT_FLAGS (cohort-flags.ts) and kept here with when each is read. Each read runs after
 * applyCallerFlags, from process.env as applied, so the nightly arm (one eval caller on dev) and
 * the latency arm (LATENCY_ARM_FLAGS, latency-arm.ts) can compare end-of-turn models and the
 * quick acknowledgement on one build (docs/plans/2026-12-29-learned-turn-taking.md step 1).
 *
 * Left out, because a read happens before the caller is known: SMART_TURN_VAD_EOT (the VAD is
 * loaded once per worker, vad-cache.ts), RUST_ACOUSTIC_EOT, RUST_VAP_PROJECTION and
 * VAP_PRE_EOT_SPECULATION (the Rust models warm at boot, rust-onnx-warmup.ts), and
 * LEARNED_EOU_TURN_TAKING (no live-call reader checked yet: vad-semantic-endpointer.ts).
 *
 * @module services/platform/latency-cohort-flags
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'latency-cohort-flags' });

export const LATENCY_COHORT_FLAGS = [
  // Read when the call session is built (call-session.ts, session-creator.ts
  // sessionTurnDetection) and for its endpointing delays (turn-patience.ts endpointingDelays),
  // both after applyCallerFlags. cloud or local picks LiveKit's model; the local runner is
  // registered on first use either way.
  'TURN_DETECTOR',
  // Read when live-call behaviors and the pause hold are attached (live-call-behaviors.ts,
  // pause-hold-wiring.ts holdsStandDown). Does nothing without TURN_DETECTOR.
  'TURN_DETECTOR_SOLE',
  // Read when the cascade STT is built for this caller (cartesia-cascade.ts
  // buildCascadeSTTOptions, multimodal-eot.ts multimodalEotInkProfile), when live-call
  // behaviors install the turn-taking experiments (turn-taking-wiring.ts) and for the
  // endpointing delays.
  'LIVEKIT_EOT_V1_1',
  // React first: read when live-call behaviors are attached (live-call-behaviors.ts
  // turnOpeningSoundEnabled, earlyOpeningWaitMs). Its "Mm" clips are the persona's
  // backchannels, cached with or without it. Applied only with the crisis hold on
  // (withoutRefusedValues below).
  'TURN_OPENING_SOUND',
  // Read when live-call behaviors are attached (live-call-behaviors.ts), on each reply's lead-in
  // (tool-lead-in.ts) and when the persona's clips are warmed (conversational-audio-cache.ts
  // warmPersonaReactions, which warms again once the flag's value changes).
  'TOOL_ACK_CLIP',
  // Read as each turn's reminder is built (repair-check.ts, correction-repair.ts), never at boot.
  'REPAIR_MODE',
  // Read with REPAIR_MODE's turn note (repair-check.ts through unclear-turn.ts).
  'ASK_WHEN_UNCLEAR',
] as const;

/** The flags above that take modes, not on/off, and the values they may take. */
export const LATENCY_COHORT_MODES = {
  TURN_DETECTOR: ['cloud', 'local', 'off'],
  TURN_OPENING_SOUND: ['on', 'early', 'off'],
} as const satisfies Partial<Record<(typeof LATENCY_COHORT_FLAGS)[number], readonly string[]>>;

/**
 * The flags without the values a cohort or the latency arm may not set on this agent. The
 * turn-opening "Mm" is held on a crisis turn only while CRISIS_NO_OPENING_SOUND is on
 * (turn-opening-sound.ts), and that flag is the agent's own, so without it a caller's cohort or
 * arm leaves the opener as the agent has it.
 */
export function withoutRefusedValues(
  flags: Record<string, string>,
  env: Env
): Record<string, string> {
  const opener = flags.TURN_OPENING_SOUND;
  if (opener === undefined || opener === 'off' || flagOn('CRISIS_NO_OPENING_SOUND', env))
    return flags;
  log.warn(
    { flag: 'TURN_OPENING_SOUND', value: opener },
    'Cohort value not applied: the crisis hold on the opener is off'
  );
  const { TURN_OPENING_SOUND: _refused, ...kept } = flags;
  return kept;
}
