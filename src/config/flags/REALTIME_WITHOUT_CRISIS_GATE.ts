import type { FlagSpec } from '../flag-spec.js';

// on: a realtime VOICE_PIPELINE (openai-realtime, gemini-native-audio, gemini-live) may start. The realtime model writes its own reply, so llmNode and the per-turn crisis reply gate (gatedReply) never run on those pipelines. Off: the agent refuses to start on them (config/realtime-crisis-gate.ts). The cascade never reads it.
export const REALTIME_WITHOUT_CRISIS_GATE = {
  default: 'off',
  owner: 'voice',
  kind: 'config',
} as const satisfies FlagSpec;
