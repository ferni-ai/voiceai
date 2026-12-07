/**
 * Startup refusal for the realtime voice pipelines, which run without the crisis reply gate.
 *
 * On a pipeline PIPELINE_CLASS calls `realtime` (openai-realtime, gemini-native-audio,
 * gemini-live) the realtime model writes and speaks its own reply, so the SDK never calls the
 * agent's llmNode. Every per-turn crisis check that gates the reply (gatedReply: the crisis
 * classifier, the scripted 988 reply, the escalations) lives there, so on these pipelines none of
 * them runs (#4706). One env change must not drop the 988 path silently: the agent refuses to
 * start unless REALTIME_WITHOUT_CRISIS_GATE=on says the owner chose that, and then it logs a
 * warning. Same shape as realtime-model.ts.
 */

import { type Env, flagOn } from './env-flag.js';
import { PIPELINE_CLASS, voicePipeline } from './model-provider-config.js';

/**
 * True when a realtime pipeline starts on the owner's override, so no reply passes the crisis
 * gate. Anything that can't be made safe without the gate (a late tool result spoken outside
 * llmNode, say) must stay off then; export it when the first such caller lands.
 */
function realtimeWithoutCrisisGate(env: Env = process.env): boolean {
  return (
    PIPELINE_CLASS[voicePipeline(env)] === 'realtime' && flagOn('REALTIME_WITHOUT_CRISIS_GATE', env)
  );
}

export function realtimeCrisisGateOrFail(
  warn: (message: string) => void,
  env: Env = process.env
): void {
  const pipeline = voicePipeline(env);
  if (PIPELINE_CLASS[pipeline] !== 'realtime') return;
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
      'Or, only as an owner decision, set REALTIME_WITHOUT_CRISIS_GATE=on to start anyway.',
    ].join('\n')
  );
}
