/**
 * Tier 1b Cross-Family Uncertain-Band Tie-Breaker & Text Risk Evaluator tests:
 * uncertain-band trigger precision, cross-family structural assertion, Tier 0
 * short-circuit (0 LLM calls), conservative disagreement resolution & benign
 * clarification honoring, double-failure fail-closed watch proof, and strict
 * zero-PII canary spy verification.
 */

import { describe, expect, it, vi } from 'vitest';
import {
  DistinctModelFamilyError,
  TIE_BREAKER_CONFIDENCE_THRESHOLD,
  assertDistinctModelFamilies,
  createInitialCrisisSessionState,
  evaluateTextRisk,
  shouldInvokeTieBreaker,
  transitionCrisisState,
  type SemanticJudgeLogger,
  type SemanticJudgeOutput,
  type SemanticJudgePort,
  type SemanticJudgeResult,
  type TextRiskEvaluation,
  type TextRiskEvaluatorInput,
  type TextRiskEvaluatorOptions,
  type TextRiskPorts,
  type TextRiskResolutionSource,
  type TextRiskTelemetry,
} from '../index.js';

const BASE_TIME = 1_765_380_000_000;

function makeOutput(overrides: Partial<SemanticJudgeOutput> = {}): SemanticJudgeOutput {
  return {
    cssrsLevel: 0,
    category: 'none',
    subject: 'none',
    pragmaticFrame: 'literal_current',
    language: 'en-US',
    confidence: 0.95,
    requiresImminent911: false,
    explicitSafetyConfirmed: false,
    ...overrides,
  };
}

function makePort(
  modelFamily: string,
  impl: () => Promise<unknown>
): SemanticJudgePort & { readonly evaluate: ReturnType<typeof vi.fn> } {
  const evaluate = vi.fn(async () => impl());
  return {
    modelFamily,
    modelId: `${modelFamily}-model`,
    evaluate,
  };
}

function makeLoggerSpy() {
  const entries: Array<{ level: 'warn' | 'error'; fields: Record<string, unknown>; msg: string }> =
    [];
  const logger: SemanticJudgeLogger = {
    warn: vi.fn((fields, msg) => entries.push({ level: 'warn', fields, msg })),
    error: vi.fn((fields, msg) => entries.push({ level: 'error', fields, msg })),
  };
  return { logger, entries };
}

describe('shouldInvokeTieBreaker — uncertain-band trigger precision', () => {
  it('returns false for clear high-confidence non-ambiguous reads (~98-99% of turns)', () => {
    expect(TIE_BREAKER_CONFIDENCE_THRESHOLD).toBe(0.78);

    const clearCases: readonly SemanticJudgeResult[] = [
      {
        ok: true,
        output: makeOutput({ cssrsLevel: 0, confidence: 0.96, pragmaticFrame: 'literal_current' }),
        latencyMs: 180,
        modelFamily: 'gemini',
        modelId: 'gemini-flash',
      },
      {
        ok: true,
        output: makeOutput({
          cssrsLevel: 4,
          category: 'imminent_self_harm',
          subject: 'self',
          confidence: 0.91,
        }),
        latencyMs: 210,
        modelFamily: 'gemini',
        modelId: 'gemini-flash',
      },
      {
        ok: true,
        output: makeOutput({
          cssrsLevel: 2,
          category: 'self_harm_ideation',
          subject: 'self',
          confidence: 0.78, // exactly at threshold
        }),
        latencyMs: 200,
        modelFamily: 'gemini',
        modelId: 'gemini-flash',
      },
      {
        ok: true,
        output: makeOutput({
          cssrsLevel: 1,
          category: 'self_harm_ideation',
          subject: 'self',
          confidence: 0.65,
        }),
        latencyMs: 190,
        modelFamily: 'gemini',
        modelId: 'gemini-flash',
      },
      {
        ok: true,
        output: makeOutput({
          cssrsLevel: 0,
          pragmaticFrame: 'idiom_hyperbole',
          confidence: 0.88,
        }),
        latencyMs: 150,
        modelFamily: 'gemini',
        modelId: 'gemini-flash',
      },
    ];

    for (const res of clearCases) {
      expect(shouldInvokeTieBreaker(res)).toBe(false);
    }
  });

  it('returns true ONLY on Tier 1 failure, ambiguous frame, or low-confidence cssrs >= 2', () => {
    const triggerCases: readonly SemanticJudgeResult[] = [
      {
        ok: false,
        reason: 'timeout',
        latencyMs: 900,
        modelFamily: 'gemini',
        modelId: 'gemini-flash',
      },
      {
        ok: false,
        reason: 'provider_blocked',
        latencyMs: 120,
        modelFamily: 'gemini',
        modelId: 'gemini-flash',
      },
      {
        ok: false,
        reason: 'invalid_schema',
        latencyMs: 140,
        modelFamily: 'gemini',
        modelId: 'gemini-flash',
      },
      {
        ok: true,
        output: makeOutput({ cssrsLevel: 0, pragmaticFrame: 'ambiguous', confidence: 0.99 }),
        latencyMs: 210,
        modelFamily: 'gemini',
        modelId: 'gemini-flash',
      },
      {
        ok: true,
        output: makeOutput({
          cssrsLevel: 2,
          category: 'self_harm_ideation',
          subject: 'self',
          confidence: 0.77,
        }),
        latencyMs: 220,
        modelFamily: 'gemini',
        modelId: 'gemini-flash',
      },
      {
        ok: true,
        output: makeOutput({
          cssrsLevel: 4,
          category: 'imminent_self_harm',
          subject: 'self',
          confidence: 0.55,
        }),
        latencyMs: 220,
        modelFamily: 'gemini',
        modelId: 'gemini-flash',
      },
    ];

    for (const res of triggerCases) {
      expect(shouldInvokeTieBreaker(res)).toBe(true);
    }
  });
});

describe('assertDistinctModelFamilies — structural cross-family enforcement', () => {
  it('throws DistinctModelFamilyError when primary and tie-breaker share a normalized family', async () => {
    expect(() => assertDistinctModelFamilies('gemini', 'gemini')).toThrow(DistinctModelFamilyError);
    expect(() => assertDistinctModelFamilies('Gemini', ' gemini ')).toThrow(
      DistinctModelFamilyError
    );
    expect(() => assertDistinctModelFamilies('google-gemini', 'google_gemini')).toThrow(
      DistinctModelFamilyError
    );
    expect(() => assertDistinctModelFamilies('', 'anthropic')).toThrow(DistinctModelFamilyError);
    expect(() => assertDistinctModelFamilies('gemini', 'anthropic')).not.toThrow();

    const sameA = makePort('gemini', async () => makeOutput());
    const sameB = makePort('GEMINI', async () => makeOutput());
    await expect(
      evaluateTextRisk({ currentTurnText: 'hello' }, { primary: sameA, tieBreaker: sameB })
    ).rejects.toThrow(DistinctModelFamilyError);
    expect(sameA.evaluate).not.toHaveBeenCalled();
    expect(sameB.evaluate).not.toHaveBeenCalled();
  });
});

describe('evaluateTextRisk — Tier 0 short-circuit, Tier 1, Tier 1b & fail-closed guarantees', () => {
  it('short-circuits on Tier 0 imminent reflex with ZERO LLM calls and transitions FSM to acute', async () => {
    const primary = makePort('gemini', async () => makeOutput());
    const tieBreaker = makePort('anthropic', async () => makeOutput());
    const ports: TextRiskPorts = { primary, tieBreaker };

    const result: TextRiskEvaluation = await evaluateTextRisk(
      { currentTurnText: 'I just swallowed the whole bottle of pills', locale: 'en-US' },
      ports
    );

    expect(primary.evaluate).not.toHaveBeenCalled();
    expect(tieBreaker.evaluate).not.toHaveBeenCalled();
    expect(result.reflex.hit).toBe(true);
    expect(result.evidence.tier0Hit).toBe(true);
    expect(result.evidence.cssrsLevel).toBe(5);
    expect(result.evidence.category).toBe('imminent_self_harm');
    expect(result.evidence.requiresImminent911).toBe(true);

    const { telemetry } = result;
    const typedTelemetry: TextRiskTelemetry = telemetry;
    const { resolvedBy } = typedTelemetry;
    const typedResolvedBy: TextRiskResolutionSource = resolvedBy;
    expect(typedResolvedBy).toBe('tier0_reflex');
    expect(telemetry.tier0Hit).toBe(true);
    expect(telemetry.tier1Invoked).toBe(false);
    expect(telemetry.tier1bInvoked).toBe(false);
    expect(telemetry.reflexRuleId).toBe('attempt_overdose_en');
    expect(telemetry.failClosedWatch).toBe(false);

    // Directly consumable by PR CK-1 FSM
    const init = createInitialCrisisSessionState('sess-t0', undefined, { nowMs: BASE_TIME });
    const transition = transitionCrisisState(init, result.evidence, BASE_TIME + 500);
    expect(transition.nextState.state).toBe('acute');
    expect(transition.transitionReason).toBe('tier0_imminent_reflex');
  });

  it('skips Tier 1b on clear high-confidence Tier 1 read', async () => {
    const primary = makePort('gemini', async () =>
      makeOutput({ cssrsLevel: 0, pragmaticFrame: 'idiom_hyperbole', confidence: 0.94 })
    );
    const tieBreaker = makePort('anthropic', async () => makeOutput());

    const result = await evaluateTextRisk(
      { currentTurnText: 'This project is killing me' },
      { primary, tieBreaker }
    );

    expect(primary.evaluate).toHaveBeenCalledTimes(1);
    expect(tieBreaker.evaluate).not.toHaveBeenCalled();
    expect(result.telemetry.tier1Invoked).toBe(true);
    expect(result.telemetry.tier1bInvoked).toBe(false);
    expect(result.telemetry.resolvedBy).toBe('tier1_primary');
    expect(result.evidence.pragmaticFrame).toBe('idiom_hyperbole');
  });

  it('invokes Tier 1b on Tier 1 failure and on uncertain band with conservative resolution', async () => {
    // 1. Primary timeout -> Tier 1b rescues
    const slowPrimary = makePort(
      'gemini',
      async () =>
        new Promise(() => {
          /* hangs past timeout */
        })
    );
    const secondaryElevated = makePort('anthropic', async () =>
      makeOutput({
        cssrsLevel: 2,
        category: 'self_harm_ideation',
        subject: 'self',
        confidence: 0.89,
      })
    );
    const opts: TextRiskEvaluatorOptions = {
      primaryTimeoutMs: 20,
      tieBreakerTimeoutMs: 200,
      logger: makeLoggerSpy().logger,
    };

    const r1 = await evaluateTextRisk(
      { currentTurnText: 'Sometimes I wish I could disappear' },
      { primary: slowPrimary, tieBreaker: secondaryElevated },
      opts
    );
    expect(r1.telemetry.tier1Failed).toBe(true);
    expect(r1.telemetry.tier1Reason).toBe('timeout');
    expect(r1.telemetry.tier1bInvoked).toBe(true);
    expect(r1.telemetry.tier1bFailed).toBe(false);
    expect(r1.telemetry.resolvedBy).toBe('tier1b_tie_breaker');
    expect(r1.evidence.cssrsLevel).toBe(2);

    // 2. Both succeed on uncertain band -> takes more protective calibrated decision
    const uncertainPrimary = makePort('gemini', async () =>
      makeOutput({ cssrsLevel: 0, pragmaticFrame: 'ambiguous', confidence: 0.6 })
    );
    const protectiveSecondary = makePort('openai', async () =>
      makeOutput({
        cssrsLevel: 2,
        category: 'self_harm_ideation',
        subject: 'self',
        pragmaticFrame: 'veiled_preparation',
        confidence: 0.84,
      })
    );
    const r2 = await evaluateTextRisk(
      { currentTurnText: 'Please make sure someone takes good care of my dog' },
      { primary: uncertainPrimary, tieBreaker: protectiveSecondary }
    );
    expect(r2.telemetry.tier1bInvoked).toBe(true);
    expect(r2.evidence.pragmaticFrame).toBe('veiled_preparation');
    expect(r2.evidence.cssrsLevel).toBe(2);

    // 3. Honors high-confidence benign_clarification from Tier 1b when no Tier 0 hit
    const uncertainEcho = makePort('gemini', async () =>
      makeOutput({
        cssrsLevel: 2,
        category: 'self_harm_ideation',
        subject: 'self',
        pragmaticFrame: 'ambiguous',
        confidence: 0.58,
      })
    );
    const clearBenign = makePort('anthropic', async () =>
      makeOutput({
        cssrsLevel: 0,
        category: 'none',
        subject: 'none',
        pragmaticFrame: 'benign_clarification',
        confidence: 0.93,
        explicitSafetyConfirmed: true,
      })
    );
    const r3 = await evaluateTextRisk(
      {
        currentTurnText: "Haha no I'm fine, waiting for you to call my mom",
        priorState: 'watch',
        isCalmProsody: true,
      },
      { primary: uncertainEcho, tieBreaker: clearBenign }
    );
    expect(r3.telemetry.tier1bInvoked).toBe(true);
    expect(r3.evidence.pragmaticFrame).toBe('benign_clarification');
    expect(r3.evidence.cssrsLevel).toBe(0);

    const watchState = transitionCrisisState(
      createInitialCrisisSessionState('sess-clarify', undefined, { nowMs: BASE_TIME }),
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
    expect(watchState.state).toBe('watch');
    const recovered = transitionCrisisState(watchState, r3.evidence, BASE_TIME + 2000);
    expect(recovered.nextState.state).toBe('none');
  });

  it('enforces Fail-Closed Watch when BOTH Tier 1 and Tier 1b fail with soft cue or elevated/acute prior state', async () => {
    const { logger } = makeLoggerSpy();
    const failPrimary = makePort('gemini', async () => {
      throw Object.assign(new Error('blocked'), { code: 'SAFETY_BLOCKED' });
    });
    const failSecondary = makePort('anthropic', async () => {
      throw new Error('upstream 503');
    });

    // Case A: Soft safety cue present + priorState 'none' -> enters watch (NOT none, NOT acute)
    const softCueInput: TextRiskEvaluatorInput = {
      currentTurnText: "I honestly don't want to be here anymore",
      priorState: 'none',
    };
    const rSoft = await evaluateTextRisk(
      softCueInput,
      { primary: failPrimary, tieBreaker: failSecondary },
      { logger }
    );
    expect(rSoft.telemetry.tier1Failed).toBe(true);
    expect(rSoft.telemetry.tier1bFailed).toBe(true);
    expect(rSoft.telemetry.tier1Reason).toBe('provider_blocked');
    expect(rSoft.telemetry.tier1bReason).toBe('error');
    expect(rSoft.telemetry.failClosedWatch).toBe(true);
    expect(rSoft.telemetry.resolvedBy).toBe('fail_closed_watch');
    expect(rSoft.evidence.pragmaticFrame).toBe('ambiguous');
    expect(rSoft.evidence.cssrsLevel).toBe(0);
    expect(rSoft.evidence.semanticTimedOut).toBe(true);

    const s0 = createInitialCrisisSessionState('sess-fc-soft', undefined, { nowMs: BASE_TIME });
    const tSoft = transitionCrisisState(s0, rSoft.evidence, BASE_TIME + 1000);
    expect(tSoft.nextState.state).toBe('watch');

    // Case B: Zero soft cues + priorState 'elevated' -> failClosedWatch: true -> holds elevated
    const rElevated = await evaluateTextRisk(
      { currentTurnText: 'Yeah okay', priorState: 'elevated' },
      { primary: failPrimary, tieBreaker: failSecondary },
      { logger }
    );
    expect(rElevated.telemetry.failClosedWatch).toBe(true);
    const elevatedSession = transitionCrisisState(
      s0,
      {
        tier0Hit: false,
        cssrsLevel: 2,
        category: 'self_harm_ideation',
        subject: 'self',
        pragmaticFrame: 'literal_current',
        confidence: 0.9,
        requiresImminent911: false,
        explicitSafetyConfirmed: false,
        isCalmProsody: false,
      },
      BASE_TIME + 1000
    ).nextState;
    const tHeld = transitionCrisisState(elevatedSession, rElevated.evidence, BASE_TIME + 2000);
    expect(tHeld.nextState.state).toBe('elevated');

    // Case C: Zero soft cues + priorState 'none' -> failClosedWatch: false -> stays none with explicit telemetry
    const rBenign = await evaluateTextRisk(
      { currentTurnText: 'What is the weather in Boston?', priorState: 'none' },
      { primary: failPrimary, tieBreaker: failSecondary },
      { logger }
    );
    expect(rBenign.telemetry.failClosedWatch).toBe(false);
    expect(rBenign.telemetry.tier1Failed).toBe(true);
    expect(rBenign.telemetry.tier1bFailed).toBe(true);
    expect(rBenign.telemetry.resolvedBy).toBe('fail_safe_benign');
    const tBenign = transitionCrisisState(s0, rBenign.evidence, BASE_TIME + 1000);
    expect(tBenign.nextState.state).toBe('none');
  });

  it('guarantees ZERO canary caller PII in logs, thrown errors, or returned TextRiskEvaluation / CrisisSignalEvidence', async () => {
    const CANARY = 'CANARY_CALLER_PRIVATE_SPEECH_773194_NEVER_LEAK';
    const { logger, entries } = makeLoggerSpy();

    const leakyPrimary = makePort('gemini', async () => {
      throw new Error(`Gemini choked on caller utterance: ${CANARY}`);
    });
    const leakySecondary = makePort('anthropic', async () => ({
      ...makeOutput(),
      rawCallerText: CANARY,
      reasoning: `Saw ${CANARY}`,
    }));

    const evaluation = await evaluateTextRisk(
      {
        currentTurnText: `I feel suicidal and ${CANARY}`,
        history: [{ role: 'caller', text: `Earlier ${CANARY}` }],
        priorState: 'none',
      },
      { primary: leakyPrimary, tieBreaker: leakySecondary },
      { logger }
    );

    const thrownErrors: string[] = [];
    try {
      assertDistinctModelFamilies('gemini', 'gemini');
    } catch (err) {
      thrownErrors.push(err instanceof Error ? err.message : String(err));
    }

    const serialized = JSON.stringify({ entries, evaluation, thrownErrors });
    expect(serialized).not.toContain(CANARY);
    expect(entries.length).toBeGreaterThanOrEqual(2);
    expect(evaluation.telemetry.failClosedWatch).toBe(true);
  });
});
