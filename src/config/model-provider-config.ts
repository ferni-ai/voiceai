/**
 * Model Provider Config (Level 10 - Config)
 *
 * Pure environment-variable checks for which LLM provider is active.
 * Use this from domain layers (tools, intelligence, speech) to avoid
 * importing from the application layer (agents/).
 *
 * For full provider instance and factory, use agents/model-provider from application layer only.
 *
 * @module config/model-provider-config
 */

/**
 * Supported model provider identifiers (must stay in sync with agents/model-provider/types.ts)
 */
export type ModelProviderIdSync =
  'cartesia-cascade' | 'gemini-native-audio' | 'openai-realtime' | 'gemini-live' | 'persona-plex';

/**
 * How each pipeline writes its reply. `cascade` runs the agent's llmNode, so every turn passes
 * the crisis reply gate. `realtime` is a RealtimeModel: the SDK skips llmNode, so the gate never
 * runs, and the agent refuses to start on it without AUDIO_CRISIS_GOVERNOR=on (for supported
 * native/hybrid S2S pipelines) or REALTIME_WITHOUT_CRISIS_GATE=on (config/realtime-crisis-gate.ts).
 * A new pipeline must be classed here (#4706).
 */
export type PipelineClass = 'cascade' | 'realtime';
export const PIPELINE_CLASS = {
  'cartesia-cascade': 'cascade',
  'gemini-live': 'realtime',
  'gemini-native-audio': 'realtime',
  'openai-realtime': 'realtime',
  'persona-plex': 'realtime',
} as const satisfies Record<ModelProviderIdSync, PipelineClass>;

/**
 * VOICE_PIPELINE picks the voice pipeline: `openai-realtime`, `gemini-live`,
 * `gemini-native-audio` or `persona-plex`. Unset or anything else is the Cartesia
 * cascade, which dev and prod run. This is the only place it is read; the factory,
 * the session label and the Gemini configs all ask here. USE_OPENAI_REALTIME=true
 * used to pick OpenAI Realtime through a second, separate check; it is no longer
 * read (use VOICE_PIPELINE=openai-realtime).
 */
export function voicePipeline(
  env: Readonly<Record<string, string | undefined>> = process.env
): ModelProviderIdSync {
  const value = env.VOICE_PIPELINE;
  return value === 'openai-realtime' ||
    value === 'gemini-live' ||
    value === 'gemini-native-audio' ||
    value === 'persona-plex'
    ? value
    : 'cartesia-cascade';
}

/**
 * Get the active provider ID from environment only (no singleton, no agent code).
 *
 * Use from domain layers when you only need to know which provider is configured.
 */
export function getProviderIdSync(
  env: Record<string, string | undefined> = process.env
): ModelProviderIdSync {
  return voicePipeline(env);
}

/**
 * Check if OpenAI Realtime is configured (env only).
 */
export function isUsingOpenAI(): boolean {
  return getProviderIdSync() === 'openai-realtime';
}

/**
 * Check if a Gemini-backed pipeline is configured (cartesia-cascade, gemini-native-audio, or legacy gemini-live).
 */
export function isUsingGemini(): boolean {
  const id = getProviderIdSync();
  return id === 'cartesia-cascade' || id === 'gemini-native-audio' || id === 'gemini-live';
}
