/**
 * Closed-Loop Perceptual Audio MOS -> Mid-Call Adaptive Voice Pacing (`ADAPTIVE_MOS_VOICE_PACING`).
 * Ingests zero-PII numeric WebRTC quality beacons from LiveKit `dataReceived` (or recent fleet
 * summary on final turns), applies 2-sample degrade / 3-sample recovery hysteresis, and drives
 * both LLM pacing cues and Cartesia Speech Director articulation speed.
 * @module agents/multi-agent/adaptive-mos-pacing
 */
import { flagOn, type Env } from '../../config/env-flag.js';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import { estimatePerceptualMos } from '../../services/analytics/perceptual-audio-mos.js';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import { getWebRtcQualitySummary } from '../../services/analytics/webrtc-quality-store.js';
import { directorSessions } from '../../speech/tts-gateway/director/index.js';
import { liveRoomFor } from '../../tools/registry/index.js';
import { createLogger } from '../../utils/safe-logger.js';
import { setSessionNetworkPacingCue } from './frontier-voice-runtime.js';
import type { LiveCallBehaviorsInput } from './live-call-behaviors.js';

const log = createLogger({ module: 'AdaptiveMosPacing' });
type NetworkPacingTier = 'nominal' | 'strained' | 'degraded';
interface NetworkQualitySample {
  readonly rttMs?: number;
  readonly jitterMs?: number;
  readonly packetLossRate?: number;
  readonly concealmentRatio?: number;
  readonly jitterBufferDelayMs?: number;
}
interface SessionMosState {
  readonly sessionId: string;
  readonly personaId: string;
  tier: NetworkPacingTier;
  candidateTier: NetworkPacingTier | null;
  candidateStreak: number;
  baselineSpeed: number | null;
  lastDirectBeaconMs: number;
}

const [MAX_BEACON_BYTES, DIRECT_BEACON_FRESH_MS, DEGRADE_STREAK, RECOVER_STREAK, MIN_FLEET] = [
  512, 30_000, 2, 3, 3,
];
const TIER_RANK: Readonly<Record<NetworkPacingTier, number>> = {
  nominal: 0,
  strained: 1,
  degraded: 2,
};
const TIER_SPEED_DELTA: Readonly<Record<NetworkPacingTier, number>> = {
  nominal: 0,
  strained: -0.04,
  degraded: -0.08,
};
const TIER_CUES: Readonly<Record<NetworkPacingTier, string | null>> = {
  nominal: null,
  strained:
    'Connection quality is slightly strained — keep phrasing clean and concise (12-20 words) so nothing clips.',
  degraded:
    'Connection has packet loss or high latency — speak in crisp, short sentences (10-16 words), articulate clearly, and avoid long lists.',
};
const statesBySessionId = new Map<string, SessionMosState>();

const boundedNum = (v: unknown, min: number, max: number): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : undefined;

function parseQualityBeacon(payload: Uint8Array): NetworkQualitySample | null {
  if (payload.byteLength === 0 || payload.byteLength > MAX_BEACON_BYTES) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(payload));
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  const rec = parsed as Record<string, unknown>;
  if (rec.type !== 'webrtc_quality') return null;
  const sample: NetworkQualitySample = {
    rttMs: boundedNum(rec.rttMs, 0, 5_000),
    jitterMs: boundedNum(rec.jitterMs, 0, 1_000),
    packetLossRate: boundedNum(rec.packetLossRate, 0, 1),
    concealmentRatio: boundedNum(rec.concealmentRatio, 0, 1),
    jitterBufferDelayMs: boundedNum(rec.jitterBufferDelayMs, 0, 2_000),
  };
  return Object.values(sample).some((v) => v !== undefined) ? sample : null;
}

function classifySampleTier(s: NetworkQualitySample): {
  readonly tier: NetworkPacingTier;
  readonly mos: number;
} {
  const { mos } = estimatePerceptualMos(s);
  if (
    mos < 3.4 ||
    (s.packetLossRate ?? 0) > 0.04 ||
    (s.rttMs ?? 0) > 350 ||
    (s.concealmentRatio ?? 0) > 0.08
  ) {
    return { tier: 'degraded', mos };
  }
  const strained =
    mos < 3.8 ||
    (s.packetLossRate ?? 0) > 0.02 ||
    (s.rttMs ?? 0) > 220 ||
    (s.concealmentRatio ?? 0) > 0.04;
  return { tier: strained ? 'strained' : 'nominal', mos };
}

function applyTierActuators(
  state: SessionMosState,
  nextTier: NetworkPacingTier,
  mos: number
): void {
  const prevTier = state.tier;
  state.tier = nextTier;
  setSessionNetworkPacingCue(state.sessionId, TIER_CUES[nextTier]);
  const carry = directorSessions.get(state.sessionId, state.personaId);
  if (prevTier === 'nominal' && nextTier !== 'nominal') state.baselineSpeed = carry.speed;
  const base = state.baselineSpeed ?? carry.speed;
  const speed =
    nextTier === 'nominal'
      ? base
      : Math.round(Math.max(0.85, Math.min(1.05, base + TIER_SPEED_DELTA[nextTier])) * 100) / 100;
  directorSessions.update(state.sessionId, state.personaId, { ...carry, speed });
  if (nextTier === 'nominal') state.baselineSpeed = null;
  log.info(
    { sessionId: state.sessionId, fromTier: prevTier, toTier: nextTier, mos, speed },
    'ADAPTIVE_MOS_PACING_CHANGED'
  );
}

function observeSample(state: SessionMosState, sample: NetworkQualitySample): void {
  const { tier: observed, mos } = classifySampleTier(sample);
  if (observed === state.tier) {
    state.candidateTier = null;
    state.candidateStreak = 0;
    return;
  }
  state.candidateStreak = state.candidateTier === observed ? state.candidateStreak + 1 : 1;
  state.candidateTier = observed;
  const required = TIER_RANK[observed] > TIER_RANK[state.tier] ? DEGRADE_STREAK : RECOVER_STREAK;
  if (state.candidateStreak >= required) {
    state.candidateTier = null;
    state.candidateStreak = 0;
    applyTierActuators(state, observed, mos);
  }
}

/** Install hysteresis-debounced perceptual MOS voice pacing on a live call. */
export function installAdaptiveMosPacing(
  input: LiveCallBehaviorsInput,
  env: Env = process.env
): (() => void) | null {
  if (!flagOn('ADAPTIVE_MOS_VOICE_PACING', env)) return null;
  const personaId =
    (input.session.userData as { personaId?: string } | undefined)?.personaId ?? 'ferni';
  const state: SessionMosState = {
    sessionId: input.sessionId,
    personaId,
    tier: 'nominal',
    candidateTier: null,
    candidateStreak: 0,
    baselineSpeed: null,
    lastDirectBeaconMs: 0,
  };
  statesBySessionId.set(input.sessionId, state);

  const onData = (payload: Uint8Array): void => {
    const sample = parseQualityBeacon(payload);
    if (!sample) return;
    state.lastDirectBeaconMs = Date.now();
    observeSample(state, sample);
  };
  const liveRoom = liveRoomFor(input.sessionId) as
    | {
        on?: (ev: string, fn: (p: Uint8Array) => void) => void;
        off?: (ev: string, fn: (p: Uint8Array) => void) => void;
      }
    | undefined;
  liveRoom?.on?.('dataReceived', onData);

  const onFinalTurn = (ev: unknown): void => {
    if ((ev as { isFinal?: unknown } | undefined)?.isFinal !== true) return;
    if (Date.now() - state.lastDirectBeaconMs < DIRECT_BEACON_FRESH_MS) return;
    const summary = getWebRtcQualitySummary();
    if (summary.sampleCount < MIN_FLEET || summary.avgEstimatedMos === null) return;
    observeSample(state, {
      rttMs: summary.p95RttMs ?? undefined,
      jitterMs: summary.p95JitterMs ?? undefined,
      packetLossRate: summary.avgPacketLossRate ?? undefined,
      concealmentRatio: summary.avgConcealmentRatio ?? undefined,
      jitterBufferDelayMs: summary.p95JitterBufferDelayMs ?? undefined,
    });
  };
  input.sessionWithEvents.on?.('user_input_transcribed', onFinalTurn);
  input.sessionEventHandlers.push({ event: 'user_input_transcribed', handler: onFinalTurn });

  const detach = (): void => {
    liveRoom?.off?.('dataReceived', onData);
    if (state.tier !== 'nominal' && state.baselineSpeed !== null) {
      const carry = directorSessions.get(state.sessionId, state.personaId);
      directorSessions.update(state.sessionId, state.personaId, {
        ...carry,
        speed: state.baselineSpeed,
      });
    }
    if (statesBySessionId.get(input.sessionId) === state) statesBySessionId.delete(input.sessionId);
    setSessionNetworkPacingCue(input.sessionId, null);
  };
  input.cleanupFunctions.push(detach);
  return detach;
}
