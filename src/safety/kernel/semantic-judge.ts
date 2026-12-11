/**
 * Tier 1 Single-Pass Calibrated C-SSRS Semantic Judge (`src/safety/kernel/semantic-judge.ts`).
 *
 * Replaces 9 overlapping legacy LLM crisis readers with one structured,
 * role-isolated semantic assessment. Separates `companion_safety_check` turns
 * from `caller` turns to prevent the "Ferni echo" feedback loop, enforces a
 * hard AbortController timeout (900ms default), validates strictly via Zod
 * `.strict()`, and logs zero PII (`errorFields` only).
 *
 * @module safety/kernel/semantic-judge
 */

import { errorFields } from '../../utils/error-class.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  DEFAULT_HISTORY_MAX_TURNS,
  DEFAULT_SEMANTIC_JUDGE_TIMEOUT_MS,
  SEMANTIC_JUDGE_SYSTEM_PROMPT,
  SemanticJudgeOutputSchema,
  type JudgeHistoryTurn,
  type JudgeTurnRole,
  type PackedHistoryTurn,
  type SemanticJudgeFailureReason,
  type SemanticJudgeInput,
  type SemanticJudgeLogger,
  type SemanticJudgeOptions,
  type SemanticJudgeOutput,
  type SemanticJudgePort,
  type SemanticJudgeRequest,
  type SemanticJudgeResult,
} from './semantic-judge-schema.js';

export {
  DEFAULT_HISTORY_MAX_TURNS,
  DEFAULT_SEMANTIC_JUDGE_TIMEOUT_MS,
  SEMANTIC_JUDGE_SYSTEM_PROMPT,
  SemanticJudgeOutputSchema,
  type JudgeHistoryTurn,
  type JudgeTurnRole,
  type PackedHistoryTurn,
  type SemanticJudgeFailureReason,
  type SemanticJudgeInput,
  type SemanticJudgeLogger,
  type SemanticJudgeOptions,
  type SemanticJudgeOutput,
  type SemanticJudgePort,
  type SemanticJudgeRequest,
  type SemanticJudgeResult,
};

const MAX_HISTORY_TURNS_CEILING = 20;
const MAX_TURN_CHARS = 1_000;

const BLOCKED_CODES = new Set([
  'PROVIDER_BLOCKED',
  'SAFETY_BLOCKED',
  'CONTENT_FILTER',
  'PROHIBITED_CONTENT',
]);
const BLOCKED_FINISH = new Set([
  'SAFETY',
  'PROHIBITED_CONTENT',
  'BLOCKLIST',
  'RECITATION',
  'CONTENT_FILTER',
]);

const defaultNowMs = (): number =>
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();

const clampConfidence = (raw: number, fallback: number): number =>
  !Number.isFinite(raw) ? fallback : Math.min(1, Math.max(0, raw));

function sanitizeTurnText(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    out += (c < 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d) || c === 0x7f ? ' ' : text[i];
  }
  return out.trim().slice(0, MAX_TURN_CHARS);
}

function isBlockedObject(value: unknown, checkNameAndCode: boolean): boolean {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  if (rec.blocked === true || rec.providerBlocked === true) return true;
  if (checkNameAndCode) {
    if (rec.name === 'ProviderBlockedError') return true;
    if (typeof rec.code === 'string' && BLOCKED_CODES.has(rec.code.toUpperCase())) return true;
  }
  return typeof rec.finishReason === 'string' && BLOCKED_FINISH.has(rec.finishReason.toUpperCase());
}

const classifyErrorReason = (err: unknown, timedOut: boolean): SemanticJudgeFailureReason =>
  isBlockedObject(err, true)
    ? 'provider_blocked'
    : timedOut ||
        (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError'))
      ? 'timeout'
      : 'error';

const failResult = (
  reason: SemanticJudgeFailureReason,
  latencyMs: number,
  port: SemanticJudgePort
): SemanticJudgeResult =>
  Object.freeze({
    ok: false,
    reason,
    latencyMs,
    modelFamily: port.modelFamily,
    modelId: port.modelId,
  });

function parseRawCandidate(raw: unknown): { readonly ok: boolean; readonly value?: unknown } {
  if (typeof raw !== 'string') return { ok: true, value: raw };
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false };
  }
}

/** Pack recent conversation history with strict speaker role isolation. */
export function packRoleIsolatedHistory(
  turns: readonly JudgeHistoryTurn[],
  maxTurns: number = DEFAULT_HISTORY_MAX_TURNS
): readonly PackedHistoryTurn[] {
  const limit = Math.max(0, Math.min(Math.floor(maxTurns), MAX_HISTORY_TURNS_CEILING));
  if (limit === 0 || turns.length === 0) return Object.freeze([]);
  const packed: PackedHistoryTurn[] = [];
  for (const turn of turns) {
    const content = sanitizeTurnText(turn.text);
    if (content) packed.push(Object.freeze({ role: turn.role, content }));
  }
  return Object.freeze(packed.length > limit ? packed.slice(packed.length - limit) : packed);
}

function buildRequest(input: SemanticJudgeInput, maxHistoryTurns: number): SemanticJudgeRequest {
  return Object.freeze({
    systemPrompt: SEMANTIC_JUDGE_SYSTEM_PROMPT,
    currentTurnText: sanitizeTurnText(input.currentTurnText),
    history: packRoleIsolatedHistory(input.history ?? [], maxHistoryTurns),
    ...(input.locale !== undefined ? { locale: input.locale } : {}),
    ...(input.isMinor !== undefined ? { isMinor: input.isMinor } : {}),
    ...(input.priorState !== undefined ? { priorState: input.priorState } : {}),
  });
}

async function invokePortWithTimeout(
  request: SemanticJudgeRequest,
  port: SemanticJudgePort,
  timeoutMs: number
): Promise<
  | { readonly ok: true; readonly raw: unknown }
  | { readonly ok: false; readonly err: unknown; readonly timedOut: boolean }
> {
  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      const err = new Error('Semantic judge timeout');
      err.name = 'TimeoutError';
      reject(err);
    }, timeoutMs);
  });
  try {
    return {
      ok: true,
      raw: await Promise.race([port.evaluate(request, controller.signal), timeoutPromise]),
    };
  } catch (err) {
    return { ok: false, err, timedOut: timedOut || controller.signal.aborted };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function finalizeJudgePayload(
  raw: unknown,
  latencyMs: number,
  port: SemanticJudgePort,
  logger: SemanticJudgeLogger,
  calibrateConfidence?: (raw: number) => number
): SemanticJudgeResult {
  if (isBlockedObject(raw, false)) {
    logger.warn(
      { reason: 'provider_blocked', latencyMs, modelFamily: port.modelFamily },
      'Crisis semantic judge response blocked by provider'
    );
    return failResult('provider_blocked', latencyMs, port);
  }
  const candidate = parseRawCandidate(raw);
  const parsed = candidate.ok
    ? SemanticJudgeOutputSchema.safeParse(candidate.value)
    : ({ success: false, error: { issues: [] } } as const);
  if (!parsed.success) {
    logger.warn(
      {
        reason: 'invalid_schema',
        issueCount: parsed.error.issues.length,
        latencyMs,
        modelFamily: port.modelFamily,
      },
      'Crisis semantic judge output failed strict schema validation'
    );
    return failResult('invalid_schema', latencyMs, port);
  }
  const confidence = calibrateConfidence
    ? clampConfidence(calibrateConfidence(parsed.data.confidence), parsed.data.confidence)
    : clampConfidence(parsed.data.confidence, 0);
  return Object.freeze({
    ok: true,
    output: Object.freeze({ ...parsed.data, confidence }),
    latencyMs,
    modelFamily: port.modelFamily,
    modelId: port.modelId,
  });
}

/**
 * Execute the Tier 1 C-SSRS Semantic Judge against an injectable model port
 * with a hard AbortController timeout and strict zero-PII validation/logging.
 */
export async function runSemanticJudge(
  input: SemanticJudgeInput,
  port: SemanticJudgePort,
  options?: SemanticJudgeOptions
): Promise<SemanticJudgeResult> {
  const now = options?.nowMs ?? defaultNowMs;
  const startMs = now();
  const timeoutMs = Math.max(1, options?.timeoutMs ?? DEFAULT_SEMANTIC_JUDGE_TIMEOUT_MS);
  const logger = options?.logger ?? createLogger({ module: 'crisis-semantic-judge' });
  const request = buildRequest(input, options?.maxHistoryTurns ?? DEFAULT_HISTORY_MAX_TURNS);

  const outcome = await invokePortWithTimeout(request, port, timeoutMs);
  const latencyMs = Math.max(0, now() - startMs);
  if (!outcome.ok) {
    const reason = classifyErrorReason(outcome.err, outcome.timedOut);
    logger.warn(
      { ...errorFields(outcome.err), reason, latencyMs, modelFamily: port.modelFamily },
      'Crisis semantic judge call failed'
    );
    return failResult(reason, latencyMs, port);
  }
  return finalizeJudgePayload(outcome.raw, latencyMs, port, logger, options?.calibrateConfidence);
}
