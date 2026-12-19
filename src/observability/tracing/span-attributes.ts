/**
 * Compile-time and runtime strict PII allowlist sanitizer for voice tracing span attributes.
 */
export const VOICE_SPAN_KINDS = [
  'client_mic_release',
  'livekit_ingest',
  'call_launch',
  'rust_dsp_pre_stt',
  'vad_eot',
  'stt_final',
  'llm_ttft',
  'tool_dispatch',
  'tool_speculative_prefetch',
  'memory_retrieval',
  'tts_ttfb',
  'rust_dsp_post_tts',
  'livekit_wire_push',
  'client_first_audio_play',
] as const;

const TOOL_AUTONOMY_TIERS = [
  'T0_READ_ONLY',
  'T1_REVERSIBLE_LOCAL',
  'T2_EXTERNAL_COMM_OR_WRITE',
  'T3_IRREVERSIBLE_OR_FINANCIAL',
] as const;

const PLATFORMS = ['web', 'ios', 'phone', 'server', 'canary', 'unknown'] as const;
const STATUSES = ['ok', 'error', 'timeout', 'cancelled'] as const;
const ERROR_CODES = [
  'none',
  'timeout',
  'network',
  'auth',
  'rate_limited',
  'provider_5xx',
  'invalid_payload',
  'backpressure_drop',
  'internal',
] as const;
const SAMPLED_REASONS = ['baseline', 'error', 'slow_turn', 'canary', 'forced', 'none'] as const;
const PERSONAS = [
  'ferni',
  'peter-john',
  'alex-chen',
  'maya-santos',
  'jordan-taylor',
  'nayan-patel',
  'joel-dickson',
  'john-bogle',
  'seth',
  'unknown',
] as const;

export type VoiceSpanKind = (typeof VOICE_SPAN_KINDS)[number];
type VoiceSpanPlatform = (typeof PLATFORMS)[number];
export type VoiceSpanStatus = (typeof STATUSES)[number];
type VoiceSpanErrorCode = (typeof ERROR_CODES)[number];
export type VoiceSpanSampledReason = (typeof SAMPLED_REASONS)[number];
type VoiceSpanPersona = (typeof PERSONAS)[number];
export type VoiceSpanToolAutonomyTier = (typeof TOOL_AUTONOMY_TIERS)[number];

export interface VoiceSpanAttributes {
  readonly stage?: VoiceSpanKind;
  readonly platform?: VoiceSpanPlatform;
  readonly persona?: VoiceSpanPersona;
  readonly model?: string;
  readonly status?: VoiceSpanStatus;
  readonly errorCode?: VoiceSpanErrorCode;
  readonly sampledReason?: VoiceSpanSampledReason;
  readonly userHash?: string;
  readonly sessionHash?: string;
  readonly turnSeq?: number;
  readonly durationMs?: number;
  readonly audioFrameCount?: number;
  readonly tokenCount?: number;
  readonly cachedTokenCount?: number;
  readonly kvCacheHitRatio?: number;
  readonly audioMosScore?: number;
  readonly rtpPacketLossPct?: number;
  readonly rtpJitterMs?: number;
  readonly toolAutonomyTier?: VoiceSpanToolAutonomyTier;
  readonly retryCount?: number;
  readonly jitterBufferMs?: number;
  readonly underrunCount?: number;
  readonly queueDepth?: number;
  readonly byteCount?: number;
  readonly isCanary?: boolean;
  readonly isPreemptive?: boolean;
  readonly isInterrupted?: boolean;
  readonly durationClamped?: boolean;
  readonly fromCache?: boolean;
  readonly isSpeculative?: boolean;
}

const STAGE_SET: ReadonlySet<string> = new Set(VOICE_SPAN_KINDS);
const PLATFORM_SET: ReadonlySet<string> = new Set(PLATFORMS);
const STATUS_SET: ReadonlySet<string> = new Set(STATUSES);
const ERROR_CODE_SET: ReadonlySet<string> = new Set(ERROR_CODES);
const SAMPLED_REASON_SET: ReadonlySet<string> = new Set(SAMPLED_REASONS);
const PERSONA_SET: ReadonlySet<string> = new Set(PERSONAS);
const TOOL_AUTONOMY_TIER_SET: ReadonlySet<string> = new Set(TOOL_AUTONOMY_TIERS);
const MODEL_PATTERN =
  /^(?:default|unknown|gemini-\d+(?:\.\d+)?-(?:flash-lite|flash|pro)|claude-(?:haiku|sonnet|opus)(?:-\d+(?:[.-]\d+)?)?|gpt-\d+(?:\.\d+)?(?:-mini)?|cartesia-sonic(?:-\d+)?|ink-\d+)$/;
const HASH_HEX_PATTERN = /^[0-9a-f]{32,64}$/;
const NUMERIC_KEYS = new Set([
  'turnSeq',
  'durationMs',
  'audioFrameCount',
  'tokenCount',
  'cachedTokenCount',
  'retryCount',
  'jitterBufferMs',
  'underrunCount',
  'queueDepth',
  'byteCount',
]);
const BOUNDED_NUMERIC_VALIDATORS: Readonly<Record<string, (val: number) => boolean>> = {
  kvCacheHitRatio: (v) => v >= 0 && v <= 1,
  audioMosScore: (v) => v >= 1 && v <= 5,
  rtpPacketLossPct: (v) => v >= 0 && v <= 100,
  rtpJitterMs: (v) => v >= 0,
};
const BOOLEAN_KEYS = new Set([
  'isCanary',
  'isPreemptive',
  'isInterrupted',
  'durationClamped',
  'fromCache',
  'isSpeculative',
]);
const ENUM_VALIDATORS: Readonly<Record<string, (val: string) => boolean>> = {
  stage: (v) => STAGE_SET.has(v),
  platform: (v) => PLATFORM_SET.has(v),
  persona: (v) => PERSONA_SET.has(v),
  model: (v) => MODEL_PATTERN.test(v),
  status: (v) => STATUS_SET.has(v),
  errorCode: (v) => ERROR_CODE_SET.has(v),
  sampledReason: (v) => SAMPLED_REASON_SET.has(v),
  userHash: (v) => HASH_HEX_PATTERN.test(v),
  sessionHash: (v) => HASH_HEX_PATTERN.test(v),
  toolAutonomyTier: (v) => TOOL_AUTONOMY_TIER_SET.has(v),
};

export function isValidSpanStatus(status: string | undefined): status is VoiceSpanStatus {
  return status !== undefined && STATUS_SET.has(status);
}

function isAllowedAttributeValue(key: string, value: unknown): value is string | number | boolean {
  if (NUMERIC_KEYS.has(key)) return typeof value === 'number' && Number.isFinite(value);
  if (Object.hasOwn(BOUNDED_NUMERIC_VALIDATORS, key)) {
    return (
      typeof value === 'number' && Number.isFinite(value) && BOUNDED_NUMERIC_VALIDATORS[key](value)
    );
  }
  if (BOOLEAN_KEYS.has(key)) return typeof value === 'boolean';
  const validator = Object.hasOwn(ENUM_VALIDATORS, key) ? ENUM_VALIDATORS[key] : undefined;
  return validator !== undefined && typeof value === 'string' && validator(value);
}

export function sanitizeSpanAttributes(raw: Readonly<Record<string, unknown>> | undefined): {
  readonly attributes: Readonly<VoiceSpanAttributes>;
  readonly rejectedCount: number;
} {
  if (!raw) return { attributes: {}, rejectedCount: 0 };
  const clean: Record<string, string | number | boolean> = {};
  let rejectedCount = 0;
  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined) continue;
    if (isAllowedAttributeValue(key, value)) clean[key] = value;
    else rejectedCount += 1;
  }
  return { attributes: clean as VoiceSpanAttributes, rejectedCount };
}
