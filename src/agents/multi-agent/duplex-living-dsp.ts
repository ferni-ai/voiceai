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
  rustSpatialRoundtableDspOn,
  seatAzimuthForPersona,
  spatializeRoundtableFrame,
  spatialRoundtableAudioOn,
} from './spatial-roundtable-audio.js';
import { getSessionBinaryMediaPlaneClient } from './frontier-voice-runtime.js';

interface BreathQueue {
  readonly samples: Int16Array;
  offset: number;
}

const pendingBreaths = new Map<string, BreathQueue>();
const activePersonaBySession = new Map<string, string>();
const activeHeadYawBySession = new Map<string, number>();
const spatializerBySession = new Map<string, ReturnType<typeof createSpatialRoundtableMixer>>();
/** Sessions whose Rust spatial render missed once; they stay on the JS mixer for the call. */
const rustSpatialMissedSessions = new Set<string>();
const prosodyServoRmsBySession = new Map<string, number>();
const outputLevelEmaBySession = new Map<string, number>();
const microBackchannelCache = new Map<string, Int16Array>();

const SERVO_BASELINE_RMS_DB = -24;
const SERVO_MIN_GAIN_DB = -5.0;
const SERVO_MAX_GAIN_DB = 3.5;
const OUTPUT_LEVEL_TARGET_OFFSET_DB = -4.0;
const OUTPUT_LEVEL_TRIM_MIN_DB = -8.0;
const OUTPUT_LEVEL_TRIM_MAX_DB = 7.5;
/** Rate both spatializers run at (the Rust sidecar is spawned at the same 24 kHz default). */
const SPATIAL_SAMPLE_RATE = 24_000;

/**
 * v28/v42/v46: Closed-loop caller loudness servo (positive-slope EMA relative to -24 dBFS).
 * Ignores quiet trailing fade frames (> 8 dB below recent active level) so turn loudness reflects
 * true vocal volume rather than utterance decay tails.
 */
export function updateSessionProsodyServo(sessionId: string, callerRmsDb: number): number {
  if (!Number.isFinite(callerRmsDb) || callerRmsDb < -52) {
    return getSessionProsodyServoGain(sessionId);
  }
  const clamped = Math.max(-48, Math.min(-6, callerRmsDb));
  const prev = prosodyServoRmsBySession.get(sessionId);
  // Fast attack on louder/active speech, gentle release on softer speech to avoid tail-decay bias.
  const alpha = prev === undefined ? 1.0 : clamped >= prev ? 0.4 : 0.22;
  const ema = prev === undefined ? clamped : prev * (1 - alpha) + clamped * alpha;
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

/**
 * Pan this frame in place. Returns a promise only when the Rust sidecar renders it: the frame
 * waits up to its own duration for Rust, else the JS mixer renders it. After one miss the
 * session stays on the JS mixer, so the two engines' delay lines never alternate mid-call.
 */
function applyStereoPanInPlace(pcm: Int16Array, sessionId: string): Promise<void> | undefined {
  if (!spatialRoundtableAudioOn()) return undefined;
  const persona = activePersonaBySession.get(sessionId);
  if (!persona) return undefined;
  const yaw = activeHeadYawBySession.get(sessionId) ?? 0;
  const az = seatAzimuthForPersona(persona);
  if (Math.abs(az - yaw) < 1) return undefined;
  let mixer = spatializerBySession.get(sessionId);
  if (!mixer) {
    mixer = createSpatialRoundtableMixer(SPATIAL_SAMPLE_RATE);
    spatializerBySession.set(sessionId, mixer);
  }
  const frames = Math.floor(pcm.length / 2);
  const mono = new Int16Array(frames);
  for (let i = 0; i < frames; i++) {
    mono[i] = Math.round(((pcm[i * 2] ?? 0) + (pcm[i * 2 + 1] ?? 0)) * 0.5);
  }
  const rustClient =
    rustSpatialRoundtableDspOn() && !rustSpatialMissedSessions.has(sessionId)
      ? getSessionBinaryMediaPlaneClient(sessionId)
      : null;
  if (rustClient) {
    const sessionMixer = mixer;
    return spatializeRoundtableFrame({
      mono,
      azimuthDeg: az,
      headYawDeg: yaw,
      rustClient,
      fallback: sessionMixer,
      budgetMs: (frames / SPATIAL_SAMPLE_RATE) * 1000,
    }).then((res) => {
      // A session cleared while the frame was waiting keeps no state behind.
      if (res.engine === 'js' && spatializerBySession.get(sessionId) === sessionMixer) {
        rustSpatialMissedSessions.add(sessionId);
      }
      pcm.set(res.stereo.subarray(0, pcm.length));
    });
  }
  const stereo = mixer.processMonoToStereo(mono, az, yaw);
  pcm.set(stereo.subarray(0, pcm.length));
  return undefined;
}

function applyClosedLoopLoudnessFollowInPlace(pcm: Int16Array, sessionId: string): void {
  const callerDb = prosodyServoRmsBySession.get(sessionId);
  if (callerDb === undefined || pcm.length === 0) return;
  let sumSq = 0;
  for (const sample of pcm) {
    const s = sample / 32768;
    sumSq += s * s;
  }
  const rms = Math.sqrt(sumSq / pcm.length);
  if (rms < 0.004) return; // Skip silence frames (-48 dBFS) so noise floor is never boosted
  const frameDb = 20 * Math.log10(rms);
  const prevOut = outputLevelEmaBySession.get(sessionId);
  const outEma = prevOut === undefined ? frameDb : prevOut * 0.85 + frameDb * 0.15;
  outputLevelEmaBySession.set(sessionId, outEma);

  // Target output loudness smoothly follows caller loudness (e.g. -16 dBFS caller -> -20 dBFS Ferni;
  // -34 dBFS whisper -> -26 dBFS soft Ferni), neutralizing random Cartesia emotion-to-emotion level swings.
  const targetOutDb = Math.max(-28, Math.min(-14, callerDb + OUTPUT_LEVEL_TARGET_OFFSET_DB));
  const trimDb = Math.max(
    OUTPUT_LEVEL_TRIM_MIN_DB,
    Math.min(OUTPUT_LEVEL_TRIM_MAX_DB, (targetOutDb - outEma) * 0.85)
  );
  if (Math.abs(trimDb) < 0.25) return;
  const gain = Math.pow(10, trimDb / 20);
  for (let i = 0; i < pcm.length; i++) {
    pcm[i] = Math.max(-32768, Math.min(32767, Math.round((pcm[i] ?? 0) * gain)));
  }
}

/**
 * Blend any queued micro-inhale cue, apply closed-loop loudness convergence, and apply
 * stereo equal-power seat panning in-place. Returns a promise only while the Rust sidecar
 * pans this frame; `pcm` holds the finished frame once it resolves.
 */
export function applyLivingOutputOverlaysInPlace(
  pcm: Int16Array,
  channels: number,
  sessionId: string | undefined
): Promise<void> | undefined {
  if (!sessionId) return undefined;
  applyClosedLoopLoudnessFollowInPlace(pcm, sessionId);
  blendBreathInPlace(pcm, channels, sessionId);
  return channels === 2 ? applyStereoPanInPlace(pcm, sessionId) : undefined;
}

export function clearLivingDspState(sessionId: string): void {
  pendingBreaths.delete(sessionId);
  activePersonaBySession.delete(sessionId);
  activeHeadYawBySession.delete(sessionId);
  prosodyServoRmsBySession.delete(sessionId);
  outputLevelEmaBySession.delete(sessionId);
  spatializerBySession.get(sessionId)?.reset();
  spatializerBySession.delete(sessionId);
  rustSpatialMissedSessions.delete(sessionId);
}
