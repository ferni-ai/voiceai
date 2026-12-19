/**
 * Recall triggers under the per-call proactive budget (live-superhuman-reads.ts).
 *
 * With PROACTIVE_BUDGET off the read is what it was before the budget: no slot is touched, and
 * the engine's 24 h per-trigger cooldown is never recorded. With the flag on, a surfacing trigger
 * takes the call's one proactive slot and records its cooldown; a held slot surfaces nothing.
 * The budget is the real one; only the trigger engine is a fake.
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
const { startLiveSuperhumanReads } = await import('../live-superhuman-reads.js');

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

  it('with the slot free, surfaces once, takes the slot and records the cooldown', async () => {
    expect(budget.peekProactiveSlot('call-free')).toBeUndefined();

    await expect(recallFor('call-free')).resolves.toBe(SURFACING);

    expect(budget.peekProactiveSlot('call-free')).toBe('recall-trigger');
    expect(recordTriggerSurfaced.mock.calls).toEqual([['trigger-anniversary-1']]);
  });

  it('with the slot held, surfaces nothing, reads no triggers and records nothing', async () => {
    expect(budget.claimProactiveSlot('call-held', 'caller-card').ok).toBe(true);

    await expect(recallFor('call-held')).resolves.toBeNull();

    expect(detectRecallTriggers).not.toHaveBeenCalled();
    expect(recordTriggerSurfaced).not.toHaveBeenCalled();
  });

  it('takes one slot per call: a second surfacing trigger on the same call is dropped', async () => {
    await expect(recallFor('call-once')).resolves.toBe(SURFACING);

    await expect(recallFor('call-once')).resolves.toBeNull();

    expect(recordTriggerSurfaced).toHaveBeenCalledTimes(1);
    expect(budget.peekProactiveSlot('call-once')).toBe('recall-trigger');
  });
});
