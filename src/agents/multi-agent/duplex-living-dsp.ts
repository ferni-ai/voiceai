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
import {
  createSpatialRoundtableMixer,
  seatAzimuthForPersona,
  spatialRoundtableAudioOn,
} from './spatial-roundtable-audio.js';

interface BreathQueue {
  readonly samples: Int16Array;
  offset: number;
}

const pendingBreaths = new Map<string, BreathQueue>();
const activePersonaBySession = new Map<string, string>();
const activeHeadYawBySession = new Map<string, number>();
const spatializerBySession = new Map<string, ReturnType<typeof createSpatialRoundtableMixer>>();
const prosodyServoRmsBySession = new Map<string, number>();
const microBackchannelCache = new Map<string, Int16Array>();

const SERVO_BASELINE_RMS_DB = -24;
const SERVO_MIN_GAIN_DB = -5.0;
const SERVO_MAX_GAIN_DB = 3.5;

/**
 * v28/v42: Closed-loop caller loudness servo (positive-slope EMA relative to -24 dBFS).
 * Ensures Ferni smoothly converges toward a soft whisper or animated room voice (`loudnessCorrelation > 0`).
 */
export function updateSessionProsodyServo(sessionId: string, callerRmsDb: number): number {
  if (!Number.isFinite(callerRmsDb) || callerRmsDb < -52) {
    return getSessionProsodyServoGain(sessionId);
  }
  const clamped = Math.max(-48, Math.min(-6, callerRmsDb));
  const prev = prosodyServoRmsBySession.get(sessionId);
  const ema = prev === undefined ? clamped : prev * 0.65 + clamped * 0.35;
  prosodyServoRmsBySession.set(sessionId, ema);
  return getSessionProsodyServoGain(sessionId);
}

/** Return linear output loudness entrainment multiplier from the closed-loop prosody servo. */
export function getSessionProsodyServoGain(sessionId: string | undefined): number {
  if (!sessionId) return 1.0;
  const ema = prosodyServoRmsBySession.get(sessionId);
  if (ema === undefined) return 1.0;
  const gainDb = Math.max(
    SERVO_MIN_GAIN_DB,
    Math.min(SERVO_MAX_GAIN_DB, (ema - SERVO_BASELINE_RMS_DB) * 0.45)
  );
  return Math.pow(10, gainDb / 20);
}

/**
 * v28: Queue a RAM-cached, loudness-matched micro-backchannel cue (`< 1 ms`, 0 network RTT)
 * for click-free injection into outbound PCM frames.
 */
export function queueSessionMicroBackchannel(
  sessionId: string,
  kind: 'mhm' | 'yeah' | 'chuckle' | 'oh',
  sampleRate = 24_000
): boolean {
  const key = `${kind}:${sampleRate}`;
  let base = microBackchannelCache.get(key);
  if (!base) {
    const durMs = kind === 'chuckle' ? 140 : kind === 'oh' ? 95 : 120;
    const amp = kind === 'chuckle' ? 0.06 : 0.045;
    base = synthesizeSoftInhaleFallback(sampleRate, durMs, amp, key.length + 31);
    microBackchannelCache.set(key, base);
  }
  const mul = getSessionProsodyServoGain(sessionId);
  const scaled = new Int16Array(base.length);
  for (let i = 0; i < base.length; i++) {
    scaled[i] = Math.max(-32768, Math.min(32767, Math.round((base[i] ?? 0) * mul)));
  }
  pendingBreaths.set(sessionId, { samples: scaled, offset: 0 });
  return true;
}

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

/** Return the combined output gain multiplier (acoustic scene mirror + closed-loop prosody servo). */
export function livingSceneGainForSession(sessionId: string | undefined): number {
  if (!sessionId) return 1.0;
  return getSessionSceneGain(sessionId) * getSessionProsodyServoGain(sessionId);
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
  const az = seatAzimuthForPersona(persona);
  if (Math.abs(az - yaw) < 1) return;
  let mixer = spatializerBySession.get(sessionId);
  if (!mixer) {
    mixer = createSpatialRoundtableMixer(24_000);
    spatializerBySession.set(sessionId, mixer);
  }
  const frames = Math.floor(pcm.length / 2);
  const mono = new Int16Array(frames);
  for (let i = 0; i < frames; i++) {
    mono[i] = Math.round(((pcm[i * 2] ?? 0) + (pcm[i * 2 + 1] ?? 0)) * 0.5);
  }
  const stereo = mixer.processMonoToStereo(mono, az, yaw);
  pcm.set(stereo.subarray(0, pcm.length));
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
  prosodyServoRmsBySession.delete(sessionId);
  spatializerBySession.get(sessionId)?.reset();
  spatializerBySession.delete(sessionId);
}
