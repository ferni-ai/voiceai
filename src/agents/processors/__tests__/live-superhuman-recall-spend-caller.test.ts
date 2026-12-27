/**
 * PROACTIVE_BUDGET: a recall trigger spends the call's one proactive slot and its 24 h cooldown
 * only on a turn that uses it. The superhuman builder runs under a 50 ms budget, and a builder
 * that misses it is not stopped: it keeps running and its result is dropped. A spend inside the
 * builder or its read would mute a trigger Ferni never said and block every other asker.
 *
 * Both turn builders run for real (the pattern of crisis-history-site-caller.test.ts). The recall
 * engine is a fake. The real superhuman builder runs alone (it names the trigger it surfaced) and
 * under each turn builder with a read slower than the budget; the other rows swap in a builder
 * that returns at once, to fix what the turn receives.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const engine = vi.hoisted(() => ({ detect: vi.fn(), record: vi.fn() }));
vi.mock('../../../intelligence/triggers/recall-trigger-engine.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  detectRecallTriggers: (...args: unknown[]) => engine.detect(...args),
  recordTriggerSurfaced: (id: string) => engine.record(id),
}));

type Built = Promise<unknown>;
const builder = vi.hoisted(() => ({
  fake: undefined as undefined | (() => Built),
  last: undefined as undefined | Built,
}));
vi.mock('../live-superhuman-injections.js', async (orig) => {
  const real = await orig<typeof import('../live-superhuman-injections.js')>();
  return {
    ...real,
    buildLiveSuperhumanInjections: vi.fn(
      (ctx: Parameters<typeof real.buildLiveSuperhumanInjections>[0]) => {
        builder.last = builder.fake ? builder.fake() : real.buildLiveSuperhumanInjections(ctx);
        return builder.last;
      }
    ),
  };
});

const superhuman = await import('../live-superhuman-injections.js');
const budget = await import('../../../memory/recall/proactive-budget.js');
const risk = await import('../../../services/safety/crisis-call-risk.js');
const turnProcessor = await import('../turn-processor/context-injections.js');
const legacyBuilder = await import('../context-injection-builder.js');

const TRIGGER = {
  id: 'trigger-anniversary-1',
  type: 'anniversary',
  suggestion: 'A year ago today they started the new job.',
  confidence: 0.9,
  priority: 80,
};
const SURFACING = { shouldSurface: true, bestTrigger: TRIGGER, triggers: [TRIGGER] };

const RECALL_LINE = {
  category: 'superhuman_recall',
  content: 'recall',
  priority: 80,
  source: 'trigger-anniversary-1',
};
const OTHER_LINE = { category: 'superhuman_joy', content: 'joy', priority: 71 };
const SIGNALS = {
  commitmentDetected: false,
  valuesConflict: false,
  capacityWarning: false,
  insideJokeOpportunity: false,
  voiceDistressDetected: false,
  predictiveInsight: false,
};

/** A superhuman builder that returns at once with a surfaced trigger. */
function surfacingBuilder(): Built {
  return Promise.resolve({
    injections: [RECALL_LINE, OTHER_LINE],
    signals: SIGNALS,
    processingTimeMs: 1,
  });
}

/** Turn 3: the recall read runs (every third turn). */
const args = (services: Record<string, unknown>) =>
  [
    {
      services,
      userData: { turnCount: 3 },
      persona: { id: 'ferni', name: 'Ferni' },
      userText: 'we went back to the lake this weekend',
      logger: { debug() {}, info() {}, warn() {}, error() {} },
    },
    { analysis: { intent: 'chat', emotion: 'neutral', topics: [] }, currentTopic: undefined },
    { primary: 'calm', intensity: 0.2, valence: 0.2, distressLevel: 0 },
    { length: { guidance: 'Keep it short.' } },
    { needsReinforcement: false },
    null,
    undefined,
    {},
  ] as never as Parameters<typeof turnProcessor.buildContextInjections>;

const categories = (result: { injections: Array<{ category: string }> }) =>
  result.injections.map((i) => i.category).filter((c) => c.startsWith('superhuman_'));

beforeEach(() => {
  vi.stubEnv('PROACTIVE_BUDGET', 'on');
  engine.detect.mockResolvedValue(SURFACING);
  builder.fake = surfacingBuilder;
  builder.last = undefined;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  budget.clearProactiveSlots();
  risk.resetCrisisCallRisk();
});

describe('the real superhuman builder', () => {
  it('names the trigger behind its recall line, and spends nothing itself', async () => {
    builder.fake = undefined;

    const result = await superhuman.buildLiveSuperhumanInjections({
      userId: 'uid-builder',
      sessionId: 'call-builder',
      userText: 'we went back to the lake this weekend',
      emotionalState: { primary: 'calm', intensity: 0.2, valence: 0.2, distressLevel: 0 },
      analysis: { topics: { detected: ['lake'] } },
      turnCount: 3,
      totalConversations: 0,
    } as never);

    const recall = result.injections.find((i) => i.category === 'superhuman_recall');
    expect(recall?.source).toBe(TRIGGER.id);
    expect(budget.peekProactiveSlot('call-builder')).toBeUndefined();
    expect(engine.record).not.toHaveBeenCalled();
  }, 20_000);
});

describe.each([
  ['turn-processor/context-injections.ts', turnProcessor.buildContextInjections],
  ['context-injection-builder.ts', legacyBuilder.buildContextInjections],
])('%s: a recall trigger is spent only on a turn that uses it', (_site, build) => {
  it('a builder that misses its budget spends nothing, though its read surfaced a trigger', async () => {
    builder.fake = undefined;
    engine.detect.mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve(SURFACING), 200);
        })
    );

    const result = await build(...args({ sessionId: 'call-late', userId: 'uid-late' }));
    await builder.last;

    expect(engine.detect).toHaveBeenCalledTimes(1);
    expect(categories(result)).not.toContain('superhuman_recall');
    expect(budget.peekProactiveSlot('call-late')).toBeUndefined();
    expect(engine.record).not.toHaveBeenCalled();
  }, 20_000);

  it('a turn that uses the result keeps the line, takes the slot and records the cooldown', async () => {
    const result = await build(...args({ sessionId: 'call-used', userId: 'uid-used' }));

    expect(categories(result)).toEqual(['superhuman_recall', 'superhuman_joy']);
    expect(budget.peekProactiveSlot('call-used')).toBe('recall-trigger');
    expect(engine.record.mock.calls).toEqual([[TRIGGER.id]]);
  }, 20_000);

  it('a slot another asker holds drops the recall line and records nothing', async () => {
    expect(budget.claimProactiveSlot('call-held', 'caller-card').ok).toBe(true);

    const result = await build(...args({ sessionId: 'call-held', userId: 'uid-held' }));

    expect(categories(result)).toEqual(['superhuman_joy']);
    expect(budget.peekProactiveSlot('call-held')).toBe('caller-card');
    expect(engine.record).not.toHaveBeenCalled();
  }, 20_000);

  it('crisis risk on the call drops the recall line: no claim, no cooldown', async () => {
    risk.noteCrisisRisk('call-risk');

    const result = await build(...args({ sessionId: 'call-risk', userId: 'uid-risk' }));

    expect(categories(result)).toEqual(['superhuman_joy']);
    expect(budget.peekProactiveSlot('call-risk')).toBe('safety');
    expect(engine.record).not.toHaveBeenCalled();
  }, 20_000);

  it('a turn with no session surfaces it without claiming a shared slot', async () => {
    const result = await build(...args({ userId: 'uid-no-session' }));

    expect(categories(result)).toEqual(['superhuman_recall', 'superhuman_joy']);
    expect(budget.peekProactiveSlot('unknown')).toBeUndefined();
    expect(engine.record.mock.calls).toEqual([[TRIGGER.id]]);
  }, 20_000);

  it('flag off: the line stays and nothing is spent', async () => {
    vi.stubEnv('PROACTIVE_BUDGET', 'off');

    const result = await build(...args({ sessionId: 'call-off', userId: 'uid-off' }));

    expect(categories(result)).toEqual(['superhuman_recall', 'superhuman_joy']);
    expect(budget.peekProactiveSlot('call-off')).toBeUndefined();
    expect(engine.record).not.toHaveBeenCalled();
  }, 20_000);
});
