/**
 * Single-pass current-turn N structured classifier (<150ms budget).
 *
 * Replaces the 1-turn (N+1) background lag and 3-call flash-lite chain with
 * a single-pass structured classification ready before Turn N finishes.
 *
 * @module understanding/single-pass-classifier
 */
import type { z } from 'zod';
import { createLogger } from '../utils/safe-logger.js';
import {
  ACK_RE,
  CLOSING_RE,
  DECISION_RE,
  EMOTIONAL_RE,
  EMOTION_PATTERNS,
  LLM_RESPONSE_SCHEMA,
  LOOKUP_PATTERNS,
  NEUTRAL_EMOTION,
  PLANNING_RE,
  REQUEST_RE,
  SPECIALIST_PATTERNS,
  type KnowledgeBoundary,
  type ReadOnlyLookupHint,
  type SpecialistHint,
  type TurnEmotion,
  type TurnIntent,
  type TurnUrgency,
} from './single-pass-patterns.js';

const log = createLogger({ module: 'SinglePassClassifier' });

export type { ReadOnlyLookupHint };

export interface SinglePassTurnClassification {
  readonly turnNumber: number;
  readonly intent: TurnIntent;
  readonly urgency: TurnUrgency;
  readonly knowledgeBoundary: KnowledgeBoundary;
  readonly requiresReadOnlyLookup: boolean;
  readonly lookupHints: readonly ReadOnlyLookupHint[];
  readonly specialistHints: readonly SpecialistHint[];
  readonly emotion: TurnEmotion;
  readonly confidence: number;
  readonly latencyMs: number;
  readonly source: 'deterministic' | 'single_pass_llm' | 'hybrid';
}

interface SinglePassClassifyInput {
  readonly turnText: string;
  readonly turnNumber: number;
  readonly priorSummaryHint?: string;
}

type SinglePassLlmFn = (prompt: string, signal: AbortSignal) => Promise<string>;

export interface SinglePassClassifierOptions {
  readonly llm?: SinglePassLlmFn;
  readonly budgetMs?: number;
  readonly clock?: () => number;
}

const MAX_BUDGET_MS = 145;
const DEFAULT_BUDGET_MS = 120;

function detectUrgency(text: string, intent: TurnIntent): TurnUrgency {
  if (/\b(right now|urgent|asap|immediately|running late|in 5 minutes|emergency)\b/i.test(text)) {
    return 'immediate';
  }
  if (/\b(today|tonight|this morning|before \d|deadline|soon|can'?t sleep|worried)\b/i.test(text)) {
    return 'high';
  }
  if (
    intent === 'ack' ||
    intent === 'closing' ||
    /\b(whenever|no rush|just thinking)\b/i.test(text)
  ) {
    return 'low';
  }
  return 'normal';
}

function detectDeterministic(
  text: string,
  turnNumber: number
): Omit<SinglePassTurnClassification, 'latencyMs' | 'source'> {
  const trimmed = text.trim();
  const lookupHints = LOOKUP_PATTERNS.filter(([, re]) => re.test(trimmed)).map(([h]) => h);
  const specialistHints = SPECIALIST_PATTERNS.filter(([, re]) => re.test(trimmed))
    .map(([h]) => h)
    .slice(0, 3);
  const requiresReadOnlyLookup = lookupHints.length > 0;
  const emotion = EMOTION_PATTERNS.find(([re]) => re.test(trimmed))?.[1] ?? NEUTRAL_EMOTION;

  let intent: TurnIntent = 'share';
  if (!trimmed || ACK_RE.test(trimmed)) intent = 'ack';
  else if (CLOSING_RE.test(trimmed)) intent = 'closing';
  else if (DECISION_RE.test(trimmed)) intent = 'decision';
  else if (requiresReadOnlyLookup) intent = 'lookup';
  else if (EMOTIONAL_RE.test(trimmed)) intent = 'emotional_support';
  else if (PLANNING_RE.test(trimmed)) intent = 'planning';
  else if (REQUEST_RE.test(trimmed)) intent = 'request';
  else if (
    trimmed.endsWith('?') ||
    /^(?:what|who|where|when|why|how|is|are|do|did)\b/i.test(trimmed)
  ) {
    intent = 'question';
  }

  const urgency = detectUrgency(trimmed, intent);
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  const needsDeep =
    intent === 'decision' ||
    intent === 'emotional_support' ||
    (intent === 'planning' && words >= 10) ||
    specialistHints.length >= 2 ||
    words >= 24;
  const knowledgeBoundary: KnowledgeBoundary = requiresReadOnlyLookup
    ? 'read_only_lookup'
    : needsDeep
      ? 'deep_deliberation'
      : 'direct_reflex';
  const confidence =
    intent === 'ack' || intent === 'closing' || requiresReadOnlyLookup
      ? 0.9
      : needsDeep
        ? 0.84
        : 0.78;

  return {
    turnNumber,
    intent,
    urgency,
    knowledgeBoundary,
    requiresReadOnlyLookup,
    lookupHints,
    specialistHints,
    emotion,
    confidence,
  };
}

function parseLlmJson(raw: string): z.infer<typeof LLM_RESPONSE_SCHEMA> | null {
  const match = raw.match(/\{[\s\S]*\}/)?.[0];
  if (!match) return null;
  try {
    const parsed = LLM_RESPONSE_SCHEMA.safeParse(JSON.parse(match));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Classifies current Turn N in a single pass within a strict <150ms budget (zero PII logged). */
export async function classifyTurnSinglePass(
  input: SinglePassClassifyInput,
  options: SinglePassClassifierOptions = {}
): Promise<SinglePassTurnClassification> {
  const clock = options.clock ?? (() => performance.now());
  const started = clock();
  const base = detectDeterministic(input.turnText, input.turnNumber);
  let finalResult: Omit<SinglePassTurnClassification, 'latencyMs'> = {
    ...base,
    source: 'deterministic',
  };

  if (options.llm && input.turnText.trim().length > 0) {
    const budgetMs = Math.min(Math.max(10, options.budgetMs ?? DEFAULT_BUDGET_MS), MAX_BUDGET_MS);
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => {
        controller.abort();
        resolve(null);
      }, budgetMs);
    });
    const prompt = JSON.stringify({
      turnNumber: input.turnNumber,
      text: input.turnText,
      priorHint: input.priorSummaryHint ?? '',
    });
    try {
      const raw = await Promise.race([options.llm(prompt, controller.signal), timeout]);
      const parsed = typeof raw === 'string' ? parseLlmJson(raw) : null;
      if (parsed) {
        finalResult = { turnNumber: input.turnNumber, ...parsed, source: 'single_pass_llm' };
      }
    } catch {
      // Deterministic result stays within budget.
    } finally {
      clearTimeout(timer);
    }
  }

  const latencyMs = Math.max(0, Math.round((clock() - started) * 100) / 100);
  const output: SinglePassTurnClassification = { ...finalResult, latencyMs };
  log.info(
    {
      turnNumber: output.turnNumber,
      intent: output.intent,
      urgency: output.urgency,
      knowledgeBoundary: output.knowledgeBoundary,
      requiresReadOnlyLookup: output.requiresReadOnlyLookup,
      lookupHintCount: output.lookupHints.length,
      specialistCount: output.specialistHints.length,
      emotionPrimary: output.emotion.primary,
      latencyMs: output.latencyMs,
      source: output.source,
    },
    'SINGLE_PASS_CLASSIFIED'
  );
  return output;
}
