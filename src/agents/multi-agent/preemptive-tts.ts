/**
 * PREEMPTIVE_TTS=on: a preemptive reply is also synthesized before the turn is
 * committed, not only generated.
 *
 * Preemptive generation already runs the LLM on Ink-2's early end of turn, and
 * prod reuses 70% of those replies (55 of 79, 2026-10-13 SDK audit). TTS still
 * waits for the commit, so a reused reply pays Sonic's first-audio time after
 * the caller stops. With preemptiveTts the SDK starts the TTS with the LLM.
 *
 * Nothing plays early. The SDK forwards a reply's audio to the room only after
 * the speech is scheduled and authorized (agent_activity.js, pipelineReply:
 * _waitForScheduled, then _waitForAuthorization, then forwardSegment), and
 * pause-hold.ts holds a preemptive reply's first audio until the commit
 * decides whether ink hesitated ("decides a preemptive reply at the commit,
 * not before" in its tests). A dropped preemptive reply costs Cartesia seconds
 * that nobody hears.
 *
 * @module agents/multi-agent/preemptive-tts
 */
import { flagOn } from '../../config/env-flag.js';
import { rustVapProjectionOn } from '../../speech/turn-taking/index.js';
import { speculativeSonicPregenOn } from './speculative-sonic-pregen.js';

export interface PreemptiveGenerationOverrides {
  preemptiveGeneration?: { enabled: boolean; preemptiveTts: boolean };
}

/** turnHandling fields for preemptive generation: active when PREEMPTIVE_TTS, RUST_VAP_PROJECTION, or SPECULATIVE_SONIC_PREGEN is on. */
export function preemptiveGenerationOverrides(
  env: Record<string, string | undefined> = process.env
): PreemptiveGenerationOverrides {
  if (!flagOn('PREEMPTIVE_TTS', env) && !rustVapProjectionOn(env) && !speculativeSonicPregenOn(env))
    return {};
  return { preemptiveGeneration: { enabled: true, preemptiveTts: true } };
}
