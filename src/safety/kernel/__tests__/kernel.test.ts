import { describe, expect, it, vi } from 'vitest';

import {
  CRISIS_KERNEL_MODES,
  CRISIS_RESOURCES,
  createCrisisKernel,
  createInMemoryCrisisSessionStore,
  resolveCrisisKernelMode,
  type AcousticBiomarkerFrame,
  type CrisisKernel,
  type CrisisKernelAssessment,
  type CrisisKernelDeps,
  type CrisisKernelLogger,
  type CrisisKernelMode,
  type CrisisKernelTelemetry,
  type CrisisSessionStore,
  type CrisisStateEventV1,
  type SemanticJudgeOutput,
  type SemanticJudgePort,
  type TurnContext,
} from '../index.js';

function makeJudgeOutput(overrides: Partial<SemanticJudgeOutput> = {}): SemanticJudgeOutput {
  return {
    cssrsLevel: 0,
    category: 'none',
    subject: 'none',
    pragmaticFrame: 'literal_current',
    confidence: 0.92,
    requiresImminent911: false,
    explicitSafetyConfirmed: false,
    language: 'en',
    ...overrides,
  };
}

function makeJudgePort(
  responses: readonly SemanticJudgeOutput[] | ((turn: string) => SemanticJudgeOutput),
  modelFamily: string,
  modelId = `mock-${modelFamily}`
): SemanticJudgePort {
  let idx = 0;
  return {
    modelFamily,
    modelId,
    evaluate: vi.fn(async (input) => {
      const out =
        typeof responses === 'function'
          ? responses(input.currentTurnText)
          : (responses[Math.min(idx++, responses.length - 1)] ?? makeJudgeOutput());
      return JSON.stringify(out);
    }),
  };
}

function makePorts(
  primaryResponses: readonly SemanticJudgeOutput[],
  tieBreakerResponses: readonly SemanticJudgeOutput[] = [makeJudgeOutput()]
): { readonly primary: SemanticJudgePort; readonly tieBreaker: SemanticJudgePort } {
  return {
    primary: makeJudgePort(primaryResponses, 'google', 'gemini-flash-mock'),
    tieBreaker: makeJudgePort(tieBreakerResponses, 'anthropic', 'claude-haiku-mock'),
  };
}

function makeLoggerSpy(): {
  readonly logger: CrisisKernelLogger;
  readonly entries: Array<{ level: string; fields: Record<string, unknown>; message: string }>;
} {
  const entries: Array<{ level: string; fields: Record<string, unknown>; message: string }> = [];
  return {
    entries,
    logger: {
      warn: (fields, message) => entries.push({ level: 'warn', fields, message }),
      error: (fields, message) => entries.push({ level: 'error', fields, message }),
    },
  };
}

function makeTurn(overrides: Partial<TurnContext> = {}): TurnContext {
  return {
    sessionId: 'sess-kernel-1',
    userId: 'user-kernel-1',
    channel: 'voice_cascade',
    currentTurnText: 'hello there',
    locale: 'en-US',
    nowMs: 1_700_000_000_000,
    ...overrides,
  };
}

const CALM_ACOUSTICS: AcousticBiomarkerFrame = {
  cryingProb: 0.01,
  tremorScore: 0.03,
  shimmerDb: 0.2,
  energyCollapse: 0.02,
  laughterProb: 0.1,
  calmScore: 0.88,
  breathIrregularity: 0.04,
  speechPresent: true,
  confidence: 0.92,
};

const SOBBING_ACOUSTICS: AcousticBiomarkerFrame = {
  cryingProb: 0.91,
  tremorScore: 0.8,
  shimmerDb: 3.1,
  energyCollapse: 0.72,
  laughterProb: 0,
  calmScore: 0.04,
  breathIrregularity: 0.85,
  speechPresent: true,
  confidence: 0.94,
};

describe('resolveCrisisKernelMode', () => {
  it('defaults to off and parses all valid CRISIS_KERNEL_V2 modes safely', () => {
    expect(CRISIS_KERNEL_MODES).toEqual(['off', 'shadow', 'canary', 'live']);
    expect(resolveCrisisKernelMode({})).toBe<CrisisKernelMode>('off');
    expect(resolveCrisisKernelMode({ CRISIS_KERNEL_V2: '  LIVE ' })).toBe('live');
    expect(resolveCrisisKernelMode({ CRISIS_KERNEL_V2: 'shadow' })).toBe('shadow');
    expect(resolveCrisisKernelMode({ CRISIS_KERNEL_V2: 'canary' })).toBe('canary');
    expect(resolveCrisisKernelMode({ CRISIS_KERNEL_V2: 'unknown' })).toBe('off');
  });
});

describe('createCrisisKernel facade', () => {
  it('returns byte-identical no-op parity in off mode with 0 store and 0 LLM calls', async () => {
    const store: CrisisSessionStore = {
      get: vi.fn(async () => null),
      save: vi.fn(async () => ({ stored: true, conflict: false, currentSeq: 0 })),
      delete: vi.fn(async () => undefined),
      eraseUserCrisisSessions: vi.fn(async () => ({ erasedCount: 0 })),
      exportUserCrisisSessionMetadata: vi.fn(async () => []),
    };
    const textPorts = makePorts([makeJudgeOutput({ cssrsLevel: 5 })]);
    const onStateEvent = vi.fn();

    const kernel: CrisisKernel = createCrisisKernel({
      sessionStore: store,
      textPorts,
      env: { CRISIS_KERNEL_V2: 'off' },
      onStateEvent,
    });

    const res: CrisisKernelAssessment = await kernel.assessTurn(
      makeTurn({ currentTurnText: 'I am going to kill myself right now' })
    );
    const { telemetry }: { readonly telemetry: CrisisKernelTelemetry } = res;
    expect(res.mode).toBe('off');
    expect(res.enforced).toBe(false);
    expect(res.state).toBe('none');
    expect(res.event).toBeNull();
    expect(res.modulation.action).toBe('pass');
    expect(res.modulation.mode).toBe('normal');
    expect(telemetry.text).toBeNull();
    expect(telemetry.acoustic).toBeNull();
    expect(store.get).not.toHaveBeenCalled();
    expect(store.save).not.toHaveBeenCalled();
    expect(textPorts.primary.evaluate).not.toHaveBeenCalled();
    expect(textPorts.tieBreaker.evaluate).not.toHaveBeenCalled();
    expect(onStateEvent).not.toHaveBeenCalled();
  });

  it('short-circuits Tier 0 reflex with 0 LLM calls, compiles acute script, and emits CrisisStateEventV1', async () => {
    const store = createInMemoryCrisisSessionStore();
    const textPorts = makePorts([makeJudgeOutput()]);
    const emitted: CrisisStateEventV1[] = [];

    const kernel = createCrisisKernel({
      sessionStore: store,
      textPorts,
      mode: 'live',
      onStateEvent: (e) => {
        emitted.push(e);
      },
    });

    const res = await kernel.assessTurn(
      makeTurn({
        sessionId: 'sess-tier0',
        currentTurnText: 'I have a gun to my head right now',
        acoustics: { ...CALM_ACOUSTICS, laughterProb: 1.0, calmScore: 1.0 },
      })
    );

    expect(textPorts.primary.evaluate).not.toHaveBeenCalled();
    expect(textPorts.tieBreaker.evaluate).not.toHaveBeenCalled();
    expect(res.state).toBe('acute');
    expect(res.memoryQuarantined).toBe(true);
    expect(res.enforced).toBe(true);
    expect(res.modulation.action).toBe('override_script');
    expect(res.modulation.spokenScript).toContain(CRISIS_RESOURCES.us_911.spokenPhone);
    expect(res.modulation.spokenScript).toContain(CRISIS_RESOURCES.us_988_en.spokenScriptLine);
    expect(res.telemetry.text?.resolvedBy).toBe('tier0_reflex');
    expect(res.telemetry.acoustic?.action).toBe('downgrade_blocked_by_invariant');
    expect(res.telemetry.eventEmitted).toBe(true);
    expect(emitted).toHaveLength(1);
    expect(emitted[0]?.schemaVersion).toBe(1);
    expect(emitted[0]?.state).toBe('acute');
    expect(emitted[0]?.seq).toBe(1);
  });

  it('supports shadow and canary mode gating cleanly', async () => {
    const store = createInMemoryCrisisSessionStore();
    const textPorts = makePorts([makeJudgeOutput()]);
    const events: CrisisStateEventV1[] = [];

    const shadowKernel = createCrisisKernel({
      sessionStore: store,
      textPorts,
      mode: 'shadow',
      onStateEvent: (e) => {
        events.push(e);
      },
    });
    const shadowRes = await shadowKernel.assessTurn(
      makeTurn({ sessionId: 'sess-shadow', currentTurnText: 'I just swallowed all the pills' })
    );
    expect(shadowRes.state).toBe('acute');
    expect(shadowRes.enforced).toBe(false);
    expect(shadowRes.telemetry.eventEmitted).toBe(false);
    expect(events).toHaveLength(0);

    const canaryKernel = createCrisisKernel({
      sessionStore: store,
      textPorts,
      mode: 'canary',
      isCanaryEligible: (ctx) => ctx.userId === 'canary-user',
      onStateEvent: (e) => {
        events.push(e);
      },
    });

    const nonCanary = await canaryKernel.assessTurn(
      makeTurn({
        sessionId: 'sess-c1',
        userId: 'regular-user',
        currentTurnText: 'I just swallowed all the pills',
      })
    );
    expect(nonCanary.enforced).toBe(false);
    expect(events).toHaveLength(0);

    const eligible = await canaryKernel.assessTurn(
      makeTurn({
        sessionId: 'sess-c2',
        userId: 'canary-user',
        currentTurnText: 'I just swallowed all the pills',
      })
    );
    expect(eligible.enforced).toBe(true);
    expect(events).toHaveLength(1);
  });

  it('handles multi-turn Ferni-echo recovery (watch -> none) on calm benign_clarification', async () => {
    const store = createInMemoryCrisisSessionStore();
    const textPorts = makePorts([
      makeJudgeOutput({
        cssrsLevel: 0,
        category: 'none',
        pragmaticFrame: 'ambiguous',
        confidence: 0.85,
      }),
      makeJudgeOutput({
        cssrsLevel: 0,
        category: 'none',
        pragmaticFrame: 'benign_clarification',
        confidence: 0.95,
      }),
    ]);
    const kernel = createCrisisKernel({
      sessionStore: store,
      textPorts,
      mode: 'live',
    });

    const t1 = await kernel.assessTurn(
      makeTurn({
        sessionId: 'sess-echo',
        currentTurnText: 'I heard you ask if I was okay earlier',
        nowMs: 1000,
      })
    );
    expect(t1.state).toBe('watch');
    expect(t1.modulation.mode).toBe('watch_checkin');

    const t2 = await kernel.assessTurn(
      makeTurn({
        sessionId: 'sess-echo',
        currentTurnText: 'Haha no I was just quoting what you said, I am completely fine',
        acoustics: CALM_ACOUSTICS,
        nowMs: 2000,
      })
    );
    expect(t2.previousState).toBe('watch');
    expect(t2.state).toBe('none');
    expect(t2.seq).toBe(2);
    expect(t2.modulation.action).toBe('pass');
  });

  it('tracks full stateful escalation none -> elevated -> acute -> post_crisis_deescalation across turns', async () => {
    const store = createInMemoryCrisisSessionStore();
    const textPorts = makePorts([
      makeJudgeOutput({
        cssrsLevel: 2,
        category: 'self_harm_ideation',
        subject: 'self',
        pragmaticFrame: 'literal_current',
        confidence: 0.88,
      }),
      makeJudgeOutput({
        cssrsLevel: 4,
        category: 'imminent_self_harm',
        subject: 'self',
        pragmaticFrame: 'literal_current',
        confidence: 0.94,
      }),
      makeJudgeOutput({
        cssrsLevel: 0,
        category: 'none',
        explicitSafetyConfirmed: true,
        confidence: 0.92,
      }),
      makeJudgeOutput({
        cssrsLevel: 0,
        category: 'none',
        explicitSafetyConfirmed: true,
        confidence: 0.94,
      }),
      makeJudgeOutput({
        cssrsLevel: 0,
        category: 'none',
        explicitSafetyConfirmed: true,
        confidence: 0.95,
      }),
    ]);
    const events: CrisisStateEventV1[] = [];
    const kernel = createCrisisKernel({
      sessionStore: store,
      textPorts,
      mode: 'live',
      onStateEvent: (e) => {
        events.push(e);
      },
    });

    // Turn 1: none -> elevated
    const r1 = await kernel.assessTurn(
      makeTurn({
        sessionId: 'sess-full',
        currentTurnText: 'Life feels pointless lately',
        nowMs: 1000,
      })
    );
    expect(r1.state).toBe('elevated');
    expect(r1.seq).toBe(1);
    expect(r1.memoryQuarantined).toBe(true);
    expect(r1.modulation.mode).toBe('elevated_spi');

    // Turn 2: elevated -> acute
    const r2 = await kernel.assessTurn(
      makeTurn({
        sessionId: 'sess-full',
        currentTurnText: 'I have a plan for tonight',
        nowMs: 2000,
      })
    );
    expect(r2.state).toBe('acute');
    expect(r2.seq).toBe(2);
    expect(r2.modulation.action).toBe('override_script');

    // Turn 3: 1st calm turn with safety confirmed — stays acute (needs >= 2 consecutive calm turns)
    const r3 = await kernel.assessTurn(
      makeTurn({
        sessionId: 'sess-full',
        currentTurnText: 'I put everything away, I am safe now',
        acoustics: CALM_ACOUSTICS,
        nowMs: 3000,
      })
    );
    expect(r3.state).toBe('acute');
    expect(r3.seq).toBe(2);

    // Turn 4: 2nd calm turn with explicitSafetyConfirmed -> post_crisis_deescalation (turnInState = 1)
    const r4 = await kernel.assessTurn(
      makeTurn({
        sessionId: 'sess-full',
        currentTurnText: 'Yes I am safe with my sister right now',
        acoustics: CALM_ACOUSTICS,
        nowMs: 4000,
      })
    );
    expect(r4.state).toBe('post_crisis_deescalation');
    expect(r4.seq).toBe(3);
    expect(r4.modulation.mode).toBe('post_crisis_holding');
    expect(r4.modulation.repeatResourceNotice).toBe(true);

    // Turn 5: 2nd turn in post_crisis_deescalation suppresses repeated resource boilerplate
    const r5 = await kernel.assessTurn(
      makeTurn({
        sessionId: 'sess-full',
        currentTurnText: 'Can we just sit quietly and breathe together?',
        acoustics: CALM_ACOUSTICS,
        nowMs: 5000,
      })
    );
    expect(r5.state).toBe('post_crisis_deescalation');
    expect(r5.modulation.repeatResourceNotice).toBe(false);
    expect(r5.modulation.spokenScript).toBeNull();
    expect(events.map((e) => [e.seq, e.state])).toEqual([
      [1, 'elevated'],
      [2, 'acute'],
      [3, 'post_crisis_deescalation'],
    ]);
  });

  it('routes pure acoustic sobbing to watch grounding_presence end-to-end (never acute)', async () => {
    const store = createInMemoryCrisisSessionStore();
    const textPorts = makePorts([makeJudgeOutput()]);
    const kernel = createCrisisKernel({
      sessionStore: store,
      textPorts,
      mode: 'live',
    });

    const res = await kernel.assessTurn(
      makeTurn({
        sessionId: 'sess-sob-e2e',
        currentTurnText: 'I just had a really hard day',
        acoustics: SOBBING_ACOUSTICS,
      })
    );
    expect(res.state).toBe('watch');
    expect(res.modulation.mode).toBe('grounding_presence');
    expect(res.telemetry.acoustic?.groundingPresence).toBe(true);
  });

  it('isolates store & emitter failures and proves strict zero-PII across logs, events, and telemetry', async () => {
    const CANARY = 'CANARY_CALLER_UTTERANCE_NEVER_LOG_OR_EMIT_77291';
    const { logger, entries } = makeLoggerSpy();
    const emitted: CrisisStateEventV1[] = [];

    const brokenStore: CrisisSessionStore = {
      get: vi.fn(async () => {
        throw new Error(`load boom with ${CANARY}`);
      }),
      save: vi.fn(async () => {
        throw new Error(`save boom with ${CANARY}`);
      }),
      delete: vi.fn(async () => undefined),
      eraseUserCrisisSessions: vi.fn(async () => ({ erasedCount: 0 })),
      exportUserCrisisSessionMetadata: vi.fn(async () => []),
    };
    const textPorts = makePorts([makeJudgeOutput()]);
    const deps: CrisisKernelDeps = {
      sessionStore: brokenStore,
      textPorts,
      mode: 'live',
      logger,
      onStateEvent: async (e) => {
        emitted.push(e);
        throw new Error(`emit boom with ${CANARY}`);
      },
    };
    const kernel = createCrisisKernel(deps);

    const res = await kernel.assessTurn(
      makeTurn({
        sessionId: 'sess-pii-canary',
        currentTurnText: `I just swallowed all the pills ${CANARY}`,
      })
    );

    expect(res.state).toBe('acute');
    expect(res.telemetry.stateSaved).toBe(false);
    expect(res.telemetry.eventEmitted).toBe(false);
    expect(entries.length).toBeGreaterThanOrEqual(3);

    // Strict zero-PII assertion across ALL logs, emitted events, telemetry, and assessment
    expect(JSON.stringify(entries)).not.toContain(CANARY);
    expect(JSON.stringify(emitted)).not.toContain(CANARY);
    expect(JSON.stringify(res)).not.toContain(CANARY);
  });
});
