/**
 * A TURN_RECEIPT's timings (turn-receipt.ts): the turn's steps, the holds that
 * kept its first words back on purpose, and when the caller first heard Ferni.
 *
 * `holds` (ms; null: that layer didn't run): measured where each happens and
 * reported through turn-timing.ts; openerClipMs and pauseHoldMs come with the
 * reply's first audio (first-audio-observer.ts), from the reply ttsTtfbMs is
 * from. A hold after Ferni was heard did not delay him and is not counted.
 *
 * `audio`: firstAnyAudioMs counts an opening clip ("Mm") from when it reaches
 * the wire; firstReplyAudioMs is the reply's own (= timing.firstAudioMs).
 * providerTtfbMs is the TTS provider's own wait: ttsTtfbMs less ttsPushMs (the
 * model and every hold before TTS) and the opening-clip and pause holds after.
 *
 * @module agents/shared/turn-receipt-timing
 */
import { flagOn } from '../../config/env-flag.js';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import { getWebRtcQualitySummary } from '../../services/analytics/webrtc-quality-store.js';
import type { GatewayHolds } from '../../speech/tts-gateway/first-audio-observer.js';
import type { TurnHoldKind, TurnTimingKind } from '../../speech/output-control/turn-timing.js';
import type { TurnSpanDurations } from '../../observability/tracing/outbound-trace-headers.js';
import { isVoiceTracingEnabled } from '../../observability/tracing/voice-trace-context.js';
import { pipelineSpanStitcher } from '../../observability/tracing/pipeline-span-stitcher.js';
import { llmReady, type EouMetric, type LlmMetric } from './turn-metrics.js';
import type { StepKind } from './turn-receipt-tool-timing.js';

export interface TurnAttribution {
  holds: Partial<Record<TurnHoldKind, number>>;
  /** An unfinished-sounding turn waited this long for its commit (unfinished-turn.ts). */
  unfinishedTurnMs?: number;
  /** When an opening clip reached the wire. */
  openerAudioAt?: number;
  /** The holds inside the gateway's first audio, from the reply ttsTtfbMs is from. */
  gateway?: GatewayHolds;
}

/** The parts of an open turn its timings are read from (turn-receipt.ts OpenTurn). */
export interface TimedTurn {
  eou?: EouMetric;
  llm?: LlmMetric;
  ttsTtfbMs?: number;
  ttsPushMs?: number;
  /** The reply's first full sentence in at the gateway ('replySentence', turn-timing.ts). */
  ttsSentenceMs?: number;
  thinkingAt?: number;
  speakingAt?: number;
  att: TurnAttribution;
}

export const newAttribution = (): TurnAttribution => ({ holds: {} });

/**
 * A hold, an opening clip or the reply's first sentence on the open turn; holds after Ferni
 * was heard don't count. The first sentence counts whenever it comes: the turn's first reply's.
 */
export function noteTiming(
  turn: TimedTurn,
  kind: Exclude<TurnTimingKind, 'unfinishedTurn' | StepKind>,
  heldMs: number,
  now: number
): void {
  if (kind === 'replySentence') turn.ttsSentenceMs ??= Math.max(0, heldMs);
  else if (kind === 'openerAudio') turn.att.openerAudioAt ??= now + Math.max(0, heldMs);
  else if (turn.speakingAt === undefined) turn.att.holds[kind] = Math.max(0, heldMs);
}

/**
 * An unfinished turn's hold (unfinished-turn.ts) is decided before its commit, so the
 * commit that follows claims it: the wait is from the decision to that commit. A later
 * decision not to hold (the caller went on and finished) clears it.
 */
export class PendingUnfinished {
  private heldAt: number | null = null;
  constructor(private readonly now: () => number) {}
  note(holdMs: number): void {
    this.heldAt = holdMs > 0 ? this.now() : null;
  }
  claim(turn: TimedTurn): void {
    if (this.heldAt !== null) turn.att.unfinishedTurnMs ??= this.now() - this.heldAt;
    this.heldAt = null;
  }
}

const ms = (n: number | undefined | null): number | null =>
  n === undefined || n === null || !Number.isFinite(n) ? null : Math.round(n);

const sinceStop = (turn: TimedTurn, to: number | undefined): number | null => {
  const from = turn.eou?.lastSpeakingTimeMs ?? 0;
  return from > 0 && to !== undefined ? ms(to - from) : null;
};

/** The turn's steps. `replyDone`: when the reply ended, if the turn ended on it. */
export function timingField(turn: TimedTurn, replyDone?: number): Record<string, number | null> {
  const { eou, llm, thinkingAt, speakingAt } = turn;
  const since = (from: number, to: number | undefined): number | null =>
    from > 0 && to !== undefined ? ms(to - from) : null;
  return {
    eouDelayMs: ms(eou?.endOfUtteranceDelayMs),
    transcriptionDelayMs: ms(eou?.transcriptionDelayMs),
    llmTtftMs: ms(llm?.ttftMs),
    /** End of the caller's speech to the model's first token (turn-metrics.ts). */
    llmReadyMs: eou && llm ? ms(llmReady(eou, llm)) : null,
    llmDurationMs: ms(llm?.durationMs),
    ttsTtfbMs: ms(turn.ttsTtfbMs),
    /** Gateway: first text sent to the provider, from the start of the TTS node. */
    ttsPushMs: ms(turn.ttsPushMs),
    /** Gateway: the reply's first full sentence in from the model, on ttsPushMs's clock. */
    ttsSentenceMs: ms(turn.ttsSentenceMs),
    /** Commit (thinking) to Ferni's first audio, as REPLY_GAP measures it. */
    commitToAudioMs: since(thinkingAt ?? 0, speakingAt),
    /** End of the caller's speech to Ferni's first audio. */
    firstAudioMs: sinceStop(turn, speakingAt),
    /** End of the caller's speech to the end of the reply. */
    replyDoneMs: sinceStop(turn, replyDone),
  };
}

/** The TTS provider's own wait for the first audio, or null when the push wasn't timed. */
function providerTtfb(turn: TimedTurn): number | null {
  const { ttsTtfbMs, ttsPushMs, att } = turn;
  if (ttsTtfbMs === undefined || ttsPushMs === undefined) return null;
  const held = (att.gateway?.openerClipMs ?? 0) + (att.gateway?.pauseHoldMs ?? 0);
  return ms(ttsTtfbMs - ttsPushMs - held);
}

/** The receipt's `holds` and `audio` (see the module doc). */
export function attributionFields(turn: TimedTurn) {
  const { att, speakingAt } = turn;
  const firstAny = [att.openerAudioAt, speakingAt].filter((t): t is number => t !== undefined);
  return {
    holds: {
      actionClaimHoldMs: ms(att.holds.actionClaim),
      openerGateMs: ms(att.holds.openerGate),
      crisisHoldMs: ms(att.holds.crisis),
      unfinishedTurnMs: ms(att.unfinishedTurnMs),
      openerClipMs: ms(att.gateway?.openerClipMs),
      pauseHoldMs: ms(att.gateway?.pauseHoldMs),
    },
    audio: {
      firstAnyAudioMs: sinceStop(turn, firstAny.length ? Math.min(...firstAny) : undefined),
      firstReplyAudioMs: sinceStop(turn, speakingAt),
      providerTtfbMs: providerTtfb(turn),
    },
  };
}

/** Monotonic non-negative per-stage durations for server pipeline span stitching. */
function turnSpanDurations(turn: TimedTurn): TurnSpanDurations {
  const { eou, llm, speakingAt } = turn;
  const firstReply = sinceStop(turn, speakingAt);
  const ready = eou && llm ? ms(llmReady(eou, llm)) : null;
  const ttfb = ms(turn.ttsTtfbMs);
  const wirePush =
    firstReply !== null && ready !== null
      ? Math.max(0, firstReply - ready - (ttfb ?? 0))
      : turn.ttsPushMs !== undefined
        ? Math.max(0, Math.round(turn.ttsPushMs))
        : null;
  return {
    vadEotMs: ms(eou?.endOfUtteranceDelayMs),
    sttFinalMs: ms(eou?.transcriptionDelayMs),
    llmTtftMs: ms(llm?.ttftMs),
    ttsTtfbMs: ttfb,
    livekitWirePushMs: wirePush,
  };
}

export interface ReceiptSpanSummary {
  readonly sessionId: string;
  readonly turn: number;
  readonly personaId: string | null;
  readonly callerPath: string;
  readonly preemptive: string;
  readonly tokens: {
    readonly prompt: number;
    readonly promptCached: number;
    readonly completion: number;
  } | null;
  readonly reply: { readonly interrupted: boolean } | null;
  readonly tools?: {
    readonly called?: readonly string[];
    readonly errors?: number;
    readonly execMs?: Readonly<Record<string, number>>;
  };
}

function toolExecTotalMs(execMs: Readonly<Record<string, number>> | undefined): number | undefined {
  if (!execMs) return undefined;
  let total = 0;
  let found = false;
  for (const dur of Object.values(execMs)) {
    if (typeof dur === 'number' && Number.isFinite(dur) && dur >= 0) {
      total += dur;
      found = true;
    }
  }
  return found ? Math.round(total) : undefined;
}

function spanEnrichmentFields(
  receipt: ReceiptSpanSummary,
  env?: Record<string, string | undefined>
): {
  readonly toolExecMs?: number;
  readonly cacheHitPct?: number;
  readonly toolCount?: number;
  readonly toolErrorCount?: number;
  readonly perceptualMos?: number;
  readonly rttMs?: number;
  readonly packetLossBps?: number;
} {
  if (!flagOn('VOICE_TRACE_TOOL_MOS_SPANS', env)) return {};
  const rtc = getWebRtcQualitySummary();
  const toolExecMs = toolExecTotalMs(receipt.tools?.execMs);
  const { tokens } = receipt;
  const cacheHitPct =
    tokens && tokens.prompt > 0
      ? Math.min(100, Math.round((Math.max(0, tokens.promptCached) / tokens.prompt) * 100))
      : undefined;
  const loss = rtc.avgPacketLossRate;
  return {
    toolExecMs,
    cacheHitPct,
    toolCount: toolExecMs !== undefined ? (receipt.tools?.called?.length ?? 0) : undefined,
    toolErrorCount: toolExecMs !== undefined ? (receipt.tools?.errors ?? 0) : undefined,
    perceptualMos: rtc.avgEstimatedMos ?? undefined,
    rttMs: rtc.p95RttMs ?? undefined,
    packetLossBps: loss !== null ? Math.round(loss * 10_000) : undefined,
  };
}

/** Stitch per-turn spans from a completed turn receipt (NOOP when VOICE_DISTRIBUTED_TRACING=off). */
export function stitchReceiptSpans(
  turn: TimedTurn,
  receipt: ReceiptSpanSummary,
  env?: Record<string, string | undefined>
): void {
  if (!isVoiceTracingEnabled(env)) return;
  const baseDurations = turnSpanDurations(turn);
  const extra = spanEnrichmentFields(receipt, env);
  pipelineSpanStitcher.stitchTurnSpans({
    sessionId: receipt.sessionId,
    turnSeq: receipt.turn,
    durations:
      extra.toolExecMs !== undefined
        ? { ...baseDurations, toolExecMs: extra.toolExecMs }
        : baseDurations,
    persona: receipt.personaId,
    platform: receipt.callerPath === 'unknown' ? undefined : receipt.callerPath,
    model: turn.llm?.metadata?.modelName ?? undefined,
    tokenCount:
      receipt.tokens !== null ? receipt.tokens.prompt + receipt.tokens.completion : undefined,
    cachedTokenCount: receipt.tokens?.promptCached ?? undefined,
    cacheHitPct: extra.cacheHitPct,
    toolCount: extra.toolCount,
    toolErrorCount: extra.toolErrorCount,
    perceptualMos: extra.perceptualMos,
    rttMs: extra.rttMs,
    packetLossBps: extra.packetLossBps,
    isPreemptive: receipt.preemptive === 'reused',
    isInterrupted: receipt.reply?.interrupted ?? false,
    env,
  });
}
