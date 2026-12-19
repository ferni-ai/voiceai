/**
 * End-to-End Voice Turn Trace Context & SLO Attribution Engine.
 *
 * Pure L2/L3 distributed tracing & glass-to-glass latency attribution engine:
 * validates/propagates W3C `traceparent` headers across Browser WebRTC →
 * Cloud Run → LiveKit → STT → Prompt/Cache → LLM TTFT → Tool → TTS TTFB,
 * computes stage shares, detects budget overruns, and attributes the primary
 * latency bottleneck per turn.
 *
 * Zero vendor SDKs, zero network I/O, zero PII logging.
 *
 * @module services/platform/voice-trace-slo-attributor
 */

type VoicePipelineStage =
  | 'webrtc_ingress'
  | 'stt_finalization'
  | 'prompt_and_cache'
  | 'llm_ttft'
  | 'tool_execution'
  | 'tts_ttfb';

type TurnSloStatus = 'within_slo' | 'budget_warning' | 'slo_breached';

export interface VoiceTurnStageLatencies {
  readonly webrtcIngressMs: number;
  readonly sttFinalizationMs: number;
  readonly promptAndCacheMs: number;
  readonly llmTtftMs: number;
  readonly toolExecutionMs: number;
  readonly ttsTtfbMs: number;
}

export interface VoiceTurnTraceInput {
  readonly callId: string;
  readonly turnIndex: number;
  readonly incomingTraceparent?: string | null;
  readonly latencies: VoiceTurnStageLatencies;
  readonly promptCacheHitRatio: number;
}

export interface VoiceTurnSloBudget {
  readonly targetGlassToGlassMs: number;
  readonly warningRatio: number;
  readonly stageBudgetsMs: Record<VoicePipelineStage, number>;
}

interface StageAttribution {
  readonly stage: VoicePipelineStage;
  readonly durationMs: number;
  readonly budgetMs: number;
  readonly sharePct: number;
  readonly overrunMs: number;
}

export interface VoiceTurnAttributionReport {
  readonly callId: string;
  readonly turnIndex: number;
  readonly traceId: string;
  readonly parentSpanId: string;
  readonly traceparentValid: boolean;
  readonly totalGlassToGlassMs: number;
  readonly sloStatus: TurnSloStatus;
  readonly sloOverrunMs: number;
  readonly primaryBottleneck: VoicePipelineStage;
  readonly stages: readonly StageAttribution[];
  readonly remediationHints: readonly string[];
}

export const DEFAULT_VOICE_TURN_SLO_BUDGET: VoiceTurnSloBudget = {
  targetGlassToGlassMs: 450,
  warningRatio: 0.85,
  stageBudgetsMs: {
    webrtc_ingress: 50,
    stt_finalization: 95,
    prompt_and_cache: 45,
    llm_ttft: 140,
    tool_execution: 50,
    tts_ttfb: 70,
  },
};

const TRACEPARENT_REGEX = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;
const ZERO_TRACE = '00000000000000000000000000000000';
const ZERO_SPAN = '0000000000000000';

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function clampMs(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return round2(value);
}

function deterministicHex(seed: string, length: number): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x1000193;
  let out = '';
  let step = 0;
  while (out.length < length) {
    const input = `${seed}:${step++}`;
    for (let i = 0; i < input.length; i++) {
      h1 = Math.imul(h1 ^ input.charCodeAt(i), 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ (input.charCodeAt(i) + step), 0x85ebca6b) >>> 0;
    }
    out += h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
  }
  return out.slice(0, length);
}

function resolveTraceContext(input: VoiceTurnTraceInput): {
  traceId: string;
  parentSpanId: string;
  traceparentValid: boolean;
} {
  const raw = input.incomingTraceparent?.trim() ?? '';
  const match = TRACEPARENT_REGEX.exec(raw);
  if (match && match[1] !== ZERO_TRACE && match[2] !== ZERO_SPAN) {
    return { traceId: match[1], parentSpanId: match[2], traceparentValid: true };
  }
  const seed = `${input.callId}:${input.turnIndex}`;
  return {
    traceId: deterministicHex(`trace:${seed}`, 32),
    parentSpanId: deterministicHex(`span:${seed}`, 16),
    traceparentValid: false,
  };
}

function buildRemediationHints(
  stages: readonly StageAttribution[],
  promptCacheHitRatio: number
): string[] {
  const hints: string[] = [];
  for (const s of stages) {
    if (s.overrunMs <= 0) continue;
    if (s.stage === 'prompt_and_cache' && promptCacheHitRatio < 0.85) {
      hints.push('STABILIZE_KV_CACHE_PREFIX');
    } else if (s.stage === 'llm_ttft') {
      hints.push('CHECK_LLM_SPECULATIVE_ROUTING');
    } else if (s.stage === 'tool_execution') {
      hints.push('ENABLE_SPECULATIVE_T0_PREFETCH');
    } else if (s.stage === 'tts_ttfb') {
      hints.push('CHECK_TTS_STREAM_WARM_POOL');
    } else if (s.stage === 'stt_finalization') {
      hints.push('TUNE_SEMANTIC_EOU_THRESHOLD');
    } else if (s.stage === 'webrtc_ingress') {
      hints.push('INSPECT_WEBRTC_REGION_ROUTING');
    }
  }
  return [...new Set(hints)];
}

/**
 * Attributes end-to-end voice turn latency across pipeline stages with W3C
 * traceparent propagation and deterministic SLO bottleneck diagnosis.
 */
export function attributeVoiceTurnTraceSlo(
  input: VoiceTurnTraceInput,
  budget: VoiceTurnSloBudget = DEFAULT_VOICE_TURN_SLO_BUDGET
): VoiceTurnAttributionReport {
  const trace = resolveTraceContext(input);
  const rawStages: ReadonlyArray<readonly [VoicePipelineStage, number]> = [
    ['webrtc_ingress', clampMs(input.latencies.webrtcIngressMs)],
    ['stt_finalization', clampMs(input.latencies.sttFinalizationMs)],
    ['prompt_and_cache', clampMs(input.latencies.promptAndCacheMs)],
    ['llm_ttft', clampMs(input.latencies.llmTtftMs)],
    ['tool_execution', clampMs(input.latencies.toolExecutionMs)],
    ['tts_ttfb', clampMs(input.latencies.ttsTtfbMs)],
  ];

  const totalGlassToGlassMs = round2(rawStages.reduce((sum, [, ms]) => sum + ms, 0));
  const denom = Math.max(1, totalGlassToGlassMs);

  const stages: StageAttribution[] = rawStages.map(([stage, durationMs]) => {
    const budgetMs = budget.stageBudgetsMs[stage];
    return {
      stage,
      durationMs,
      budgetMs,
      sharePct: round2((durationMs / denom) * 100),
      overrunMs: round2(Math.max(0, durationMs - budgetMs)),
    };
  });

  const sortedByImpact = [...stages].sort(
    (a, b) => b.overrunMs - a.overrunMs || b.durationMs - a.durationMs
  );
  const primaryBottleneck = sortedByImpact[0].stage;

  const sloOverrunMs = round2(Math.max(0, totalGlassToGlassMs - budget.targetGlassToGlassMs));
  let sloStatus: TurnSloStatus = 'within_slo';
  if (sloOverrunMs > 0) sloStatus = 'slo_breached';
  else if (totalGlassToGlassMs >= budget.targetGlassToGlassMs * budget.warningRatio) {
    sloStatus = 'budget_warning';
  }

  return {
    callId: input.callId,
    turnIndex: input.turnIndex,
    ...trace,
    totalGlassToGlassMs,
    sloStatus,
    sloOverrunMs,
    primaryBottleneck,
    stages,
    remediationHints: buildRemediationHints(stages, input.promptCacheHitRatio),
  };
}
