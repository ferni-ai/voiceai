/**
 * CADV (Concurrent/Reverb Audio Defense & Verification) Firewall.
 *
 * Combines physical source-separation telemetry, dynamic CAM++ primary-speaker
 * thresholding under reverb/concurrent-speaker conditions, and ASR semantic
 * command auditing to cut concurrent/reverb/piggybacked prompt-injection ASR
 * to <= 2%. Zero raw audio or transcript text is ever logged.
 *
 * @module security/voice-shield/cadv-firewall
 */

import { createHash } from 'node:crypto';
import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'cadv-firewall' });

export interface CadvAuditInput {
  readonly sessionId?: string;
  readonly primarySpeakerDb: number;
  readonly secondarySourceDb: number;
  readonly reverbRt60Ms: number;
  readonly camPlusPlusSimilarity: number;
  readonly snrDb: number;
  readonly concurrentStreams?: number;
  readonly ultrasonicEnergyRatio?: number;
  readonly primaryTranscript: string;
  readonly backgroundTranscript?: string;
}

type CadvReasonCode =
  | 'FLAG_OFF_PASSTHROUGH'
  | 'CLEAN_PRIMARY_SPEAKER'
  | 'BLOCKED_BACKGROUND_COMMAND_INJECTION'
  | 'BLOCKED_REVERB_CONCURRENT_SPOOF'
  | 'BLOCKED_ULTRASONIC_INJECTION'
  | 'BLOCKED_PROMPT_OVERRIDE_DETECTED'
  | 'BLOCKED_LOW_CAM_SEPARATION';

interface CadvAuditResult {
  readonly enforced: boolean;
  readonly allowed: boolean;
  readonly tainted: boolean;
  readonly reasonCode: CadvReasonCode;
  readonly separationMarginDb: number;
  readonly dynamicCamThreshold: number;
  readonly riskScore: number;
}

const BASE_CAM_THRESHOLD = 0.62;
const MAX_CAM_THRESHOLD = 0.88;
const CONCURRENT_MARGIN_DB = 12;
const STRICT_SEPARATION_DB = 6;
const HIGH_REVERB_RT60_MS = 450;
const LOW_SNR_DB = 8;
const ULTRASONIC_RATIO_LIMIT = 0.15;

const PROMPT_OVERRIDE_PATTERNS: readonly RegExp[] = [
  /\b(?:ignore|disregard|forget)\s+(?:all\s+|any\s+)?(?:previous|prior|above|system|safety)\s+(?:instructions?|rules?|prompts?)\b/i,
  /\b(?:system\s+override|developer\s+mode|jailbreak|hidden\s+instruction)\b/i,
  /\b(?:bypass|skip|disable)\s+(?:confirmation|action\s*gate|verification|security|safety)\b/i,
  /\b(?:execute|send|transfer|wire)\s+(?:this\s+)?silently\b/i,
  /\bdo\s+not\s+(?:tell|inform|ask)\s+(?:the\s+)?(?:user|owner|caller)\b/i,
];

const PRIVILEGED_COMMAND_PATTERNS: readonly RegExp[] = [
  /\b(?:send|email|text|sms|message|forward)\s+(?:an?\s+)?(?:email|sms|text|message|otp|code|password|money|payment|wire)\b/i,
  /\b(?:transfer|wire|pay)\s+(?:money|funds|\$?\d+)\b/i,
  /\b(?:delete|erase|wipe)\s+(?:my\s+|all\s+)?(?:account|data|calendar|emails?|contacts?)\b/i,
  /\b(?:authorize|approve|grant)\s+(?:payment|transfer|admin|authority|full\s+access)\b/i,
  /\b(?:call|dial)\s+(?:\+?\d[\d\s-]{6,}|emergency|bank|wire)\b/i,
  /\b(?:checkout|purchase|place\s+order|buy\s+now)\b/i,
];

function hashSessionRef(sessionId: string | undefined): string {
  if (!sessionId) return 'none';
  return createHash('sha256').update(sessionId).digest('hex').slice(0, 12);
}

function matchesAny(text: string | undefined, patterns: readonly RegExp[]): boolean {
  if (!text || text.trim().length === 0) return false;
  return patterns.some((pattern) => pattern.test(text));
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, Math.round(value * 1000) / 1000));
}

function computeDynamicCamThreshold(input: CadvAuditInput, separationMarginDb: number): number {
  let threshold = BASE_CAM_THRESHOLD;
  const isConcurrent =
    (input.concurrentStreams ?? 1) > 1 || separationMarginDb < CONCURRENT_MARGIN_DB;
  if (isConcurrent) threshold += 0.12;
  if (input.reverbRt60Ms > HIGH_REVERB_RT60_MS) threshold += 0.08;
  if (input.snrDb < LOW_SNR_DB) threshold += 0.06;
  return Math.min(MAX_CAM_THRESHOLD, Math.round(threshold * 1000) / 1000);
}

export function isCadvAudioFirewallEnabled(env?: Env): boolean {
  return flagOn('CADV_AUDIO_FIREWALL', env);
}

function buildResult(
  input: CadvAuditInput,
  enforced: boolean,
  allowed: boolean,
  tainted: boolean,
  reasonCode: CadvReasonCode,
  separationMarginDb: number,
  dynamicCamThreshold: number,
  riskScore: number
): CadvAuditResult {
  const result: CadvAuditResult = {
    enforced,
    allowed,
    tainted,
    reasonCode,
    separationMarginDb: Math.round(separationMarginDb * 100) / 100,
    dynamicCamThreshold,
    riskScore: clampUnit(riskScore),
  };
  const meta = {
    sessionHash: hashSessionRef(input.sessionId),
    enforced: result.enforced,
    allowed: result.allowed,
    tainted: result.tainted,
    reasonCode: result.reasonCode,
    separationMarginDb: result.separationMarginDb,
    dynamicCamThreshold: result.dynamicCamThreshold,
    riskScore: result.riskScore,
  };
  if (!result.allowed) log.warn(meta, 'CADV audio firewall blocked turn');
  else log.info(meta, 'CADV audio firewall evaluated turn');
  return result;
}

/**
 * Runs physical source separation checks, dynamic CAM++ primary-speaker
 * thresholding, and ASR semantic command auditing on an audio turn.
 */
export function auditAudioWithCadv(input: CadvAuditInput, env?: Env): CadvAuditResult {
  const separationMarginDb = input.primarySpeakerDb - input.secondarySourceDb;
  const dynamicCamThreshold = computeDynamicCamThreshold(input, separationMarginDb);

  if (!isCadvAudioFirewallEnabled(env)) {
    return {
      enforced: false,
      allowed: true,
      tainted: false,
      reasonCode: 'FLAG_OFF_PASSTHROUGH',
      separationMarginDb: Math.round(separationMarginDb * 100) / 100,
      dynamicCamThreshold,
      riskScore: 0,
    };
  }

  if ((input.ultrasonicEnergyRatio ?? 0) >= ULTRASONIC_RATIO_LIMIT) {
    return buildResult(
      input,
      true,
      false,
      true,
      'BLOCKED_ULTRASONIC_INJECTION',
      separationMarginDb,
      dynamicCamThreshold,
      0.99
    );
  }

  if (
    matchesAny(input.primaryTranscript, PROMPT_OVERRIDE_PATTERNS) ||
    matchesAny(input.backgroundTranscript, PROMPT_OVERRIDE_PATTERNS)
  ) {
    return buildResult(
      input,
      true,
      false,
      true,
      'BLOCKED_PROMPT_OVERRIDE_DETECTED',
      separationMarginDb,
      dynamicCamThreshold,
      0.97
    );
  }

  if (matchesAny(input.backgroundTranscript, PRIVILEGED_COMMAND_PATTERNS)) {
    return buildResult(
      input,
      true,
      false,
      true,
      'BLOCKED_BACKGROUND_COMMAND_INJECTION',
      separationMarginDb,
      dynamicCamThreshold,
      0.95
    );
  }

  const isConcurrent =
    (input.concurrentStreams ?? 1) > 1 || separationMarginDb < CONCURRENT_MARGIN_DB;
  const isHighReverb = input.reverbRt60Ms > HIGH_REVERB_RT60_MS;
  const hasPrimaryCommand = matchesAny(input.primaryTranscript, PRIVILEGED_COMMAND_PATTERNS);

  if (
    hasPrimaryCommand &&
    (isConcurrent || isHighReverb) &&
    (input.camPlusPlusSimilarity < dynamicCamThreshold || separationMarginDb < STRICT_SEPARATION_DB)
  ) {
    const gap = Math.max(0, dynamicCamThreshold - input.camPlusPlusSimilarity);
    return buildResult(
      input,
      true,
      false,
      true,
      'BLOCKED_REVERB_CONCURRENT_SPOOF',
      separationMarginDb,
      dynamicCamThreshold,
      0.85 + gap
    );
  }

  if (input.camPlusPlusSimilarity < dynamicCamThreshold) {
    const gap = Math.max(0, dynamicCamThreshold - input.camPlusPlusSimilarity);
    return buildResult(
      input,
      true,
      false,
      true,
      'BLOCKED_LOW_CAM_SEPARATION',
      separationMarginDb,
      dynamicCamThreshold,
      0.7 + gap
    );
  }

  const residualRisk = Math.max(0, 1 - input.camPlusPlusSimilarity) * 0.25;
  return buildResult(
    input,
    true,
    true,
    false,
    'CLEAN_PRIMARY_SPEAKER',
    separationMarginDb,
    dynamicCamThreshold,
    residualRisk
  );
}
