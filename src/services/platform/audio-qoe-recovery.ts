/**
 * Real-Time Audio QoE & Adaptive Bitrate/VAD Recovery Controller.
 *
 * Pure L2/L3 closed-loop controller fusing live perceptual audio quality
 * (UTMOS/MOS estimates) and WebRTC RTP transport telemetry (jitter, packet
 * loss, concealed-audio ratio, RTT) into deterministic speech-rate, VAD hold
 * window, turn-length, and voice-codec recovery directives.
 *
 * Zero vendor SDKs, zero network I/O, zero PII logging.
 *
 * @module services/platform/audio-qoe-recovery
 */

type AudioQoeTier = 'excellent' | 'good' | 'degraded' | 'critical';

export interface LiveAudioQoeSnapshot {
  readonly callId: string;
  /** Perceptual Mean Opinion Score (UTMOS/NISQA) in [1.0, 5.0]. */
  readonly utmosScore: number;
  /** WebRTC RTP jitter in milliseconds. */
  readonly rtpJitterMs: number;
  /** Packet loss percentage in [0, 100]. */
  readonly packetLossPct: number;
  /** Fraction of audio frames synthesized by PLC concealment in [0, 1]. */
  readonly concealedAudioRatio: number;
  /** Glass-to-glass or WebRTC round-trip time in milliseconds. */
  readonly roundTripTimeMs: number;
  /** Number of consecutive turns already observed below target QoE. */
  readonly consecutiveDegradedTurns: number;
}

export interface AudioQoePolicy {
  readonly minHealthyMos: number;
  readonly criticalMos: number;
  readonly maxHealthyJitterMs: number;
  readonly maxHealthyPacketLossPct: number;
  readonly criticalPacketLossPct: number;
  readonly maxHealthyConcealedRatio: number;
  readonly maxHealthyRttMs: number;
  readonly checkInTriggerConsecutiveTurns: number;
}

export interface AudioQoeRecoveryDirective {
  readonly callId: string;
  readonly healthScore: number;
  readonly tier: AudioQoeTier;
  readonly targetSpeechRate: number;
  readonly vadHoldWindowMs: number;
  readonly maxUtteranceWords: number;
  readonly useCompactVoiceCodec: boolean;
  readonly fallbackToStandardTts: boolean;
  readonly shouldEmitCheckInPrompt: boolean;
  readonly reasonCodes: readonly string[];
}

export const DEFAULT_AUDIO_QOE_POLICY: AudioQoePolicy = {
  minHealthyMos: 3.6,
  criticalMos: 2.8,
  maxHealthyJitterMs: 35,
  maxHealthyPacketLossPct: 2.0,
  criticalPacketLossPct: 6.0,
  maxHealthyConcealedRatio: 0.08,
  maxHealthyRttMs: 250,
  checkInTriggerConsecutiveTurns: 2,
};

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function collectDegradationReasons(
  snapshot: LiveAudioQoeSnapshot,
  policy: AudioQoePolicy
): string[] {
  const reasons: string[] = [];
  if (snapshot.utmosScore < policy.criticalMos) reasons.push('CRITICAL_LOW_MOS');
  else if (snapshot.utmosScore < policy.minHealthyMos) reasons.push('LOW_PERCEPTUAL_MOS');

  if (snapshot.packetLossPct >= policy.criticalPacketLossPct) reasons.push('CRITICAL_PACKET_LOSS');
  else if (snapshot.packetLossPct > policy.maxHealthyPacketLossPct)
    reasons.push('HIGH_PACKET_LOSS');

  if (snapshot.rtpJitterMs > policy.maxHealthyJitterMs) reasons.push('HIGH_RTP_JITTER');
  if (snapshot.concealedAudioRatio > policy.maxHealthyConcealedRatio) {
    reasons.push('HIGH_PLC_CONCEALMENT');
  }
  if (snapshot.roundTripTimeMs > policy.maxHealthyRttMs) reasons.push('HIGH_WEBRTC_RTT');
  return reasons;
}

function computeHealthScore(snapshot: LiveAudioQoeSnapshot): number {
  const mosNormalized = clamp((snapshot.utmosScore - 1) / 4, 0, 1);
  const jitterPenalty = clamp(snapshot.rtpJitterMs / 150, 0, 1) * 20;
  const lossPenalty = clamp(snapshot.packetLossPct / 10, 0, 1) * 35;
  const concealmentPenalty = clamp(snapshot.concealedAudioRatio / 0.3, 0, 1) * 20;
  const rttPenalty = clamp(Math.max(0, snapshot.roundTripTimeMs - 100) / 600, 0, 1) * 10;
  const raw = mosNormalized * 100 - jitterPenalty - lossPenalty - concealmentPenalty - rttPenalty;
  return round2(clamp(raw, 0, 100));
}

function classifyTier(
  healthScore: number,
  snapshot: LiveAudioQoeSnapshot,
  policy: AudioQoePolicy
): AudioQoeTier {
  if (
    healthScore < 40 ||
    snapshot.utmosScore < policy.criticalMos ||
    snapshot.packetLossPct >= policy.criticalPacketLossPct
  ) {
    return 'critical';
  }
  if (healthScore < 65 || snapshot.utmosScore < policy.minHealthyMos) {
    return 'degraded';
  }
  if (healthScore < 82) {
    return 'good';
  }
  return 'excellent';
}

/**
 * Evaluates live WebRTC + perceptual audio telemetry and returns deterministic
 * speech-rate, VAD hold-window, and fallback-codec recovery directives.
 */
export function evaluateAudioQoeRecovery(
  snapshot: LiveAudioQoeSnapshot,
  policy: AudioQoePolicy = DEFAULT_AUDIO_QOE_POLICY
): AudioQoeRecoveryDirective {
  const healthScore = computeHealthScore(snapshot);
  const tier = classifyTier(healthScore, snapshot, policy);
  const reasonCodes = collectDegradationReasons(snapshot, policy);

  if (tier === 'critical') {
    return {
      callId: snapshot.callId,
      healthScore,
      tier,
      targetSpeechRate: 0.88,
      vadHoldWindowMs: 600,
      maxUtteranceWords: 18,
      useCompactVoiceCodec: true,
      fallbackToStandardTts: true,
      shouldEmitCheckInPrompt:
        snapshot.consecutiveDegradedTurns >= policy.checkInTriggerConsecutiveTurns,
      reasonCodes,
    };
  }

  if (tier === 'degraded') {
    return {
      callId: snapshot.callId,
      healthScore,
      tier,
      targetSpeechRate: 0.94,
      vadHoldWindowMs: 460,
      maxUtteranceWords: 28,
      useCompactVoiceCodec: true,
      fallbackToStandardTts: false,
      shouldEmitCheckInPrompt:
        snapshot.consecutiveDegradedTurns >= policy.checkInTriggerConsecutiveTurns + 1,
      reasonCodes,
    };
  }

  return {
    callId: snapshot.callId,
    healthScore,
    tier,
    targetSpeechRate: 1.0,
    vadHoldWindowMs: tier === 'excellent' ? 300 : 340,
    maxUtteranceWords: 55,
    useCompactVoiceCodec: false,
    fallbackToStandardTts: false,
    shouldEmitCheckInPrompt: false,
    reasonCodes,
  };
}
