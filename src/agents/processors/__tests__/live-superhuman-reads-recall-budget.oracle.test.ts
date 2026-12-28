/**
 * Recall triggers under the per-call proactive budget (live-superhuman-reads.ts).
 *
 * With PROACTIVE_BUDGET off the read is what it was before the budget: no slot is touched, and
 * the engine's 24 h per-trigger cooldown is never recorded. With the flag on, a held slot or
 * crisis risk on the call surfaces nothing, and the read itself spends neither the slot nor the
 * cooldown: the builder may miss its time budget, so the turn spends them on a result it uses
 * (spendSurfacedRecall; its callers are pinned in live-superhuman-recall-spend-caller.test.ts).
 * The budget and the crisis risk are the real ones; only the trigger engine is a fake.
 *
 * spendSurfacedRecall decides whether a recall line reaches the turn's context, so the
 * context-fact census counts it as a memory builder: its rows are the oracle rows (the line kept
 * is the builder's own, and the cooldown recorded is for the trigger it names) and the
 * unknown-omitted rows (a spend that cannot be made drops the line, never keeps it unspent).
 * scripts/context-facts/__tests__/inventory.test.ts requires both describe blocks per builder.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const detectRecallTriggers = vi.fn();
const recordTriggerSurfaced = vi.fn();
vi.mock('../../../intelligence/triggers/recall-trigger-engine.js', () => ({
  detectRecallTriggers: (...args: unknown[]) => detectRecallTriggers(...args),
  recordTriggerSurfaced: (id: string) => recordTriggerSurfaced(id),
}));
vi.mock('../../../memory/index.js', async () => {
  const budget = await import('../../../memory/recall/proactive-budget.js');
  return {
    claimProactiveSlot: vi.fn(budget.claimProactiveSlot),
    peekProactiveSlot: vi.fn(budget.peekProactiveSlot),
  };
});

const memory = await import('../../../memory/index.js');
const budget = await import('../../../memory/recall/proactive-budget.js');
const risk = await import('../../../services/safety/crisis-call-risk.js');
const { spendSurfacedRecall, startLiveSuperhumanReads } =
  await import('../live-superhuman-reads.js');

/** A trigger the engine wants surfaced. */
const SURFACING = {
  shouldSurface: true,
  bestTrigger: { id: 'trigger-anniversary-1' },
  triggers: [{ id: 'trigger-anniversary-1' }],
};

/** Turn 3: only the recall read applies (calm, few conversations). */
function recallFor(sessionId: string) {
  return startLiveSuperhumanReads({
    userId: 'u1',
    sessionId,
    userText: 'we went back to the lake this weekend',
    emotionalState: { primary: 'calm', intensity: 0.2, valence: 0.2, distressLevel: 0 },
    analysis: { topics: { detected: ['lake'] } },
    turnCount: 3,
    totalConversations: 0,
  } as unknown as Parameters<typeof startLiveSuperhumanReads>[0]).recall;
}

beforeEach(() => {
  detectRecallTriggers.mockResolvedValue(SURFACING);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  budget.clearProactiveSlots();
  risk.resetCrisisCallRisk();
});

describe('recall triggers with PROACTIVE_BUDGET off', () => {
  beforeEach(() => {
    vi.stubEnv('PROACTIVE_BUDGET', 'off');
  });

  it('surfaces as before: no slot claimed, no cooldown recorded', async () => {
    await expect(recallFor('call-off')).resolves.toBe(SURFACING);

    expect(recordTriggerSurfaced).not.toHaveBeenCalled();
    expect(memory.claimProactiveSlot).not.toHaveBeenCalled();
    expect(budget.peekProactiveSlot('call-off')).toBeUndefined();
  });

  it('ignores a slot another asker holds and still records no cooldown', async () => {
    expect(budget.claimProactiveSlot('call-off-held', 'caller-card').ok).toBe(true);

    await expect(recallFor('call-off-held')).resolves.toBe(SURFACING);

    expect(recordTriggerSurfaced).not.toHaveBeenCalled();
  });
});

describe('recall triggers with PROACTIVE_BUDGET on', () => {
  beforeEach(() => {
    vi.stubEnv('PROACTIVE_BUDGET', 'on');
  });

  it('with the slot free, surfaces but spends nothing: no slot taken, no cooldown', async () => {
    expect(budget.peekProactiveSlot('call-free')).toBeUndefined();

    await expect(recallFor('call-free')).resolves.toBe(SURFACING);

    expect(budget.peekProactiveSlot('call-free')).toBeUndefined();
    expect(memory.claimProactiveSlot).not.toHaveBeenCalled();
    expect(recordTriggerSurfaced).not.toHaveBeenCalled();
  });

  it('with the slot held, surfaces nothing, reads no triggers and records nothing', async () => {
    expect(budget.claimProactiveSlot('call-held', 'caller-card').ok).toBe(true);

    await expect(recallFor('call-held')).resolves.toBeNull();

    expect(detectRecallTriggers).not.toHaveBeenCalled();
    expect(recordTriggerSurfaced).not.toHaveBeenCalled();
  });

  it('with crisis risk on the call, surfaces nothing: no claim, no cooldown', async () => {
    risk.noteCrisisRisk('call-risk');

    await expect(recallFor('call-risk')).resolves.toBeNull();

    expect(detectRecallTriggers).not.toHaveBeenCalled();
    expect(memory.claimProactiveSlot).not.toHaveBeenCalled();
    expect(recordTriggerSurfaced).not.toHaveBeenCalled();
    expect(budget.peekProactiveSlot('call-risk')).toBe('safety');
  });
});

const RECALL_LINE = {
  category: 'superhuman_recall',
  content: 'recall',
  priority: 80,
  source: 'trigger-anniversary-1',
} as const;
const OTHER_LINE = { category: 'superhuman_joy', content: 'joy', priority: 71 } as const;

/** A builder result that surfaced trigger-anniversary-1. */
function surfaced(): Parameters<typeof spendSurfacedRecall>[0] {
  return {
    injections: [RECALL_LINE, OTHER_LINE],
    signals: {
      commitmentDetected: false,
      valuesConflict: false,
      capacityWarning: false,
      insideJokeOpportunity: false,
      voiceDistressDetected: false,
      predictiveInsight: false,
    },
    processingTimeMs: 3,
  };
}

describe('oracle: spendSurfacedRecall', () => {
  it('flag off: the result is unchanged and nothing is spent', async () => {
    vi.stubEnv('PROACTIVE_BUDGET', 'off');
    const result = surfaced();

    await expect(spendSurfacedRecall(result, 'call-off')).resolves.toBe(result);

    expect(memory.claimProactiveSlot).not.toHaveBeenCalled();
    expect(recordTriggerSurfaced).not.toHaveBeenCalled();
  });

  describe('flag on', () => {
    beforeEach(() => {
      vi.stubEnv('PROACTIVE_BUDGET', 'on');
    });

    it('a free slot: the recall line stays, the slot is taken and the cooldown recorded', async () => {
      const spent = await spendSurfacedRecall(surfaced(), 'call-spend');

      expect(spent.injections).toEqual([RECALL_LINE, OTHER_LINE]);
      expect(budget.peekProactiveSlot('call-spend')).toBe('recall-trigger');
      expect(recordTriggerSurfaced.mock.calls).toEqual([['trigger-anniversary-1']]);
    });

    it('no session: surfaced and its cooldown recorded, with no slot claimed', async () => {
      const spent = await spendSurfacedRecall(surfaced(), undefined);

      expect(spent.injections).toEqual([RECALL_LINE, OTHER_LINE]);
      expect(memory.claimProactiveSlot).not.toHaveBeenCalled();
      expect(recordTriggerSurfaced.mock.calls).toEqual([['trigger-anniversary-1']]);
    });

    it('a result with no recall line (the fallback) spends nothing', async () => {
      const fallback = { ...surfaced(), injections: [OTHER_LINE] };

      await expect(spendSurfacedRecall(fallback, 'call-fallback')).resolves.toBe(fallback);

      expect(budget.peekProactiveSlot('call-fallback')).toBeUndefined();
      expect(recordTriggerSurfaced).not.toHaveBeenCalled();
    });
  });
});

describe('unknown omitted: spendSurfacedRecall', () => {
  beforeEach(() => {
    vi.stubEnv('PROACTIVE_BUDGET', 'on');
  });

  it('one slot per call: a second trigger on the same call is dropped, not recorded', async () => {
    await spendSurfacedRecall(surfaced(), 'call-once');

    const second = await spendSurfacedRecall(surfaced(), 'call-once');

    expect(second.injections).toEqual([OTHER_LINE]);
    expect(recordTriggerSurfaced).toHaveBeenCalledTimes(1);
  });

  it('crisis risk noted after the read: the recall line is dropped, no claim, no cooldown', async () => {
    risk.noteCrisisRisk('call-late-risk');

    const spent = await spendSurfacedRecall(surfaced(), 'call-late-risk');

    expect(spent.injections).toEqual([OTHER_LINE]);
    expect(budget.peekProactiveSlot('call-late-risk')).toBe('safety');
    expect(recordTriggerSurfaced).not.toHaveBeenCalled();
  });

  it('a cooldown that cannot be recorded drops the recall line', async () => {
    recordTriggerSurfaced.mockImplementationOnce(() => {
      throw new Error('store down');
    });

    const spent = await spendSurfacedRecall(surfaced(), 'call-store-down');

    expect(spent.injections).toEqual([OTHER_LINE]);
    expect(recordTriggerSurfaced).toHaveBeenCalledTimes(1);
  });
});
