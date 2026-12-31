/** Quoting any earlier call through the live hook (RECALL_EVERY_CALL). Everything is invented. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SaidStore } from '../../../memory/index.js';
import type { RetrievalEmbedder } from '../../../memory/recall/semantic-recall.js';
import { createMemoryRecall } from '../memory-recall-hook.js';

vi.mock('../../../memory/recall/forget.js', async (original) => ({
  ...(await original<typeof import('../../../memory/recall/forget.js')>()),
  forgottenTopicsOrNull: async () => [],
}));

const LINE = 'You would love the book called The Glass Lighthouse.';
const embed: RetrievalEmbedder = async (texts) =>
  texts.map((t) => (/\bbook\b/i.test(t) ? [1, 0, 0] : [0, 0, 1]));

function saidStore() {
  const turns = [{ id: 't0', who: 'ferni' as const, text: LINE }];
  const store: SaidStore = {
    indexed: vi.fn(async () => []),
    callIds: vi.fn(async () => ['c1']),
    call: async () => ({ id: 'c1', at: '2026-01-05T18:00:00.000Z', turns }),
    turn: async () => turns[0],
    save: vi.fn(async () => undefined),
    remove: async () => undefined,
  };
  return store;
}

const QUESTION = 'what was that book you told me about';

async function onCall(store: SaidStore) {
  const recall = createMemoryRecall({
    userId: 'u-said-hook',
    store: { facts: async () => [], summaries: async () => [] },
    ledgerStore: { save: async () => undefined, recent: async () => [] },
    checkIns: async () => [],
    semantic: true,
    episodes: false,
    saidStore: store,
    embed,
  });
  await recall.ready;
  recall.noteFor('hey there');
  return {
    /** The question as a new turn, heard twice: matching and reading happen in between. */
    ask: async (): Promise<string> => {
      recall.newTurn();
      const early = recall.noteFor(QUESTION);
      await new Promise((r) => {
        setTimeout(r, 0);
      });
      return [early, recall.noteFor(QUESTION)].join('\n');
    },
  };
}

describe('every earlier call in the live hook', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('quotes what Ferni said, with the flag on', { timeout: 15_000 }, async () => {
    vi.stubEnv('RECALL_EVERY_CALL', 'on');
    const { ask } = await onCall(saidStore());
    // The index loads behind the call, in no fixed time
    await vi.waitFor(
      async () => expect(await ask()).toContain(`you said, not them) "${LINE}"`),
      10_000
    );
  });

  it.each(['off', undefined])('reads and saves nothing when the flag is %s', async (value) => {
    vi.stubEnv('RECALL_EVERY_CALL', value);
    const store = saidStore();
    const { ask } = await onCall(store);
    await new Promise((r) => {
      setTimeout(r, 50);
    });
    expect(await ask()).not.toContain('Glass Lighthouse');
    expect(store.indexed).not.toHaveBeenCalled();
    expect(store.callIds).not.toHaveBeenCalled();
    expect(store.save).not.toHaveBeenCalled();
  });
});
