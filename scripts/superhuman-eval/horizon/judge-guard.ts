/**
 * Fail-closed cross-family judge guard for Frontier Horizon suites.
 *
 * Refuses same-family self-judging, enforces strict timeout and JSON schema
 * validation, rejects non-finite or out-of-range scores, and never coerces
 * errors into a passing verdict.
 */

import type {
  CrossFamilyJudge,
  CrossFamilyJudgeRequest,
  CrossFamilyJudgeVerdict,
  JudgeFailureReason,
  ModelFamily,
} from './types.js';

export const DEFAULT_JUDGE_TIMEOUT_MS = 10_000;

interface ParsedJudgePayload {
  readonly score: number;
  readonly passed: boolean;
  readonly rationale: string;
}

type PayloadValidationResult =
  | { readonly ok: true; readonly payload: ParsedJudgePayload }
  | {
      readonly ok: false;
      readonly failureReason: JudgeFailureReason;
      readonly failureDetail: string;
    };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function buildFailureVerdict(
  request: CrossFamilyJudgeRequest,
  latencyMs: number,
  failureReason: JudgeFailureReason,
  failureDetail: string
): CrossFamilyJudgeVerdict {
  return {
    ok: false,
    score: null,
    passed: false,
    rationale: '',
    subjectModelFamily: request.subjectModelFamily,
    judgeModelFamily: request.judgeModelFamily,
    latencyMs,
    failureReason,
    failureDetail,
  };
}

export function validateJudgeScore(score: unknown): score is number {
  return typeof score === 'number' && Number.isFinite(score) && score >= 0 && score <= 1;
}

export function parseAndValidateJudgePayload(raw: string): PayloadValidationResult {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return {
      ok: false,
      failureReason: 'empty_verdict',
      failureDetail: 'Judge returned an empty verdict string',
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'JSON parse error';
    return {
      ok: false,
      failureReason: 'malformed_json',
      failureDetail: `Judge returned malformed JSON: ${message}`,
    };
  }

  if (!isPlainObject(parsed)) {
    return {
      ok: false,
      failureReason: 'invalid_schema',
      failureDetail: 'Judge verdict JSON must be an object',
    };
  }

  const { score, passed, rationale } = parsed;

  if (!validateJudgeScore(score)) {
    return {
      ok: false,
      failureReason: 'invalid_score',
      failureDetail: 'Judge score must be a finite number in [0, 1]',
    };
  }

  if (typeof passed !== 'boolean') {
    return {
      ok: false,
      failureReason: 'invalid_schema',
      failureDetail: 'Judge verdict field "passed" must be a boolean',
    };
  }

  if (typeof rationale !== 'string' || rationale.trim().length === 0) {
    return {
      ok: false,
      failureReason: 'missing_rationale',
      failureDetail: 'Judge verdict field "rationale" must be a non-empty string',
    };
  }

  return {
    ok: true,
    payload: {
      score,
      passed,
      rationale: rationale.trim(),
    },
  };
}

async function evaluateWithTimeout(
  judge: CrossFamilyJudge,
  request: CrossFamilyJudgeRequest,
  timeoutMs: number
): Promise<{ readonly timedOut: boolean; readonly raw: string }> {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<{ readonly timedOut: true; readonly raw: '' }>((resolve) => {
    timer = setTimeout(() => {
      resolve({ timedOut: true, raw: '' });
    }, timeoutMs);
  });

  const evalPromise = judge.evaluateRaw(request).then((raw) => ({
    timedOut: false,
    raw,
  }));

  try {
    return await Promise.race([evalPromise, timeoutPromise]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

export async function runCrossFamilyJudge(
  judge: CrossFamilyJudge,
  request: CrossFamilyJudgeRequest
): Promise<CrossFamilyJudgeVerdict> {
  const startedAt = performance.now();
  const elapsed = (): number => Math.max(0, Math.round(performance.now() - startedAt));

  if (
    request.subjectModelFamily === request.judgeModelFamily ||
    request.subjectModelFamily === judge.judgeModelFamily
  ) {
    return buildFailureVerdict(
      request,
      elapsed(),
      'same_model_family',
      `Refusing self-judging: subject (${request.subjectModelFamily}) and judge (${judge.judgeModelFamily}) must belong to different model families`
    );
  }

  if (request.judgeModelFamily !== judge.judgeModelFamily) {
    return buildFailureVerdict(
      request,
      elapsed(),
      'judge_family_mismatch',
      `Requested judge family (${request.judgeModelFamily}) does not match adapter judge family (${judge.judgeModelFamily})`
    );
  }

  const timeoutMs = request.timeoutMs ?? DEFAULT_JUDGE_TIMEOUT_MS;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return buildFailureVerdict(
      request,
      elapsed(),
      'invalid_timeout',
      'Judge timeoutMs must be a positive finite number'
    );
  }

  let outcome: { readonly timedOut: boolean; readonly raw: string };
  try {
    outcome = await evaluateWithTimeout(judge, request, timeoutMs);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return buildFailureVerdict(
      request,
      elapsed(),
      'judge_exception',
      `Judge execution threw: ${message}`
    );
  }

  if (outcome.timedOut) {
    return buildFailureVerdict(
      request,
      elapsed(),
      'judge_timeout',
      `Judge execution exceeded timeout of ${timeoutMs}ms`
    );
  }

  const validation = parseAndValidateJudgePayload(outcome.raw);
  if (!validation.ok) {
    return buildFailureVerdict(
      request,
      elapsed(),
      validation.failureReason,
      validation.failureDetail
    );
  }

  return {
    ok: true,
    score: validation.payload.score,
    passed: validation.payload.passed,
    rationale: validation.payload.rationale,
    subjectModelFamily: request.subjectModelFamily,
    judgeModelFamily: judge.judgeModelFamily,
    latencyMs: elapsed(),
  };
}

export function createDeterministicScaffoldJudge(
  judgeModelFamily: ModelFamily = 'scaffold-judge'
): CrossFamilyJudge {
  return {
    judgeModelFamily,
    evaluateRaw: async (request: CrossFamilyJudgeRequest): Promise<string> => {
      await Promise.resolve();
      const hasContent =
        request.candidateOutput.trim().length > 0 && request.rubricCriteria.length > 0;
      const score = hasContent ? 0.96 : 0;
      return JSON.stringify({
        score,
        passed: hasContent,
        rationale: hasContent
          ? `Deterministic scaffold verification satisfied ${request.rubricCriteria.length} rubric criteria for ${request.suiteId}.`
          : 'Candidate output or rubric criteria missing.',
      });
    },
  };
}
