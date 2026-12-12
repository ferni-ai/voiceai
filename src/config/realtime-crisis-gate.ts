/**
 * Fail-closed startup gate for realtime / native-audio voice pipelines.
 *
 * On a pipeline PIPELINE_CLASS calls `realtime` (openai-realtime, gemini-native-audio,
 * gemini-live, persona-plex) the realtime model writes and speaks its own reply, so the SDK
 * never calls the agent's llmNode. Every per-turn crisis check that gates the reply (gatedReply)
 * lives there (#4706).
 *
 * Native/hybrid S2S pipelines (`gemini-native-audio`, `persona-plex`) may start safely ONLY when
 * `AUDIO_CRISIS_GOVERNOR=on` AND governor health verification passes (providing track-level
 * streaming crisis gating + <100ms output-track Audio Circuit Breaker).
 * `HYBRID_NATIVE_AUDIO_PIPELINE=on` hard-requires `AUDIO_CRISIS_GOVERNOR=on` and fails closed
 * otherwise. `REALTIME_WITHOUT_CRISIS_GATE` remains `off` by default and fail-closed.
 */

import {
  type AudioCrisisGovernorHealth,
  verifyAudioCrisisGovernorHealth,
} from '../safety/audio-crisis-governor.js';
import { type Env, flagOn } from './env-flag.js';
import {
  type ModelProviderIdSync,
  PIPELINE_CLASS,
  voicePipeline,
} from './model-provider-config.js';

export type GovernorHealthCheck = (env: Env) => AudioCrisisGovernorHealth;

/** Native/hybrid S2S pipelines supported by the track-level Audio Crisis Governor. */
function isGovernorSupportedPipeline(pipeline: ModelProviderIdSync): boolean {
  return pipeline === 'gemini-native-audio' || pipeline === 'persona-plex';
}

/**
 * True when a realtime pipeline starts on the owner's override, so no reply passes the crisis
 * gate. Kept fail-closed by default (`REALTIME_WITHOUT_CRISIS_GATE` defaults `off`).
 */
function realtimeWithoutCrisisGate(env: Env = process.env): boolean {
  return (
    PIPELINE_CLASS[voicePipeline(env)] === 'realtime' && flagOn('REALTIME_WITHOUT_CRISIS_GATE', env)
  );
}

export function realtimeCrisisGateOrFail(
  warn: (message: string) => void,
  env: Env = process.env,
  checkGovernorHealth: GovernorHealthCheck = verifyAudioCrisisGovernorHealth
): void {
  // Hard-requirement: HYBRID_NATIVE_AUDIO_PIPELINE=on can NEVER run without AUDIO_CRISIS_GOVERNOR=on.
  if (flagOn('HYBRID_NATIVE_AUDIO_PIPELINE', env) && !flagOn('AUDIO_CRISIS_GOVERNOR', env)) {
    throw new Error(
      [
        'HYBRID_NATIVE_AUDIO_PIPELINE=on hard-requires AUDIO_CRISIS_GOVERNOR=on.',
        '',
        'Hybrid native-audio pipelines cannot start without the track-level Audio Crisis Governor.',
        'Enable AUDIO_CRISIS_GOVERNOR=on or unset HYBRID_NATIVE_AUDIO_PIPELINE.',
      ].join('\n')
    );
  }

  const pipeline = voicePipeline(env);
  if (PIPELINE_CLASS[pipeline] !== 'realtime') return;

  if (isGovernorSupportedPipeline(pipeline) && flagOn('AUDIO_CRISIS_GOVERNOR', env)) {
    const health = checkGovernorHealth(env);
    if (health.healthy) {
      return;
    }
    throw new Error(
      [
        `VOICE_PIPELINE=${pipeline} refused: AUDIO_CRISIS_GOVERNOR failed health verification (${health.reason ?? 'unhealthy'}).`,
        '',
        'Native/hybrid audio startup fails closed when the track-level Audio Crisis Governor is unhealthy.',
      ].join('\n')
    );
  }

  if (realtimeWithoutCrisisGate(env)) {
    warn(
      `VOICE_PIPELINE=${pipeline} runs without the crisis reply gate (REALTIME_WITHOUT_CRISIS_GATE=on): no scripted reply on a crisis turn.`
    );
    return;
  }

  throw new Error(
    [
      `VOICE_PIPELINE=${pipeline} runs without the crisis reply gate.`,
      '',
      'A realtime model writes its own reply, so llmNode and its per-turn crisis gate',
      '(gatedReply: the crisis classifier and its scripted reply) never run.',
      '',
      'Use the default pipeline (Cartesia cascade): unset VOICE_PIPELINE.',
      'For native/hybrid audio (gemini-native-audio, persona-plex), enable AUDIO_CRISIS_GOVERNOR=on.',
      'Or, only as an owner decision, set REALTIME_WITHOUT_CRISIS_GATE=on to start anyway.',
    ].join('\n')
  );
}
