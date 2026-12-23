/**
 * Real-Time Acoustic Scene & Affect Mirroring (`ACOUSTIC_SCENE_MIRROR`, off by default).
 *
 * Reads echo-cleaned 16 kHz microphone frames from `session-gate.ts` to perceive *how* and
 * *where* the caller is speaking — beyond plain STT words:
 * - `whisper_quiet`: soft low-RMS breathy speech (high ZCR, low voicing energy) -> trims
 *   Ferni's output gain (`0.55x`) and cues gentle, intimate delivery.
 * - `driving_noise`: sustained low-frequency road/wind rumble floor -> lifts clarity gain
 *   (`1.12x`) and cues crisp hands-free answers.
 * - `laughter_detected`: rhythmic 4-8 Hz chuckle bursts -> cues warm shared amusement.
 *
 * @module agents/multi-agent/acoustic-scene-mirror
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { setSessionAcousticSceneCue } from './frontier-voice-runtime.js';

const log = createLogger({ module: 'AcousticSceneMirror' });

function acousticSceneMirrorOn(env: Env = process.env): boolean {
  return flagOn('ACOUSTIC_SCENE_MIRROR', env);
}

type AcousticSceneKind = 'normal' | 'whisper_quiet' | 'driving_noise' | 'laughter_detected';

interface AcousticSceneSnapshot {
  readonly scene: AcousticSceneKind;
  readonly outputGain: number;
  readonly rmsDb: number;
  readonly zcr: number;
  readonly lowBandRatio: number;
}

interface SceneState {
  readonly sessionId: string;
  scene: AcousticSceneKind;
  outputGain: number;
  whisperStreakMs: number;
  drivingStreakMs: number;
  normalStreakMs: number;
  burstPeaks: number;
  lastPeakHigh: boolean;
  burstWindowMs: number;
  lpState: number;
  lastRmsDb: number;
  lastZcr: number;
  lastLowRatio: number;
}

const scenesBySessionId = new Map<string, SceneState>();
const sessionIdBySession = new WeakMap<object, string>();

const SCENE_CONFIG: Readonly<Record<AcousticSceneKind, { gain: number; cue: string | null }>> = {
  normal: { gain: 1.0, cue: null },
  whisper_quiet: {
    gain: 0.55,
    cue: 'Caller is whispering in a quiet space — lower your energy, speak softly and briefly.',
  },
  driving_noise: {
    gain: 1.12,
    cue: 'Caller appears to be driving or in road/wind noise — keep answers short, clear, and hands-free.',
  },
  laughter_detected: {
    gain: 1.0,
    cue: 'Caller just chuckled — share the lightness warmly and naturally.',
  },
};

function setScene(state: SceneState, next: AcousticSceneKind): void {
  if (state.scene === next) return;
  state.scene = next;
  const cfg = SCENE_CONFIG[next];
  state.outputGain = cfg.gain;
  setSessionAcousticSceneCue(state.sessionId, cfg.cue);
  log.info({ sessionId: state.sessionId, scene: next, gain: cfg.gain }, 'ACOUSTIC_SCENE_CHANGED');
}

function analyzeFrame(
  state: SceneState,
  pcm16: Int16Array,
  sampleRate = 16_000
): { rmsDb: number; zcr: number; lowRatio: number } {
  let sumSq = 0;
  let lowSq = 0;
  let crossings = 0;
  let prev = 0;
  const sr = sampleRate > 0 ? sampleRate : 16_000;
  // ~280 Hz single-pole low-pass invariant to sample rate (0.104 @ 16 kHz, 0.036 @ 48 kHz)
  const alpha = 1 - Math.exp((-2 * Math.PI * 280) / sr);

  for (let i = 0; i < pcm16.length; i++) {
    const x = (pcm16[i] ?? 0) / 32768;
    sumSq += x * x;
    state.lpState += alpha * (x - state.lpState);
    lowSq += state.lpState * state.lpState;
    if (i > 0 && ((x >= 0 && prev < 0) || (x < 0 && prev >= 0))) crossings += 1;
    prev = x;
  }
  const n = Math.max(1, pcm16.length);
  const rms = Math.sqrt(sumSq / n);
  const rmsDb = rms > 1e-6 ? 20 * Math.log10(rms) : -120;
  // Normalize ZCR to 16 kHz equivalent so 48 kHz WebRTC frames keep exact whisper/driving thresholds.
  const zcr = (crossings / n) * (sr / 16_000);
  const lowRatio = sumSq > 1e-9 ? lowSq / sumSq : 0;
  return { rmsDb, zcr, lowRatio };
}

/** Install the real-time acoustic scene mirror for a session. Returns detach or null when off. */
export function installAcousticSceneMirror(
  session: object,
  sessionId: string,
  env: Env = process.env
): (() => void) | null {
  if (!acousticSceneMirrorOn(env)) return null;
  const state: SceneState = {
    sessionId,
    scene: 'normal',
    outputGain: 1.0,
    whisperStreakMs: 0,
    drivingStreakMs: 0,
    normalStreakMs: 0,
    burstPeaks: 0,
    lastPeakHigh: false,
    burstWindowMs: 0,
    lpState: 0,
    lastRmsDb: -90,
    lastZcr: 0,
    lastLowRatio: 0,
  };
  scenesBySessionId.set(sessionId, state);
  sessionIdBySession.set(session, sessionId);
  return () => {
    if (scenesBySessionId.get(sessionId) === state) scenesBySessionId.delete(sessionId);
    setSessionAcousticSceneCue(sessionId, null);
  };
}

function updateLaughterAndNormal(
  state: SceneState,
  rmsDb: number,
  zcr: number,
  lowRatio: number,
  opts: { readonly hasVoiceActivity: boolean; readonly frameDurationMs: number }
): void {
  state.burstWindowMs += opts.frameDurationMs;
  const high = opts.hasVoiceActivity && rmsDb > -26;
  if (high && !state.lastPeakHigh) state.burstPeaks += 1;
  state.lastPeakHigh = high;
  if (state.burstWindowMs >= 600) {
    if (state.burstPeaks >= 3) setScene(state, 'laughter_detected');
    state.burstWindowMs = 0;
    state.burstPeaks = 0;
  }
  state.whisperStreakMs = Math.max(0, state.whisperStreakMs - opts.frameDurationMs);
  state.drivingStreakMs = Math.max(0, state.drivingStreakMs - opts.frameDurationMs);
  if (opts.hasVoiceActivity && rmsDb > -25 && zcr < 0.2 && lowRatio < 0.55) {
    state.normalStreakMs += opts.frameDurationMs;
    if (state.normalStreakMs >= 600) setScene(state, 'normal');
  }
}

/** Feed one echo-cleaned PCM frame into the live acoustic scene mirror (sample-rate aware). */
export function feedAcousticSceneFrame(
  session: object,
  pcm16: Int16Array,
  opts: {
    readonly hasVoiceActivity: boolean;
    readonly frameDurationMs: number;
    readonly sampleRate?: number;
  }
): void {
  const sid = sessionIdBySession.get(session);
  if (!sid) return;
  const state = scenesBySessionId.get(sid);
  if (!state || pcm16.length === 0) return;

  const { rmsDb, zcr, lowRatio } = analyzeFrame(state, pcm16, opts.sampleRate);
  state.lastRmsDb = rmsDb;
  state.lastZcr = zcr;
  state.lastLowRatio = lowRatio;

  const isDriving = rmsDb >= -42 && rmsDb <= -18 && lowRatio >= 0.62 && zcr <= 0.14;
  if (isDriving) {
    state.drivingStreakMs += opts.frameDurationMs;
    state.whisperStreakMs = 0;
    state.normalStreakMs = 0;
    if (state.drivingStreakMs >= 500) setScene(state, 'driving_noise');
    return;
  }

  const isWhisper =
    opts.hasVoiceActivity && rmsDb >= -46 && rmsDb <= -27 && zcr >= 0.22 && lowRatio < 0.45;
  if (isWhisper) {
    state.whisperStreakMs += opts.frameDurationMs;
    state.drivingStreakMs = 0;
    state.normalStreakMs = 0;
    if (state.whisperStreakMs >= 420) setScene(state, 'whisper_quiet');
    return;
  }

  updateLaughterAndNormal(state, rmsDb, zcr, lowRatio, opts);
}

/** Current acoustic scene output gain multiplier for `DuplexMixerOutput`. */
export function getSessionSceneGain(sessionId: string): number {
  return scenesBySessionId.get(sessionId)?.outputGain ?? 1.0;
}

/** Current classified acoustic scene snapshot for telemetry/tests. */
export function getSessionAcousticScene(sessionId: string): AcousticSceneSnapshot | null {
  const s = scenesBySessionId.get(sessionId);
  if (!s) return null;
  return {
    scene: s.scene,
    outputGain: s.outputGain,
    rmsDb: s.lastRmsDb,
    zcr: s.lastZcr,
    lowBandRatio: s.lastLowRatio,
  };
}
