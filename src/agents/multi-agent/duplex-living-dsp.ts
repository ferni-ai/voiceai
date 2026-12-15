/**
 * Living-Audio Output Pass for `DuplexMixerOutput`.
 *
 * Bridges our three audible Frontier v3 actuators straight into live outbound PCM frames:
 * 1. `ACOUSTIC_SCENE_MIRROR`: smooth `0.55x` whisper softening / `1.12x` road-noise lift.
 * 2. `HUMAN_TURN_RHYTHM`: optional leading-edge click-free organic micro-inhale blend.
 * 3. `SPATIAL_ROUNDTABLE_AUDIO`: Woodworth ITD/ILD stereo panning for roundtable seats.
 *
 * @module agents/multi-agent/duplex-living-dsp
 */

import { getSessionSceneGain } from './acoustic-scene-mirror.js';
import { humanTurnRhythmOn, synthesizeSoftInhaleFallback } from './living-voice-rhythm.js';
import { seatAzimuthForPersona, spatialRoundtableAudioOn } from './spatial-roundtable-audio.js';

interface BreathQueue {
  readonly samples: Int16Array;
  offset: number;
}

const pendingBreaths = new Map<string, BreathQueue>();
const activePersonaBySession = new Map<string, string>();
const activeHeadYawBySession = new Map<string, number>();

/** Queue a subtle 110 ms organic inhale cue to blend onto the leading frames of the next reply. */
export function queueSessionPreSpeechBreath(sessionId: string, sampleRate = 24_000): void {
  if (!humanTurnRhythmOn()) return;
  const pcm = synthesizeSoftInhaleFallback(sampleRate, 110, 0.055, sessionId.length + 19);
  pendingBreaths.set(sessionId, { samples: pcm, offset: 0 });
}

/** Record active roundtable persona & AirPods head yaw for stereo spatial panning. */
export function setSessionSpatialPose(sessionId: string, personaId: string, headYawDeg = 0): void {
  activePersonaBySession.set(sessionId, personaId);
  activeHeadYawBySession.set(sessionId, headYawDeg);
}

/** Return the combined output gain multiplier (acoustic scene mirror). */
export function livingSceneGainForSession(sessionId: string | undefined): number {
  if (!sessionId) return 1.0;
  return getSessionSceneGain(sessionId);
}

function blendBreathInPlace(pcm: Int16Array, channels: number, sessionId: string): void {
  const breath = pendingBreaths.get(sessionId);
  if (!breath) return;
  const frames = Math.floor(pcm.length / Math.max(1, channels));
  for (let f = 0; f < frames && breath.offset < breath.samples.length; f++) {
    const b = breath.samples[breath.offset++] ?? 0;
    for (let c = 0; c < channels; c++) {
      const idx = f * channels + c;
      pcm[idx] = Math.max(-32768, Math.min(32767, (pcm[idx] ?? 0) + b));
    }
  }
  if (breath.offset >= breath.samples.length) pendingBreaths.delete(sessionId);
}

function applyStereoPanInPlace(pcm: Int16Array, sessionId: string): void {
  if (!spatialRoundtableAudioOn()) return;
  const persona = activePersonaBySession.get(sessionId);
  if (!persona) return;
  const yaw = activeHeadYawBySession.get(sessionId) ?? 0;
  const az = Math.max(-90, Math.min(90, seatAzimuthForPersona(persona) - yaw));
  if (Math.abs(az) < 1) return;
  const angle = (az / 90 + 1) * (Math.PI * 0.25);
  const gainL = Math.cos(angle) * Math.SQRT2;
  const gainR = Math.sin(angle) * Math.SQRT2;
  for (let i = 0; i + 1 < pcm.length; i += 2) {
    pcm[i] = Math.max(-32768, Math.min(32767, Math.round((pcm[i] ?? 0) * gainL)));
    pcm[i + 1] = Math.max(-32768, Math.min(32767, Math.round((pcm[i + 1] ?? 0) * gainR)));
  }
}

/**
 * Blend any queued micro-inhale cue and apply stereo equal-power seat panning in-place.
 * Zero-cost no-op when no breath is queued and frame is mono or spatial audio is off.
 */
export function applyLivingOutputOverlaysInPlace(
  pcm: Int16Array,
  channels: number,
  sessionId: string | undefined
): void {
  if (!sessionId) return;
  blendBreathInPlace(pcm, channels, sessionId);
  if (channels === 2) applyStereoPanInPlace(pcm, sessionId);
}

export function clearLivingDspState(sessionId: string): void {
  pendingBreaths.delete(sessionId);
  activePersonaBySession.delete(sessionId);
  activeHeadYawBySession.delete(sessionId);
}
