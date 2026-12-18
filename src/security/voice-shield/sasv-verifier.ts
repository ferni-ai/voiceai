/**
 * Continuous SASV (Spoofing-Aware Speaker Verification) Verifier.
 *
 * Fuses ECAPA-TDNN speaker similarity and SSL-AASIST anti-spoofing liveness
 * scores inside UnifiedActionGate when SASV_ACTION_GATE=on to gate T1-T3
 * actions (<= 1.5% EER) with noisy-line iOS FaceID/passkey fallback and strict
 * voiceprint enclave isolation (zero raw audio logged or persisted).
 *
 * @module security/voice-shield/sasv-verifier
 */

import { createHash } from 'node:crypto';
import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'sasv-verifier' });

export type SasvTier =
  | 'T0_READ_ONLY'
  | 'T1_REVERSIBLE_LOCAL'
  | 'T2_EXTERNAL_COMM_OR_WRITE'
  | 'T3_IRREVERSIBLE_OR_FINANCIAL';

interface SasvFallbackAuth {
  readonly method: 'faceid' | 'passkey';
  readonly verified: boolean;
  readonly verifiedAtMs: number;
}

export interface SasvTelemetry {
  readonly enclaveTemplateId: string;
  readonly speakerScore: number;
  readonly bonafideScore: number;
  readonly snrDb: number;
  readonly capturedAtMs: number;
  readonly fallbackAuth?: SasvFallbackAuth;
}

type SasvReasonCode =
  | 'FLAG_OFF_PASSTHROUGH'
  | 'ALLOWED_T0_EXEMPT'
  | 'ALLOWED_SASV_VERIFIED'
  | 'ALLOWED_FALLBACK_AUTH'
  | 'BLOCKED_SASV_MISSING_TELEMETRY'
  | 'BLOCKED_SASV_RAW_AUDIO_FORBIDDEN'
  | 'BLOCKED_SASV_STALE_SAMPLE'
  | 'BLOCKED_SASV_SPOOF_DETECTED'
  | 'BLOCKED_SASV_SPEAKER_MISMATCH'
  | 'BLOCKED_SASV_NEEDS_PASSKEY_OR_FACEID';

interface SasvVerificationResult {
  readonly enforced: boolean;
  readonly allowed: boolean;
  readonly spoofDetected: boolean;
  readonly usedFallback: boolean;
  readonly jointScore: number;
  readonly reasonCode: SasvReasonCode;
}

interface TierSasvThreshold {
  readonly minSpeaker: number;
  readonly minBonafide: number;
  readonly minJoint: number;
  readonly maxAgeMs: number;
}

const SPOOF_HARD_FLOOR = 0.45;
const NOISY_LINE_SNR_DB = 8;
const FALLBACK_MAX_AGE_MS = 120_000;
const CLOCK_SKEW_MS = 5_000;

const TIER_THRESHOLDS: Readonly<Record<Exclude<SasvTier, 'T0_READ_ONLY'>, TierSasvThreshold>> = {
  T1_REVERSIBLE_LOCAL: { minSpeaker: 0.55, minBonafide: 0.55, minJoint: 0.6, maxAgeMs: 60_000 },
  T2_EXTERNAL_COMM_OR_WRITE: {
    minSpeaker: 0.68,
    minBonafide: 0.68,
    minJoint: 0.72,
    maxAgeMs: 30_000,
  },
  T3_IRREVERSIBLE_OR_FINANCIAL: {
    minSpeaker: 0.75,
    minBonafide: 0.75,
    minJoint: 0.78,
    maxAgeMs: 15_000,
  },
};

const FORBIDDEN_RAW_AUDIO_KEYS = new Set([
  'rawAudio',
  'rawAudioBytes',
  'pcm',
  'pcmBuffer',
  'audioBuffer',
  'wavBytes',
]);

function hasForbiddenRawAudio(telemetry: SasvTelemetry): boolean {
  return Object.keys(telemetry).some((key) => FORBIDDEN_RAW_AUDIO_KEYS.has(key));
}

function clampUnit(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

function computeJointSasvScore(speakerScore: number, bonafideScore: number): number {
  const s = clampUnit(speakerScore);
  const b = clampUnit(bonafideScore);
  if (s <= 0 || b <= 0) return 0;
  return Math.round(((2 * s * b) / (s + b)) * 10_000) / 10_000;
}

function templateHashPrefix(enclaveTemplateId: string | undefined): string {
  if (!enclaveTemplateId) return 'none';
  return createHash('sha256').update(enclaveTemplateId).digest('hex').slice(0, 12);
}

function scoreBand(score: number): string {
  if (score >= 0.85) return 'high';
  if (score >= 0.65) return 'medium';
  if (score >= 0.45) return 'low';
  return 'critical';
}

function emitAndReturn(
  tier: SasvTier,
  templateId: string | undefined,
  result: SasvVerificationResult
): SasvVerificationResult {
  const meta = {
    tier,
    templateHash: templateHashPrefix(templateId),
    enforced: result.enforced,
    allowed: result.allowed,
    spoofDetected: result.spoofDetected,
    usedFallback: result.usedFallback,
    jointBand: scoreBand(result.jointScore),
    reasonCode: result.reasonCode,
  };
  if (!result.allowed) log.warn(meta, 'SASV verification denied action');
  else log.info(meta, 'SASV verification allowed action');
  return result;
}

function canUseNoisyFallback(
  tier: Exclude<SasvTier, 'T0_READ_ONLY'>,
  fallback: SasvFallbackAuth | undefined,
  nowMs: number
): boolean {
  if (!fallback || fallback.verified !== true) return false;
  if (fallback.verifiedAtMs > nowMs + CLOCK_SKEW_MS) return false;
  if (nowMs - fallback.verifiedAtMs > FALLBACK_MAX_AGE_MS) return false;
  if (tier === 'T3_IRREVERSIBLE_OR_FINANCIAL') return fallback.method === 'passkey';
  return fallback.method === 'faceid' || fallback.method === 'passkey';
}

export function isSasvActionGateEnabled(env?: Env): boolean {
  return flagOn('SASV_ACTION_GATE', env);
}

function denyResult(
  tier: SasvTier,
  templateId: string | undefined,
  reasonCode: SasvReasonCode,
  jointScore = 0,
  spoofDetected = false
): SasvVerificationResult {
  return emitAndReturn(tier, templateId, {
    enforced: true,
    allowed: false,
    spoofDetected,
    usedFallback: false,
    jointScore,
    reasonCode,
  });
}

/**
 * Verifies continuous ECAPA-TDNN + SSL-AASIST telemetry for an ActionGate tier.
 * Fail-closed whenever SASV_ACTION_GATE=on and tier is T1-T3.
 */
export function verifyContinuousSasv(
  tier: SasvTier,
  telemetry: SasvTelemetry | undefined,
  nowMs: number,
  env?: Env
): SasvVerificationResult {
  if (!isSasvActionGateEnabled(env)) {
    return {
      enforced: false,
      allowed: true,
      spoofDetected: false,
      usedFallback: false,
      jointScore: 0,
      reasonCode: 'FLAG_OFF_PASSTHROUGH',
    };
  }
  if (tier === 'T0_READ_ONLY') {
    return emitAndReturn(tier, telemetry?.enclaveTemplateId, {
      enforced: true,
      allowed: true,
      spoofDetected: false,
      usedFallback: false,
      jointScore: 1,
      reasonCode: 'ALLOWED_T0_EXEMPT',
    });
  }
  if (!telemetry || telemetry.enclaveTemplateId.trim().length === 0) {
    return denyResult(tier, undefined, 'BLOCKED_SASV_MISSING_TELEMETRY');
  }
  if (hasForbiddenRawAudio(telemetry)) {
    return denyResult(tier, telemetry.enclaveTemplateId, 'BLOCKED_SASV_RAW_AUDIO_FORBIDDEN');
  }

  const speaker = clampUnit(telemetry.speakerScore);
  const bonafide = clampUnit(telemetry.bonafideScore);
  const jointScore = computeJointSasvScore(speaker, bonafide);
  const threshold = TIER_THRESHOLDS[tier];

  if (bonafide < SPOOF_HARD_FLOOR) {
    return denyResult(
      tier,
      telemetry.enclaveTemplateId,
      'BLOCKED_SASV_SPOOF_DETECTED',
      jointScore,
      true
    );
  }
  if (
    nowMs - telemetry.capturedAtMs > threshold.maxAgeMs ||
    telemetry.capturedAtMs > nowMs + CLOCK_SKEW_MS
  ) {
    return denyResult(tier, telemetry.enclaveTemplateId, 'BLOCKED_SASV_STALE_SAMPLE', jointScore);
  }

  if (
    speaker >= threshold.minSpeaker &&
    bonafide >= threshold.minBonafide &&
    jointScore >= threshold.minJoint
  ) {
    return emitAndReturn(tier, telemetry.enclaveTemplateId, {
      enforced: true,
      allowed: true,
      spoofDetected: false,
      usedFallback: false,
      jointScore,
      reasonCode: 'ALLOWED_SASV_VERIFIED',
    });
  }

  if (telemetry.snrDb < NOISY_LINE_SNR_DB) {
    if (canUseNoisyFallback(tier, telemetry.fallbackAuth, nowMs)) {
      return emitAndReturn(tier, telemetry.enclaveTemplateId, {
        enforced: true,
        allowed: true,
        spoofDetected: false,
        usedFallback: true,
        jointScore,
        reasonCode: 'ALLOWED_FALLBACK_AUTH',
      });
    }
    return denyResult(
      tier,
      telemetry.enclaveTemplateId,
      'BLOCKED_SASV_NEEDS_PASSKEY_OR_FACEID',
      jointScore
    );
  }

  const isSpoofBorderline = bonafide < threshold.minBonafide && speaker >= threshold.minSpeaker;
  return denyResult(
    tier,
    telemetry.enclaveTemplateId,
    isSpoofBorderline ? 'BLOCKED_SASV_SPOOF_DETECTED' : 'BLOCKED_SASV_SPEAKER_MISMATCH',
    jointScore,
    isSpoofBorderline
  );
}
