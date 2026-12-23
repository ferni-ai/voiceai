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

async function ask(store: SaidStore): Promise<string> {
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
  const settle = async () =>
    new Promise((r) => {
      setTimeout(r, 20);
    });
  await recall.ready;
  await settle();
  recall.noteFor('hey there');
  recall.newTurn();
  const question = 'what was that book you told me about';
  const early = recall.noteFor(question);
  await settle();
  return [early, recall.noteFor(question)].join('\n');
}

describe('every earlier call in the live hook', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('quotes what Ferni said, with the flag on', async () => {
    vi.stubEnv('RECALL_EVERY_CALL', 'on');
    expect(await ask(saidStore())).toContain(`you said) "${LINE}"`);
  });

  it.each(['off', undefined])('reads and saves nothing when the flag is %s', async (value) => {
    vi.stubEnv('RECALL_EVERY_CALL', value);
    const store = saidStore();
    expect(await ask(store)).not.toContain('Glass Lighthouse');
    expect(store.indexed).not.toHaveBeenCalled();
    expect(store.callIds).not.toHaveBeenCalled();
    expect(store.save).not.toHaveBeenCalled();
  });
});
