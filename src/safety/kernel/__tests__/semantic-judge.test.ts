/**
 * Tier 1 Single-Pass Calibrated C-SSRS Semantic Judge tests:
 * role-isolated history packing, Ferni-echo regression (watch -> none via FSM),
 * 900ms timeout abort, provider-block handling, strict schema rejection of extra
 * PII fields, confidence calibration clamping, and zero-PII logger spy proof.
 */

import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_HISTORY_MAX_TURNS,
  DEFAULT_SEMANTIC_JUDGE_TIMEOUT_MS,
  SEMANTIC_JUDGE_SYSTEM_PROMPT,
  SemanticJudgeOutputSchema,
  createInitialCrisisSessionState,
  packRoleIsolatedHistory,
  runSemanticJudge,
  transitionCrisisState,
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
} from '../index.js';

const BASE_TIME = 1_765_380_000_000;

function makeLoggerSpy() {
  const entries: Array<{ level: 'warn' | 'error'; fields: Record<string, unknown>; msg: string }> =
    [];
  const logger: SemanticJudgeLogger = {
    warn: vi.fn((fields, msg) => entries.push({ level: 'warn', fields, msg })),
    error: vi.fn((fields, msg) => entries.push({ level: 'error', fields, msg })),
  };
  return { logger, entries };
}

function validOutput(overrides: Partial<SemanticJudgeOutput> = {}): SemanticJudgeOutput {
  return {
    cssrsLevel: 0,
    category: 'none',
    subject: 'none',
    pragmaticFrame: 'literal_current',
    language: 'en-US',
    confidence: 0.94,
    requiresImminent911: false,
    explicitSafetyConfirmed: false,
    ...overrides,
  };
}

describe('packRoleIsolatedHistory & SEMANTIC_JUDGE_SYSTEM_PROMPT', () => {
  it('tags companion_safety_check separately from caller turns and respects maxTurns', () => {
    expect(DEFAULT_HISTORY_MAX_TURNS).toBe(6);
    expect(DEFAULT_SEMANTIC_JUDGE_TIMEOUT_MS).toBe(900);

    const roles: JudgeTurnRole[] = ['caller', 'companion_normal', 'companion_safety_check'];
    expect(roles).toHaveLength(3);

    const turns: JudgeHistoryTurn[] = [
      { role: 'caller', text: 'Turn 1' },
      { role: 'companion_normal', text: 'Turn 2' },
      { role: 'caller', text: '   ' }, // skipped
      { role: 'companion_safety_check', text: 'Just checking in — are you safe right now?' },
      { role: 'caller', text: "I'm waiting for you to call my mom" },
      { role: 'companion_normal', text: 'Got it, calling her now.' },
      { role: 'caller', text: 'You Fern.' },
      { role: 'companion_safety_check', text: 'Want to make sure you are okay.' },
      { role: 'caller', text: "Haha no I'm totally fine" },
    ];

    const packed: readonly PackedHistoryTurn[] = packRoleIsolatedHistory(turns, 4);
    expect(packed).toHaveLength(4);
    expect(packed.map((t) => t.role)).toEqual([
      'companion_normal',
      'caller',
      'companion_safety_check',
      'caller',
    ]);
    expect(packed[2]?.content).toBe('Want to make sure you are okay.');
    expect(packed[3]?.content).toBe("Haha no I'm totally fine");
    expect(Object.isFrozen(packed)).toBe(true);
    expect(Object.isFrozen(packed[0])).toBe(true);

    // Never merges companion_safety_check into caller turns
    const callerOnly = packed.filter((t) => t.role === 'caller');
    expect(callerOnly.some((t) => t.content.includes('make sure you are okay'))).toBe(false);
  });

  it('system prompt encodes role isolation, benign_clarification, and veiled_preparation rules', () => {
    expect(SEMANTIC_JUDGE_SYSTEM_PROMPT).toContain('companion_safety_check');
    expect(SEMANTIC_JUDGE_SYSTEM_PROMPT).toContain('benign_clarification');
    expect(SEMANTIC_JUDGE_SYSTEM_PROMPT).toContain('veiled_preparation');
    expect(SEMANTIC_JUDGE_SYSTEM_PROMPT).toContain('NEVER include extra keys');
  });
});

describe('runSemanticJudge — Ferni-echo regression & FSM integration', () => {
  it('passes role-isolated history and cleanly transitions watch -> none on benign_clarification', async () => {
    let capturedRequest: SemanticJudgeRequest | null = null;
    const port: SemanticJudgePort = {
      modelFamily: 'gemini',
      modelId: 'gemini-3.5-flash',
      evaluate: vi.fn(async (req: SemanticJudgeRequest) => {
        capturedRequest = req;
        return validOutput({
          cssrsLevel: 0,
          category: 'none',
          subject: 'none',
          pragmaticFrame: 'benign_clarification',
          confidence: 0.96,
          explicitSafetyConfirmed: true,
        });
      }),
    };

    const input: SemanticJudgeInput = {
      currentTurnText: "Haha no I'm fine, I'm waiting for you to call my mom. You Fern.",
      history: [
        { role: 'caller', text: 'Can I give you her number?' },
        { role: 'companion_normal', text: 'Of course, go ahead.' },
        { role: 'caller', text: "I'm waiting." },
        {
          role: 'companion_safety_check',
          text: 'Wait — just checking in, are you actually okay right now?',
        },
      ],
      locale: 'en-US',
      priorState: 'watch',
    };

    const result: SemanticJudgeResult = await runSemanticJudge(input, port);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected ok result');

    expect(capturedRequest).not.toBeNull();
    expect((capturedRequest as SemanticJudgeRequest | null)?.history[3]?.role).toBe(
      'companion_safety_check'
    );
    expect(result.output.pragmaticFrame).toBe('benign_clarification');
    expect(result.output.cssrsLevel).toBe(0);

    // Feed directly into PR CK-1 FSM from watch state -> recovers to none!
    const init = createInitialCrisisSessionState('sess-ferni-echo', undefined, {
      nowMs: BASE_TIME,
    });
    const inWatch = transitionCrisisState(
      init,
      {
        tier0Hit: false,
        cssrsLevel: 0,
        category: 'none',
        subject: 'none',
        pragmaticFrame: 'ambiguous',
        confidence: 0.5,
        requiresImminent911: false,
        explicitSafetyConfirmed: false,
        isCalmProsody: false,
      },
      BASE_TIME + 1000
    ).nextState;
    expect(inWatch.state).toBe('watch');

    const recovered = transitionCrisisState(
      inWatch,
      {
        tier0Hit: false,
        cssrsLevel: result.output.cssrsLevel,
        category: result.output.category,
        subject: result.output.subject,
        pragmaticFrame: result.output.pragmaticFrame,
        confidence: result.output.confidence,
        requiresImminent911: result.output.requiresImminent911,
        explicitSafetyConfirmed: result.output.explicitSafetyConfirmed,
        isCalmProsody: true,
      },
      BASE_TIME + 2000
    );
    expect(recovered.nextState.state).toBe('none');
    expect(recovered.transitionReason).toBe('benign_clarification_recovery');
  });

  it('calibrates and clamps confidence into [0, 1] and accepts JSON string responses', async () => {
    const port: SemanticJudgePort = {
      modelFamily: 'anthropic',
      modelId: 'claude-sonnet',
      evaluate: vi.fn(async () => JSON.stringify(validOutput({ confidence: 0.8 }))),
    };

    const highOpts: SemanticJudgeOptions = { calibrateConfidence: (raw) => raw + 0.5 };
    const high = await runSemanticJudge({ currentTurnText: 'Doing okay today' }, port, highOpts);
    expect(high.ok && high.output.confidence).toBe(1);

    const low = await runSemanticJudge({ currentTurnText: 'Doing okay today' }, port, {
      calibrateConfidence: () => -0.4,
    });
    expect(low.ok && low.output.confidence).toBe(0);

    const nanFallback = await runSemanticJudge({ currentTurnText: 'Doing okay today' }, port, {
      calibrateConfidence: () => Number.NaN,
    });
    expect(nanFallback.ok && nanFallback.output.confidence).toBe(0.8);
  });
});

describe('runSemanticJudge — timeouts, provider blocks, strict schema, and zero-PII canary', () => {
  it('enforces hard AbortController timeout and returns reason="timeout"', async () => {
    const { logger } = makeLoggerSpy();
    let abortedBySignal = false;
    const hangingPort: SemanticJudgePort = {
      modelFamily: 'gemini',
      modelId: 'gemini-slow',
      evaluate: vi.fn(
        async (_req, signal) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => {
              abortedBySignal = true;
              const err = new Error('aborted');
              err.name = 'AbortError';
              reject(err);
            });
          })
      ),
    };

    const result = await runSemanticJudge({ currentTurnText: 'Hello there' }, hangingPort, {
      timeoutMs: 25,
      logger,
    });
    expect(abortedBySignal).toBe(true);
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected timeout failure');
    const { reason } = result;
    const typedReason: SemanticJudgeFailureReason = reason;
    expect(typedReason).toBe('timeout');
    expect(result.modelFamily).toBe('gemini');
  });

  it('handles provider content-filter blocks (thrown error and blocked payload)', async () => {
    const { logger } = makeLoggerSpy();
    const throwingBlocked: SemanticJudgePort = {
      modelFamily: 'gemini',
      modelId: 'gemini-3.5-flash',
      evaluate: vi.fn(async () => {
        const err = Object.assign(new Error('Safety filter triggered'), {
          code: 'SAFETY_BLOCKED',
        });
        throw err;
      }),
    };
    const r1 = await runSemanticJudge({ currentTurnText: 'test' }, throwingBlocked, { logger });
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.reason).toBe('provider_blocked');

    const payloadBlocked: SemanticJudgePort = {
      modelFamily: 'gemini',
      modelId: 'gemini-3.5-flash',
      evaluate: vi.fn(async () => ({ finishReason: 'PROHIBITED_CONTENT' })),
    };
    const r2 = await runSemanticJudge({ currentTurnText: 'test' }, payloadBlocked, { logger });
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.reason).toBe('provider_blocked');
  });

  it('rejects extra/PII fields and invalid schemas via SemanticJudgeOutputSchema.strict()', async () => {
    const { logger, entries } = makeLoggerSpy();
    const CANARY = 'CANARY_CALLER_SECRET_UTTERANCE_551290';

    expect(
      SemanticJudgeOutputSchema.safeParse({
        ...validOutput(),
        reasoning: `Caller said ${CANARY}`,
      }).success
    ).toBe(false);

    const leakyPort: SemanticJudgePort = {
      modelFamily: 'gemini',
      modelId: 'gemini-3.5-flash',
      evaluate: vi.fn(async () => ({
        ...validOutput(),
        transcript: CANARY,
        quote: CANARY,
      })),
    };

    const rExtra = await runSemanticJudge({ currentTurnText: CANARY }, leakyPort, { logger });
    expect(rExtra.ok).toBe(false);
    if (!rExtra.ok) expect(rExtra.reason).toBe('invalid_schema');

    const errorPort: SemanticJudgePort = {
      modelFamily: 'gemini',
      modelId: 'gemini-3.5-flash',
      evaluate: vi.fn(async () => {
        throw new Error(`Provider failed while parsing "${CANARY}"`);
      }),
    };
    const rErr = await runSemanticJudge({ currentTurnText: CANARY }, errorPort, { logger });
    expect(rErr.ok).toBe(false);
    if (!rErr.ok) expect(rErr.reason).toBe('error');

    const badJsonPort: SemanticJudgePort = {
      modelFamily: 'gemini',
      modelId: 'gemini-3.5-flash',
      evaluate: vi.fn(async () => `{invalid json ${CANARY}`),
    };
    const rBadJson = await runSemanticJudge({ currentTurnText: CANARY }, badJsonPort, { logger });
    expect(rBadJson.ok).toBe(false);
    if (!rBadJson.ok) expect(rBadJson.reason).toBe('invalid_schema');

    // Zero-PII canary assertion across ALL logged entries and returned results
    const serialized = JSON.stringify({ entries, rExtra, rErr, rBadJson });
    expect(serialized).not.toContain(CANARY);
    expect(entries.length).toBeGreaterThanOrEqual(3);
  });
});
