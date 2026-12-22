/**
 * Multimodal End-of-Turn (EOT) detector (LIVEKIT_EOT_V1_1, off by default).
 * Conditions LiveKit Turn Detector v1.1 on prior agent utterance + caller turn
 * state/waveform hints with Smart Turn v2 timeout fail-safe, feeding live
 * recommendedWaitMs into unfinished-turn and pause-hold controllers.
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  computeAcousticCoregulation,
  type AcousticCoregulationInput,
  type AcousticCoregulationPlan,
} from './domain/acoustic-coregulation.js';
import { isIncompleteMidThoughtClause, MID_THOUGHT_HOLD_MS } from './mid-thought-clause.js';

const log = createLogger({ module: 'MultimodalEOT' });

export interface EotInput {
  readonly priorAgentUtterance: string;
  readonly callerTranscript: string;
  readonly silenceMs: number;
  readonly channel?: 'web' | 'ios' | 'sip';
  readonly waveformHints?: {
    readonly pitchSlopeHzPerS?: number;
    readonly energyTrendDb?: number;
    readonly voicedMs?: number;
    readonly hasTrailingBreath?: boolean;
    readonly trailingFiller?: boolean;
  };
  readonly coregulation?: AcousticCoregulationInput;
  readonly env?: Env;
  readonly sessionId?: string;
}

export interface EotDecision {
  readonly action: 'end_turn' | 'hold_turn';
  readonly probability: number;
  readonly threshold: number;
  readonly source: 'livekit_eot_v1_1' | 'smart_turn_v2_fallback';
  readonly recommendedWaitMs: number;
  readonly timedOut: boolean;
  readonly sipNoiseSuppressed: boolean;
  readonly reason: string;
  readonly coregulationPlan?: AcousticCoregulationPlan;
}

export type MultimodalEotPredictor = (
  input: EotInput,
  signal: AbortSignal
) => Promise<{ readonly probability: number }>;

interface MultimodalEotConfig {
  readonly primaryPredictor?: MultimodalEotPredictor;
  readonly timeoutMs?: number;
  readonly threshold?: number;
  readonly sipThreshold?: number;
}

interface MultimodalEotEvaluator {
  evaluate: (input: EotInput) => Promise<EotDecision>;
  setPriorAgentUtterance: (text: string) => void;
  getPriorAgentUtterance: () => string;
}

interface InkTurnThresholds {
  startThreshold: number;
  eagerEndThreshold: number;
  endThreshold: number;
  endTimeoutMs: number;
}

const [DEFAULT_TIMEOUT_MS, DEFAULT_THRESHOLD, DEFAULT_SIP_THRESHOLD, SIP_MIN_VOICED_MS] = [
  180, 0.58, 0.65, 240,
];
const TRAILING_INCOMPLETE = new Set(
  'and but or so because like um uh well actually wait to for with that if when just really maybe then still about into from though'.split(
    ' '
  )
);
const CLOSED_Q =
  /^(?:did|do|does|are|is|was|were|can|could|will|would|have|has|ready|sound|want)\b/i;

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));
const round3 = (n: number): number => Math.round(n * 1000) / 1000;
const extractTokens = (t: string): string[] =>
  t
    .toLowerCase()
    .replace(/[^a-z0-9'\s-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

function classifyPrompt(prior: string): 'closed_question' | 'open_question' | 'statement' {
  const trimmed = prior.trim();
  if (!trimmed.endsWith('?')) return 'statement';
  const last =
    trimmed
      .split(/[.!]\s+/)
      .pop()
      ?.trim() ?? trimmed;
  return CLOSED_Q.test(last) || /\bor\b.+\?$/i.test(last) ? 'closed_question' : 'open_question';
}

export function scoreLocalConditioned(input: EotInput): { probability: number; reason: string } {
  const trimmed = input.callerTranscript.trim();
  const tokens = extractTokens(trimmed);
  if (tokens.length === 0) return { probability: 0.08, reason: 'empty_transcript' };
  const last = tokens[tokens.length - 1] ?? '';
  const terminal = /(?<!\.)[.?!]$/.test(trimmed);
  const prompt = classifyPrompt(input.priorAgentUtterance);
  const h = input.waveformHints;

  const silDelta =
    input.silenceMs >= 900
      ? 0.24
      : input.silenceMs >= 500
        ? 0.14
        : input.silenceMs >= 280
          ? 0.06
          : -0.12;
  let score = 0.42 + silDelta;
  let reason = 'balanced';

  const midThought =
    /(?:,|\.{2,}|--|—)$/.test(trimmed) ||
    TRAILING_INCOMPLETE.has(last) ||
    isIncompleteMidThoughtClause(trimmed);
  if (midThought) {
    score -= 0.36;
    reason = 'mid_thought_connector';
  } else if (terminal) {
    // v50: A finished >=3-word punctuated sentence (without continuation cues) must exit
    // the `0.42 - 0.12 + 0.26 = 0.56 < 0.58` cliff on fast STT finals (<280 ms silence),
    // eliminating the bogus +618 ms unfinishedTurnMs hold when preemptive audio is ready.
    const termBonus =
      tokens.length >= 3 ? 0.3 : prompt === 'closed_question' || tokens.length >= 2 ? 0.26 : 0.16;
    score += termBonus;
    reason = 'terminal_punctuation';
  } else if (
    tokens.length >= 4 &&
    input.silenceMs >= 420 &&
    !h?.trailingFiller &&
    !h?.hasTrailingBreath
  ) {
    // Unpunctuated complete clause past a natural pause (>= 420 ms): avoid trapping
    // `0.42 + 0.14 = 0.56 < 0.58` in `hold_turn` for 900+ ms before Ink-2 punctuation lands.
    score += 0.08;
    reason = 'complete_clause_pause';
  }

  if (prompt === 'closed_question' && !TRAILING_INCOMPLETE.has(last)) {
    score += 0.18;
    reason = 'closed_question_answer';
  } else if (prompt === 'open_question' && tokens.length <= 2 && !terminal) {
    score -= 0.22;
    reason = 'open_question_brief_prefix';
  }

  if (h?.trailingFiller || h?.hasTrailingBreath) {
    score -= 0.26;
    reason = 'waveform_continuation_cue';
  }
  if (h?.pitchSlopeHzPerS !== undefined) {
    if (h.pitchSlopeHzPerS <= -8) score += 0.16;
    else if (h.pitchSlopeHzPerS >= 4) {
      score -= 0.18;
      reason = 'rising_continuation_pitch';
    }
  }
  if (h?.energyTrendDb !== undefined) {
    score += h.energyTrendDb <= -2 ? 0.08 : h.energyTrendDb >= 1.5 ? -0.08 : 0;
  }
  return { probability: round3(clamp01(score)), reason };
}

function scoreSmartTurnV2Fallback(input: EotInput): { probability: number; reason: string } {
  const base = scoreLocalConditioned(input);
  const finishedFastTerminal = base.reason === 'terminal_punctuation' && base.probability >= 0.6;
  const bonus =
    input.silenceMs >= 650 ? 0.05 : input.silenceMs < 300 && !finishedFastTerminal ? -0.05 : 0;
  return {
    probability: round3(clamp01(base.probability + bonus)),
    reason: `smart_turn_v2:${base.reason}`,
  };
}

function isSipFalsePause(input: EotInput): boolean {
  if (input.channel !== 'sip') return false;
  const tokens = extractTokens(input.callerTranscript);
  const voiced = input.waveformHints?.voicedMs;
  if (
    tokens.length === 0 ||
    (voiced !== undefined && voiced < SIP_MIN_VOICED_MS && tokens.length <= 1)
  )
    return true;
  return (
    tokens.length <= 2 &&
    TRAILING_INCOMPLETE.has(tokens[tokens.length - 1] ?? '') &&
    input.silenceMs < 750
  );
}

export const livekitEotV11On = (env: Env = process.env): boolean => flagOn('LIVEKIT_EOT_V1_1', env);

export function multimodalEotInkProfile(
  base: InkTurnThresholds,
  caller: { phone?: boolean } = {},
  env: Env = process.env
): InkTurnThresholds {
  if (!livekitEotV11On(env)) return base;
  if (!caller.phone) {
    const maxEnd = flagOn('SMART_TURN_VAD_EOT', env) ? 0.48 : 0.35;
    return {
      ...base,
      endThreshold: Math.min(maxEnd, Math.max(0.25, base.endThreshold)),
      endTimeoutMs: Math.min(base.endTimeoutMs, 4200),
    };
  }
  return {
    startThreshold: Math.max(base.startThreshold, 0.78),
    eagerEndThreshold: Math.min(0.62, Math.max(base.eagerEndThreshold, 0.55)),
    endThreshold: Math.min(0.32, Math.max(0.22, base.endThreshold)),
    endTimeoutMs: Math.max(base.endTimeoutMs, 5200),
  };
}

/** Create a session-scoped Multimodal EOT v1.1 evaluator with Smart Turn v2 timeout fail-safe. */
export function createMultimodalEotEvaluator(
  config: MultimodalEotConfig = {}
): MultimodalEotEvaluator {
  const timeoutMs = Math.max(20, config.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const baseThreshold = config.threshold ?? DEFAULT_THRESHOLD;
  const sipThreshold = config.sipThreshold ?? DEFAULT_SIP_THRESHOLD;
  let priorAgentUtterance = '';

  const runPrimary = async (input: EotInput) => {
    if (!config.primaryPredictor) {
      return { ...scoreLocalConditioned(input), timedOut: false, fallback: false };
    }
    const ctrl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let timedOut = false;
    try {
      const result = await Promise.race([
        config.primaryPredictor(input, ctrl.signal),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            timedOut = true;
            ctrl.abort();
            reject(new Error('eot_v1_1_timeout'));
          }, timeoutMs);
        }),
      ]);
      if (typeof result?.probability !== 'number' || !Number.isFinite(result.probability)) {
        throw new Error('eot_v1_1_invalid_probability');
      }
      return {
        probability: round3(clamp01(result.probability)),
        reason: 'livekit_v1_1_scored',
        timedOut: false,
        fallback: false,
      };
    } catch {
      return { ...scoreSmartTurnV2Fallback(input), timedOut, fallback: true };
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  };

  return {
    setPriorAgentUtterance: (text: string) => {
      priorAgentUtterance = text.slice(-400);
    },
    getPriorAgentUtterance: () => priorAgentUtterance,
    async evaluate(rawInput: EotInput): Promise<EotDecision> {
      const input = rawInput.priorAgentUtterance ? rawInput : { ...rawInput, priorAgentUtterance };
      const threshold = input.channel === 'sip' ? sipThreshold : baseThreshold;
      const started = Date.now();
      if (isSipFalsePause(input)) {
        const decision: EotDecision = {
          action: 'hold_turn',
          probability: 0.12,
          threshold,
          source: 'livekit_eot_v1_1',
          recommendedWaitMs: 650,
          timedOut: false,
          sipNoiseSuppressed: true,
          reason: 'sip_false_pause_suppressed',
        };
        log.info(
          {
            sessionId: input.sessionId,
            source: decision.source,
            action: decision.action,
            channel: input.channel,
            silenceMs: input.silenceMs,
            sipNoiseSuppressed: true,
          },
          'MULTIMODAL_EOT_DECISION'
        );
        return decision;
      }
      const scored = await runPrimary(input);
      const source = scored.fallback ? 'smart_turn_v2_fallback' : 'livekit_eot_v1_1';
      const end = scored.probability >= threshold;
      const midThoughtHold = !end && isIncompleteMidThoughtClause(input.callerTranscript);
      const minWaitMs = midThoughtHold ? MID_THOUGHT_HOLD_MS : 300;
      const coregOn = flagOn('ACOUSTIC_COREGULATION_V1', input.env ?? process.env);
      const coregulationPlan = coregOn
        ? computeAcousticCoregulation({
            pitchSlopeHzPerS: input.waveformHints?.pitchSlopeHzPerS,
            energyTrendDb: input.waveformHints?.energyTrendDb,
            hasTrailingBreath: input.waveformHints?.hasTrailingBreath,
            trailingFiller: input.waveformHints?.trailingFiller,
            ...input.coregulation,
          })
        : undefined;
      const baseWaitMs = Math.min(
        1800,
        Math.max(minWaitMs, Math.round((1 - scored.probability) * 1400))
      );
      const recommendedWaitMs = end
        ? 0
        : coregulationPlan?.phase === 'urgent_bypass'
          ? 0
          : coregulationPlan?.phase === 'reflective_hold'
            ? Math.min(2400, Math.max(baseWaitMs, coregulationPlan.endpointPatienceMs))
            : baseWaitMs;
      const decision: EotDecision = {
        action: end ? 'end_turn' : 'hold_turn',
        probability: scored.probability,
        threshold,
        source,
        recommendedWaitMs,
        timedOut: scored.timedOut,
        sipNoiseSuppressed: false,
        reason: scored.reason,
        ...(coregulationPlan ? { coregulationPlan } : {}),
      };
      const fields = {
        sessionId: input.sessionId,
        source,
        action: decision.action,
        probability: decision.probability,
        threshold,
        silenceMs: input.silenceMs,
        channel: input.channel ?? 'web',
        timedOut: decision.timedOut,
        elapsedMs: Date.now() - started,
        reason: decision.reason,
      };
      if (scored.fallback) log.warn(fields, 'MULTIMODAL_EOT_FALLBACK');
      else log.info(fields, 'MULTIMODAL_EOT_DECISION');
      return decision;
    },
  };
}
