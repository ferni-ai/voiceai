/** When a shared phrase comes back (SHARED_WORDS): on its subject, once, and never after hard news. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import {
  noteCrisisRisk,
  resetCrisisCallRisk,
  trackCrisisRead,
} from '../../../services/safety/crisis-call-risk.js';
import type { RetrievalEmbedder } from '../../../memory/recall/semantic-recall.js';
import { callIsGrave } from '../../integrations/presence-heavy.js';
import { createMemoryRecall } from '../memory-recall-hook.js';
import { createSharedBits } from '../shared-bits.js';

const ON = { SHARED_WORDS: 'on' };
const phrase = (bit: string) => ({
  bit,
  quote: `that is what we call ${bit}`,
  speaker: 'user' as const,
  when: ['collar', 'vet'],
});
const cone = phrase('cone life');
const desk = phrase('the junk drawer');
const joke = {
  bit: 'the mushroom thing',
  quote: 'the fungus incident in the risotto',
  speaker: 'user' as const,
};
const index = (...margins: Array<[string, number]>) => ({ matches: () => new Map(margins) });
const near = (bit: { bit: string }, margin: number) => index([`bit:${bit.bit}`, margin]);
/** Sessions on either side of "about half the calls" */
const sessions = Array.from({ length: 200 }, (_, i) => `session-${i}`);
const offers = (id: string, env = ON) => createSharedBits(id, env).items([cone]).length > 0;
const [no = ''] = sessions.filter((id) => !offers(id));
/** A call that may use a phrase: a new one for each test, since what a call has had is kept */
const calls = sessions.filter((id) => offers(id));
let yes = '';
beforeEach(() => {
  yes = calls.pop() ?? '';
});

afterEach(() => {
  vi.unstubAllEnvs();
  resetCrisisCallRisk();
});

describe('createSharedBits', () => {
  it('offers a phrase on about half the calls, and none with the flag off', () => {
    const share = sessions.filter((id) => offers(id)).length / sessions.length;
    expect(share).toBeGreaterThan(0.4);
    expect(share).toBeLessThan(0.6);
    expect(sessions.some((id) => offers(id, { SHARED_WORDS: 'off' }))).toBe(false);
  });

  it('indexes a phrase by its line and the words of its subject, never a joke', () => {
    expect(createSharedBits(yes, ON).items([joke, cone])).toEqual([
      { id: 'bit:cone life', text: 'cone life. that is what we call cone life (collar, vet)' },
    ]);
  });

  it('waits for the subject: 0.16, or 0.08 on the search model of the one store', () => {
    const pick = (margin: number, env: Record<string, string> = ON) =>
      createSharedBits(yes, env).forTurn([cone], 'She hates her collar', near(cone, margin));
    expect(pick(0.15)).toEqual([]);
    expect(pick(0.16)).toEqual([cone]);
    const oneStore = { ...ON, ONE_STORE_VECTORS: 'on', MEMORY_ONE_STORE: 'on' };
    expect(pick(0.07, oneStore)).toEqual([]);
    expect(pick(0.08, oneStore)).toEqual([cone]);
  });

  it('gives the nearest phrase alone, ahead of a joke, once a call whoever is speaking', () => {
    const matches = index(['bit:cone life', 0.2], ['bit:the junk drawer', 0.3]);
    const text = 'The fungus is back in my risotto';
    const bits = createSharedBits(yes, ON);
    expect(bits.forTurn([joke, cone, desk], text, matches)).toEqual([desk]);
    bits.offered();
    expect(bits.forTurn([joke, cone, desk], text, matches)).toEqual([]);
    expect(createSharedBits(yes, ON).forTurn([cone], text, matches)).toEqual([]); // a handoff
  });

  it('gives none on the other half of the calls, however near its subject', () => {
    expect(createSharedBits(no, ON).forTurn([cone], 'Her collar', near(cone, 0.9))).toEqual([]);
  });

  it('asks the index for every phrase near enough, however near another memory is', () => {
    const matches = vi.fn(() => new Map<string, number>());
    createSharedBits(yes, ON).forTurn([cone], 'Her collar', { matches });
    expect(matches).toHaveBeenCalledWith({ minMargin: 0.16, nearBest: Infinity, max: Infinity });
  });

  it('never matches a phrase on words alone, and jokes still come back on theirs', () => {
    const bits = createSharedBits(yes, ON);
    expect(bits.forTurn([cone], 'we call that cone life', index())).toEqual([]);
    expect(bits.forTurn([cone, joke], 'fungus in my risotto')).toEqual([joke]);
  });

  it('brings nothing back once the caller has said something hard, also after a handoff', () => {
    const about = near(cone, 0.3);
    expect(createSharedBits(yes, ON).forTurn([cone], 'Her collar', about)).toEqual([cone]);
    createSharedBits(yes, ON).heard('My dad died last night.');
    expect(createSharedBits(yes, ON).forTurn([cone], 'Her collar', about)).toEqual([]);
    expect(createSharedBits(yes, ON).forTurn([joke], 'fungus in my risotto')).toEqual([]);
  });

  it.each(['he hits me when the cone life starts', "I can't go on with this cone life"])(
    'leaves a phrase out of recall when its line was a hard one: "%s"',
    (quote) => {
      expect(createSharedBits(yes, ON).items([{ ...cone, quote }, desk])).toEqual(
        createSharedBits(yes, ON).items([desk])
      );
    }
  );

  it('brings nothing back on a crisis call; a read still out changes nothing', () => {
    const bits = createSharedBits(yes, ON);
    const about = near(cone, 0.3);
    void trackCrisisRead(yes, 'Her collar', new Promise<{ risk: string }>(() => {}));
    expect(callIsGrave(yes, [])).toBe(true); // the live sounds do wait for it
    expect(bits.forTurn([cone], 'Her collar', about)).toEqual([cone]);
    noteCrisisRisk(yes);
    expect(bits.forTurn([cone], 'Her collar', about)).toEqual([]);
  });

  it('remembers hard news while other calls end, and forgets it once 6 hours have passed', () => {
    const about = near(cone, 0.4);
    const other = (): void => createSharedBits(calls.pop(), ON).offered();
    vi.useFakeTimers();
    try {
      createSharedBits(yes, ON).heard('My dad died last night.');
      vi.advanceTimersByTime(5 * 60 * 60 * 1000);
      other();
      expect(createSharedBits(yes, ON).forTurn([cone], 'Her collar', about)).toEqual([]);
      vi.advanceTimersByTime(2 * 60 * 60 * 1000);
      other();
      expect(createSharedBits(yes, ON).forTurn([cone], 'Her collar', about)).toEqual([cone]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('off: a joke comes back as before, even after hard news, risk or a handoff', () => {
    const bits = createSharedBits(yes, {});
    noteCrisisRisk(yes);
    bits.heard('My dad died last night.');
    expect(bits.forTurn([joke], 'fungus in my risotto')).toEqual([joke]);
    bits.offered();
    expect(bits.forTurn([joke], 'fungus in my risotto')).toEqual([]);
    expect(createSharedBits(yes, {}).forTurn([joke], 'fungus in my risotto')).toEqual([joke]);
  });
});

describe('through the recall hook', () => {
  /** Texts about the dog share an axis, whatever their words. */
  const embed: RetrievalEmbedder = async (texts) =>
    texts.map((t) => (/collar|stitches|cone/i.test(t) ? [1, 0.05, 0.05] : [0.05, 1, 0.05]));
  const store = {
    facts: async () => [{ entityName: 'Sam', key: 'job', value: 'teacher', confidence: 1 }],
    summaries: async () => [{ insideJokes: [cone] }],
  };
  const settle = async () =>
    new Promise((r) => {
      setTimeout(r, 0);
    });
  const says = async (recall: ReturnType<typeof createMemoryRecall>, text: string) => {
    recall.newTurn();
    recall.noteFor(text, { final: false });
    await settle();
    return recall.noteFor(text) ?? '';
  };

  const start = async (embedder = embed, facts = store.facts) => {
    vi.stubEnv('INSIDE_JOKES', 'on');
    vi.stubEnv('SHARED_WORDS', 'on');
    const deps = { userId: 'u1', sessionId: yes, semantic: true, embed: embedder };
    return createMemoryRecall({ ...deps, store: { ...store, facts } });
  };
  const loaded = async (recall: ReturnType<typeof createMemoryRecall>) => {
    await recall.ready;
    await settle();
  };

  it('puts the phrase in the note when its subject comes up, once a call', async () => {
    const recall = await start();
    await loaded(recall);
    expect(await says(recall, 'The bakery was closed this morning')).not.toContain('cone life');
    expect(await says(recall, 'Her stitches come out on Friday')).toContain(
      '"cone life" (they said'
    );
    expect(await says(recall, 'Her stitches are fine now')).not.toContain('cone life');
    const teammate = await start();
    await loaded(teammate);
    expect(await says(teammate, 'Her stitches are fine now')).not.toContain('cone life');
  });

  it('hears hard news said before the memories have loaded', async () => {
    const recall = await start();
    recall.noteFor('My dad died last night.');
    await loaded(recall);
    expect(await says(recall, 'Her stitches come out on Friday')).not.toContain('cone life');
  });

  it("never takes a fact's place in what the turn recalls", async () => {
    const vet = { entityName: 'Biscuit', key: 'vet', value: 'Dr. Oduya', confidence: 1 };
    // The phrase is nearest to the turn, and the fact too far behind it for the near-best cut
    const ranked: RetrievalEmbedder = async (texts) =>
      texts.map((t) => {
        if (/cone life|stitches come/.test(t)) return [1, 0, 0];
        return /Oduya/.test(t) ? [0.7, 0.7, 0] : [0, 0, 1];
      });
    const recall = await start(ranked, async () => [vet]);
    await loaded(recall);
    const note = await says(recall, 'Her stitches come out on Friday');
    expect(note).toContain('Dr. Oduya');
    expect(note).toContain('cone life');
  });
});
