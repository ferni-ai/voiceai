/** Live Call Loop Runtime Bridge for Frontier Human-Audio Capabilities. @module agents/multi-agent/frontier-voice-runtime */

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { flagOn, type Env } from '../../config/env-flag.js';
import {
  evaluateOpeningVocalRead,
  longitudinalAcousticMemoryOn,
  type OpeningVocalRead,
  type VocalBaselineSnapshot,
  type VocalBiomarkerObservation,
} from '../../intelligence/voice-biomarkers/index.js';
import {
  computeExpressiveTtsDirective,
  expressiveTtsProsodyOn,
  type ExpressiveTtsDirective,
} from '../../speech/tts-gateway/index.js';
import { directorSessions } from '../../speech/tts-gateway/director/index.js';
import { releaseCartesiaSession } from '../../speech/tts-gateway/providers/cartesia.js';
import { createLogger } from '../../utils/safe-logger.js';
import { cleanupBeyondFrontierBehaviors } from './beyond-frontier-human-behaviors.js';
import { cleanupSonicMicroDisfluencySession } from './sonic-micro-disfluency.js';
import type { AudioDirectTriggerInput, GeminiInlineAudioPart } from './audio-direct-turn.js';
import type { HumanAudioPlane } from './human-audio-plane.js';
import { BinaryMediaPlaneClient } from './rust-media-plane-binary.js';
import { RustMediaPlaneClient, rustMediaPlaneOn } from './rust-media-plane-client.js';

const log = createLogger({ module: 'FrontierVoiceRuntime' });

interface SessionFrontierState {
  readonly openingObservations: VocalBiomarkerObservation[];
  openingRead: OpeningVocalRead | null;
  openingNoteConsumed: boolean;
  lastDirective: ExpressiveTtsDirective | null;
  pendingAudioPart: GeminiInlineAudioPart | null;
  pendingReflexCue: string | null;
  readonly pendingAssistantUpdates: string[];
  activeSpeakerCue: string | null;
  rhythmCue: string | null;
  acousticSceneCue: string | null;
  networkPacingCue: string | null;
  mediaPlaneClient: RustMediaPlaneClient | null;
  binaryMediaPlaneClient: BinaryMediaPlaneClient | null;
}

const sessionStates = new Map<string, SessionFrontierState>();
const MAX_TRACKED_SESSIONS = 256;

function ensureFrontierState(sessionId: string): SessionFrontierState {
  let state = sessionStates.get(sessionId);
  if (!state) {
    if (sessionStates.size >= MAX_TRACKED_SESSIONS) {
      const oldest = sessionStates.keys().next().value;
      if (oldest !== undefined) cleanupSessionFrontierRuntime(oldest);
    }
    state = {
      openingObservations: [],
      openingRead: null,
      openingNoteConsumed: false,
      lastDirective: null,
      pendingAudioPart: null,
      pendingReflexCue: null,
      pendingAssistantUpdates: [],
      activeSpeakerCue: null,
      rhythmCue: null,
      acousticSceneCue: null,
      networkPacingCue: null,
      mediaPlaneClient: null,
      binaryMediaPlaneClient: null,
    };
    sessionStates.set(sessionId, state);
  }
  return state;
}

/**
 * Record an opening-turn acoustic observation and compute the caller's Turn-1 longitudinal read
 * once enough voiced speech (~1.2s+) has been observed against their 30-day scalar baseline.
 */
export function recordOpeningVocalObservation(
  sessionId: string,
  observation: VocalBiomarkerObservation,
  baseline: VocalBaselineSnapshot | null | undefined,
  env: Env = process.env
): OpeningVocalRead | null {
  if (!longitudinalAcousticMemoryOn(env)) return null;
  const state = ensureFrontierState(sessionId);
  if (state.openingObservations.length < 8) {
    state.openingObservations.push(observation);
  }
  const read = evaluateOpeningVocalRead(state.openingObservations, baseline);
  if (read.confidence > 0) {
    state.openingRead = read;
  }
  return state.openingRead;
}

/**
 * Consume the subtle non-clinical Turn-1 opening tone note once (never repeats on Turn 2+).
 */
export function consumeOpeningGentleNote(sessionId: string, env: Env = process.env): string | null {
  if (!longitudinalAcousticMemoryOn(env)) return null;
  const state = sessionStates.get(sessionId);
  if (!state || state.openingNoteConsumed) return null;
  const note = state.openingRead?.gentleOpeningNote ?? null;
  if (note) state.openingNoteConsumed = true;
  return note;
}

/**
 * Compute continuous expressive TTS parameters from live Rust acoustic perception + longitudinal
 * vocal read, and push the resulting warmth/gain trim back into the duplex mixer.
 */
export function resolveSessionExpressiveDirective(
  sessionId: string,
  plane: HumanAudioPlane | null | undefined,
  opts: {
    readonly isCrisisTurn?: boolean;
    readonly baseEmotion?: string;
    readonly personaId?: string;
    readonly preserveSsmContext?: boolean;
    readonly env?: Env;
  } = {}
): ExpressiveTtsDirective | null {
  const env = opts.env ?? process.env;
  if (!expressiveTtsProsodyOn(env)) return null;

  const state = ensureFrontierState(sessionId);
  const lastReport = plane?.perception?.getLatestReport() ?? null;
  const directive = computeExpressiveTtsDirective({
    entrainment: lastReport?.entrainment,
    sceneEvent: lastReport?.sceneEvent?.kind ?? null,
    longitudinalHint: state.openingRead,
    isCrisisTurn: opts.isCrisisTurn,
    conversationEmotion: opts.baseEmotion,
    preserveSsmContext: opts.preserveSsmContext,
  });

  state.lastDirective = directive;
  if (plane?.mixer) {
    plane.mixer.setEntrainmentGainDb(directive.mixerGainTrimDb);
  }
  // Push live speed/volume/emotion into the Speech Director carry-over read by Cartesia Sonic-3
  const prev = directorSessions.get(sessionId, opts.personaId);
  directorSessions.update(sessionId, opts.personaId, {
    ...prev,
    emotion: directive.sonicEmotion ?? undefined,
    speed: directive.sonicSpeed,
    volume: directive.sonicVolume,
  });
  return directive;
}

/** Build a selective Gemini Flash 16 kHz WAV inlineData part from the session's audio plane. */
export function buildSessionAudioDirectPart(
  plane: HumanAudioPlane | null | undefined,
  input: AudioDirectTriggerInput,
  sessionId?: string
): GeminiInlineAudioPart | null {
  if (!plane?.flags.audioDirectTurn) return null;
  const part = plane.maybeBuildGeminiAudioPart(input);
  if (part && sessionId) {
    ensureFrontierState(sessionId).pendingAudioPart = part;
  }
  return part;
}

/** Consume the latest triggered Audio-Direct WAV clip once on the outgoing LLM turn. */
export function consumeSessionAudioDirectPart(sessionId: string): GeminiInlineAudioPart | null {
  const state = sessionStates.get(sessionId);
  if (!state?.pendingAudioPart) return null;
  const part = state.pendingAudioPart;
  state.pendingAudioPart = null;
  return part;
}

/** Record a one-shot persona acoustic reflex cue (e.g. caller laughter, sigh, or gasp). */
export function recordSessionAcousticReflexCue(sessionId: string, cue: string): void {
  ensureFrontierState(sessionId).pendingReflexCue = cue;
}

/** Consume the latest one-shot persona acoustic reflex cue on the outgoing LLM turn. */
export function consumeSessionAcousticReflexCue(sessionId: string): string | null {
  const state = sessionStates.get(sessionId);
  if (!state?.pendingReflexCue) return null;
  const cue = state.pendingReflexCue;
  state.pendingReflexCue = null;
  return cue;
}

/** Queue a live assistant update (outreach outcome / SMS reply / background task) for ChatContext. */
export function recordSessionAssistantUpdate(sessionId: string, summary: string): void {
  const clean = summary.trim();
  if (!clean) return;
  const list = ensureFrontierState(sessionId).pendingAssistantUpdates;
  if (list.includes(clean)) return;
  if (list.length >= 5) list.shift();
  list.push(clean);
}

/** Consume queued live assistant updates once on the outgoing LLM turn. */
export function consumeSessionAssistantUpdates(sessionId: string): string[] {
  const state = sessionStates.get(sessionId);
  if (!state || state.pendingAssistantUpdates.length === 0) return [];
  return state.pendingAssistantUpdates.splice(0);
}

/** Set or clear the active single-mic speaker attribution note (from ECAPA voiceprint matching). */
export function setSessionActiveSpeakerCue(sessionId: string, cue: string | null): void {
  ensureFrontierState(sessionId).activeSpeakerCue = cue;
}

/** Read the current single-mic speaker attribution note (persists until speaker changes). */
export function getSessionActiveSpeakerCue(sessionId: string): string | null {
  return sessionStates.get(sessionId)?.activeSpeakerCue ?? null;
}

/** Set or clear the conversational turn-length rhythm cue (`HUMAN_TURN_RHYTHM`). */
export function setSessionRhythmCue(sessionId: string, cue: string | null): void {
  ensureFrontierState(sessionId).rhythmCue = cue;
}

/** Read the current conversational rhythm cue. */
export function getSessionRhythmCue(sessionId: string): string | null {
  return sessionStates.get(sessionId)?.rhythmCue ?? null;
}

/** Set or clear the real-time acoustic scene mirror cue (`ACOUSTIC_SCENE_MIRROR`). */
export function setSessionAcousticSceneCue(sessionId: string, cue: string | null): void {
  ensureFrontierState(sessionId).acousticSceneCue = cue;
}

/** Read the current acoustic scene mirror cue. */
export function getSessionAcousticSceneCue(sessionId: string): string | null {
  return sessionStates.get(sessionId)?.acousticSceneCue ?? null;
}

/** Set or clear the closed-loop perceptual MOS network pacing cue (`ADAPTIVE_MOS_VOICE_PACING`). */
export function setSessionNetworkPacingCue(sessionId: string, cue: string | null): void {
  ensureFrontierState(sessionId).networkPacingCue = cue;
}

/** Read the current closed-loop perceptual MOS network pacing cue. */
export function getSessionNetworkPacingCue(sessionId: string): string | null {
  return sessionStates.get(sessionId)?.networkPacingCue ?? null;
}

/** Resolve the compiled `ferni-media-plane` sidecar binary path if installed. */
function resolveMediaPlaneBinaryPath(env: Env = process.env): string | null {
  const explicit = env.RUST_MEDIA_PLANE_BIN?.trim();
  if (explicit && existsSync(explicit)) return explicit;
  const candidates = [
    '/usr/local/bin/ferni-media-plane',
    resolve(process.cwd(), 'apps/rust-media-plane/target/release/ferni-media-plane'),
    resolve(process.cwd(), 'apps/rust-media-plane/target/debug/ferni-media-plane'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/**
 * Start the out-of-process Rust LiveKit media-plane sidecar for a session when
 * `RUST_MEDIA_PLANE=on` and the binary is present. Fails open cleanly if unavailable.
 */
export async function maybeStartSessionMediaPlane(
  sessionId: string,
  env: Env = process.env
): Promise<RustMediaPlaneClient | null> {
  if (!rustMediaPlaneOn(env)) return null;
  const binaryPath = resolveMediaPlaneBinaryPath(env);
  if (!binaryPath) {
    log.debug({ sessionId }, 'RUST_MEDIA_PLANE=on but ferni-media-plane binary not found');
    return null;
  }
  try {
    const state = ensureFrontierState(sessionId);
    if (flagOn('RUST_MEDIA_PLANE_BINARY', env)) {
      const { client: bin } = await BinaryMediaPlaneClient.spawnBinaryStdio({ binaryPath });
      state.binaryMediaPlaneClient?.close();
      state.binaryMediaPlaneClient = bin;
      log.info(
        { sessionId, binaryPath, protocol: 'binary' },
        'Started out-of-process ferni-media-plane sidecar'
      );
      return null;
    }
    const { client } = await RustMediaPlaneClient.spawnStdio({ binaryPath });
    state.mediaPlaneClient?.close();
    state.mediaPlaneClient = client;
    log.info(
      { sessionId, binaryPath, protocol: 'ndjson' },
      'Started out-of-process ferni-media-plane sidecar'
    );
    return client;
  } catch (error) {
    log.warn({ sessionId, error: String(error) }, 'Failed to start ferni-media-plane sidecar');
    return null;
  }
}

/** Return the active out-of-process Rust media-plane client for a session, if started. */
export function getSessionMediaPlaneClient(sessionId: string): RustMediaPlaneClient | null {
  return sessionStates.get(sessionId)?.mediaPlaneClient ?? null;
}

/** Dispose all per-session frontier runtime state and stop any spawned Rust media-plane sidecar. */
export function cleanupSessionFrontierRuntime(sessionId: string): void {
  releaseCartesiaSession(sessionId);
  cleanupSonicMicroDisfluencySession(sessionId);
  cleanupBeyondFrontierBehaviors(sessionId);
  const state = sessionStates.get(sessionId);
  if (!state) return;
  state.mediaPlaneClient?.close();
  state.binaryMediaPlaneClient?.close();
  sessionStates.delete(sessionId);
}
