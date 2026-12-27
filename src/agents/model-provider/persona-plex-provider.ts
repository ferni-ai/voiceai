/**
 * PersonaPlex Hybrid Native-Audio S2S Provider.
 *
 * Full-duplex hybrid native-audio provider gated on `AUDIO_CRISIS_GOVERNOR=on`
 * (and `HYBRID_NATIVE_AUDIO_PIPELINE`). Startup fails closed if the track-level
 * Audio Crisis Governor is disabled or unhealthy; mid-call governor disconnect
 * trips the <100ms output-track AudioCircuitBreaker and splices the safe 988
 * fallback response.
 *
 * @module agents/model-provider/persona-plex-provider
 */

import * as google from '@livekit/agents-plugin-google';
import { type Env, flagOn } from '../../config/env-flag.js';
import { vertexGenAIOptions } from '../../config/vertex-endpoint.js';
import { vertexProject } from '../../config/vertex-flag.js';
import {
  type AudioCrisisGovernor,
  type CrisisAbortEvent,
  createAudioCrisisGovernorForTrack,
  verifyAudioCrisisGovernorHealth,
} from '../../safety/audio-crisis-governor.js';
import type {
  AudioCircuitBreaker,
  LiveKitOutputTrackPort,
} from '../../speech/livekit/audio-circuit-breaker.js';
import { createLogger } from '../../utils/safe-logger.js';
import type {
  AgentSessionTurnDetection,
  LLMModelConfig,
  ModelProvider,
  ModelProviderId,
  PromptModuleConfig,
} from './types.js';

const log = createLogger({ module: 'PersonaPlexProvider' });

export interface AudioGovernorTrackBinding {
  readonly sessionId: string;
  readonly track: LiveKitOutputTrackPort;
  readonly env?: Env;
  readonly onSpliceScript?: (script: string) => Promise<void> | void;
  readonly onCrisisAbort?: (event: CrisisAbortEvent) => void;
  readonly backgroundControllers?: readonly AbortController[];
  readonly heartbeatTimeoutMs?: number;
}

export interface AttachedAudioCrisisGovernor {
  readonly breaker: AudioCircuitBreaker;
  readonly governor: AudioCrisisGovernor;
}

/**
 * Attach a track-level AudioCrisisGovernor + <100ms AudioCircuitBreaker to a
 * native/hybrid S2S session. Returns `null` when `AUDIO_CRISIS_GOVERNOR=off`
 * (byte-identical off behavior), and fails closed (immediate hard-mute) if the
 * governor fails health verification at bind time.
 */
export async function bindAudioCrisisGovernorToTrack(
  providerId: ModelProviderId,
  binding: AudioGovernorTrackBinding
): Promise<AttachedAudioCrisisGovernor | null> {
  const env = binding.env ?? process.env;
  if (!flagOn('AUDIO_CRISIS_GOVERNOR', env)) {
    return null;
  }

  const attached = createAudioCrisisGovernorForTrack({
    sessionId: binding.sessionId,
    track: binding.track,
    env,
    onSpliceScript: binding.onSpliceScript,
    onCrisisAbort: binding.onCrisisAbort,
    backgroundControllers: binding.backgroundControllers,
    heartbeatTimeoutMs: binding.heartbeatTimeoutMs,
  });

  const health = verifyAudioCrisisGovernorHealth(env);
  if (!health.healthy) {
    log.error(
      { providerId, sessionId: binding.sessionId, reason: health.reason },
      'AUDIO_CRISIS_GOVERNOR_BIND_UNHEALTHY'
    );
    await attached.governor.handleMidCallDisconnect('governor_unhealthy');
    throw new Error(
      `Cannot bind ${providerId} track: AUDIO_CRISIS_GOVERNOR unhealthy (${health.reason ?? 'unknown'}).`
    );
  }

  log.info({ providerId, sessionId: binding.sessionId }, 'AUDIO_CRISIS_GOVERNOR_TRACK_BOUND');
  return attached;
}

export class PersonaPlexProvider implements ModelProvider {
  readonly id: ModelProviderId = 'persona-plex';
  readonly displayName = 'PersonaPlex Hybrid Native Audio (governed full-duplex S2S)';

  hasNativeFunctionCalling(): boolean {
    return true;
  }

  needsJsonWorkaround(): boolean {
    return false;
  }

  hasBuiltInTurnDetection(): boolean {
    return true;
  }

  speaksNatively(): boolean {
    return true;
  }

  getPromptModules(): PromptModuleConfig {
    return {
      includeFunctionCallingBase: false,
      includeFunctionCallingSpecialty: false,
      includeToolUsageGuidance: true,
      includeModelBaseInstructions: true,
      useMinimalInstructions: false,
      includeSpeechMarkup: false,
    };
  }

  getTokenLimit(): number {
    return 32768;
  }

  getMinimalInstructions(): string {
    return [
      'You are a caring friend who really pays attention.',
      'Keep responses conversational and under 2 sentences for voice.',
      'Be present, warm, and genuinely supportive.',
    ].join('\n');
  }

  async createLLMModel(config: LLMModelConfig): Promise<unknown> {
    const personaId = config.personaId ?? 'ferni';
    const location = process.env.NATIVE_AUDIO_LOCATION || 'us-central1';
    const project = process.env.NATIVE_AUDIO_PROJECT || vertexProject();
    const model =
      process.env.PERSONAPLEX_MODEL || process.env.NATIVE_AUDIO_MODEL || 'gemini-3.8-live';
    const voice = process.env.NATIVE_AUDIO_VOICE || 'Puck';
    const vertex = vertexGenAIOptions(project, location);

    log.info(
      { personaId, model, location: vertex.location, voice },
      'Creating PersonaPlex hybrid native-audio model'
    );

    return new google.realtime.RealtimeModel({
      model,
      vertexai: vertex.vertexai,
      project: vertex.project,
      location: vertex.location,
      instructions: config.instructions ?? '',
      temperature: config.temperature,
      voice,
      inputAudioTranscription: {},
      outputAudioTranscription: {},
    });
  }

  /** Bind the track-level AudioCrisisGovernor + <100ms AudioCircuitBreaker to a call track. */
  async attachAudioCrisisGovernor(
    binding: AudioGovernorTrackBinding
  ): Promise<AttachedAudioCrisisGovernor | null> {
    return bindAudioCrisisGovernorToTrack(this.id, binding);
  }

  getSessionTurnDetection(): AgentSessionTurnDetection {
    return 'realtime_llm';
  }

  needsPrewarm(): boolean {
    return false;
  }

  getLogPrefix(): string {
    return '🎙️';
  }
}
