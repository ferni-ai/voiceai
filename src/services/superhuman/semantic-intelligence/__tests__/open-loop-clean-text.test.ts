/**
 * OPEN_LOOP_CLEAN_TEXT where it takes effect: which loops processUserTextForLoops
 * stores, and the follow-up line each stored loop is given.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sets: Array<Record<string, unknown>> = [];
const insights: string[] = [];

vi.mock('../../firestore-utils.js', () => {
  const query = {
    where: () => query,
    orderBy: () => query,
    limit: () => query,
    get: async () => ({ docs: [] }),
    doc: () => ({
      set: async (d: Record<string, unknown>) => void sets.push(d),
      update: async () => undefined,
    }),
  };
  return {
    getFirestoreDb: () => ({ collection: () => ({ doc: () => ({ collection: () => query }) }) }),
    cleanForFirestore: <T>(v: T) => v,
  };
});
vi.mock('../../../data-layer/hooks/coaching-hooks.js', () => ({
  onCoachingInsightChange: vi.fn(),
}));
vi.mock('../insight-broker.js', () => ({
  createInsight: vi.fn(
    async (_uid: string, i: { insight: string }) => void insights.push(i.insight)
  ),
}));

const { processUserTextForLoops, clearLoopCache } = await import('../open-loops.js');

const USER = 'user-clean-text';
const JUNK = 'I need to um';
const REAL = "I'm going to paint my fence";

async function say(...lines: string[]): Promise<void> {
  for (const line of lines) await processUserTextForLoops(USER, line, {});
}

beforeEach(() => {
  sets.length = 0;
  insights.length = 0;
  clearLoopCache();
});
afterEach(() => vi.unstubAllEnvs());

describe('processUserTextForLoops', () => {
  it('flag unset: stores both loops, each with the old line word for word', async () => {
    vi.stubEnv('OPEN_LOOP_CLEAN_TEXT', undefined);
    await say(JUNK, REAL);

    expect(sets.map((s) => s.content)).toEqual([JUNK, REAL]);
    expect(insights).toEqual([
      'You said you needed to i need to um. Did you get to that?',
      "You mentioned you were going to i'm going to paint my fence. How did that go?",
    ]);
  });

  it('flag on: stores only the real loop, with the clean line', async () => {
    vi.stubEnv('OPEN_LOOP_CLEAN_TEXT', 'on');
    await say(JUNK, REAL);

    expect(sets.map((s) => s.content)).toEqual([REAL]);
    expect(insights).toEqual([
      'You mentioned you were going to paint your fence. How did that go?',
    ]);
  });
});
