/** What was said on any earlier call (RECALL_EVERY_CALL). Everyone and every line is invented. */
import { describe, expect, it } from 'vitest';
import type { IndexedCall, SaidCall, SaidStore } from '../../ports/said-store.js';
import { forgetTopic, type ForgetStore } from '../forget.js';
import { passageText, placesIn } from '../said-passages.js';
import { createSaidRecall, type SaidRecallDeps } from '../said-recall.js';
import type { RetrievalEmbedder } from '../semantic-recall.js';

const TOPICS = [/\bbook|novel|read\b/i, /kiln|pottery/i, /ferry|island/i];
const embed: RetrievalEmbedder = async (texts) =>
  texts.map((t) => {
    const hit = TOPICS.findIndex((re) => re.test(t));
    return [...TOPICS.map((_, i) => (i === hit ? 1 : 0)), hit < 0 ? 1 : 0];
  });

const call = (
  id: string,
  day: number,
  ...turns: Array<['caller' | 'ferni', string]>
): SaidCall => ({
  id,
  at: `2026-01-${String(day).padStart(2, '0')}T10:00:00.000Z`,
  turns: turns.map(([who, text], i) => ({ id: `t${i}`, who, text })),
});

const BOOK = call(
  'c-book',
  2,
  ['caller', 'I want a novel for the train ride.'],
  ['ferni', 'You would love the book called The Glass Lighthouse.']
);
const FILLER = Array.from({ length: 12 }, (_, i) =>
  call(`c-${i}`, 5 + i, ['caller', `the weather was fine on day ${i}`])
);
const KILN = call('c-kiln', 20, ['caller', 'My kiln cracked again last week.']);

function memoryStore(calls: SaidCall[]) {
  const index = new Map<string, IndexedCall>();
  const reads: string[] = [];
  const store: SaidStore = {
    indexed: async (_u, enough) => {
      let n = 0;
      const newest = [...index.values()].sort((a, b) => b.at.localeCompare(a.at));
      return newest.filter((c) => n < enough && (n += c.places.length) >= 0);
    },
    callIds: async () => [...calls].sort((a, b) => b.at.localeCompare(a.at)).map((c) => c.id),
    call: async (_u, id) => {
      reads.push(id);
      return calls.find((c) => c.id === id);
    },
    turn: async (_u, id, turn) => calls.find((c) => c.id === id)?.turns.find((t) => t.id === turn),
    save: async (_u, c) => void index.set(c.id, c),
    remove: async (_u, id) => void index.delete(id),
  };
  return { store, index, reads };
}

const settle = () =>
  new Promise((r) => {
    setTimeout(r, 3);
  });

async function start(store: SaidStore, extra: Partial<SaidRecallDeps> = {}) {
  const recall = createSaidRecall({
    userId: 'u-said',
    before: new Date('2026-02-01'),
    store,
    embed,
    model: Promise.resolve('m'),
    now: () => Date.parse('2026-02-01T10:00:00Z'),
    forgotten: async () => [],
    ...extra,
  });
  await recall.ready;
  await settle(); // calls indexed behind this one
  return {
    recall,
    ask: async (text: string) => {
      recall.newTurn();
      recall.observe(text);
      await settle();
      return recall.take();
    },
  };
}
const ASK = 'what was that book you told me about';

describe('createSaidRecall', () => {
  it('quotes what Ferni said fourteen calls ago, once the call is indexed', async () => {
    const { store } = memoryStore([BOOK, ...FILLER, KILN]);
    await start(store);
    const note = await (await start(store)).ask(ASK);
    expect(note).toContain(
      '(30 days ago, you said, not them) "You would love the book called The Glass'
    );
    expect(note).toContain('they said) "I want a novel');
  });

  it('never indexes again the calls behind a full index, only a new one', async () => {
    const { store, index, reads } = memoryStore([BOOK, ...FILLER, KILN]);
    await start(store);
    // The call before the newest now holds as many passages as a search uses
    const full = index.get('c-11')!;
    full.places = Array.from({ length: 4000 }, () => full.places[0]);
    full.vectors = Array.from({ length: 4000 }, () => full.vectors[0]);
    index.delete('c-kiln');
    reads.length = 0;
    await start(store);
    expect(reads).toEqual(['c-kiln']);
  });

  it('has the newest calls on the very next one, and indexes each call once', async () => {
    const { store, reads } = memoryStore([BOOK, ...FILLER, KILN]);
    const first = await start(store);
    expect(await first.ask('did I tell you about my kiln')).toContain('My kiln cracked again');
    const before = reads.length;
    await start(store);
    expect(reads).toHaveLength(before);
  });

  it('gives a question about the past far more room than a passing mention', async () => {
    const many = Array.from({ length: 20 }, (_, i) =>
      call(`k-${i}`, 1 + i, ['caller', `kiln note ${i}: ${'glaze and clay '.repeat(15)}`])
    );
    const { store } = memoryStore(many);
    await start(store);
    const { ask } = await start(store);
    const quotes = async (text: string) => ((await ask(text)) ?? '').split('kiln note').length - 1;
    expect(await quotes('the kiln is on my mind today')).toBeLessThanOrEqual(2);
    expect(await quotes('did I tell you about my kiln')).toBeGreaterThanOrEqual(10);
  });

  describe("Ferni's own guess about the caller", () => {
    const POTTERY = call(
      'c-pottery',
      20,
      ['caller', 'I started a pottery class.'],
      ['ferni', 'You made pottery bowls as a kid, I bet.'],
      ['ferni', "I've booked your pottery class for Tuesday."],
      ['ferni', 'I also emailed your pottery notes over.']
    );
    const asked = async (text: string) => {
      const { store } = memoryStore([POTTERY]);
      return (await (await start(store)).ask(text)) ?? '';
    };

    it.each(['what pottery did I make as a kid', 'guess what pottery I made as a kid'])(
      'is left out when they ask what is true of them: %s',
      async (text) => {
        const note = await asked(text);
        expect(note).toContain('they said) "I started a pottery class."');
        expect(note).not.toContain('bowls');
        expect(note).toContain('booked your pottery class for Tuesday');
        expect(note).toContain('emailed your pottery notes');
      }
    );

    it.each([
      'what did you say about my pottery',
      'which pottery did I pick from what you suggested',
      'pottery is on my mind today',
    ])('is quoted as his, not theirs, on any other turn: %s', async (text) => {
      const note = await asked(text);
      expect(note).toContain('you said, not them) "You made pottery bowls');
      expect(note).toContain('Only their own lines tell you what is true of them');
    });

    it('needs no warning when every line quoted is theirs', async () => {
      const { store } = memoryStore([KILN]);
      const note = await (await start(store)).ask('did I tell you about my kiln');
      expect(note).toContain('kiln cracked');
      expect(note).not.toContain('Only their own lines');
    });
  });

  it('says nothing on small talk', async () => {
    const { store } = memoryStore([BOOK, KILN]);
    expect(await (await start(store)).ask('yeah okay sounds good to me')).toBeNull();
  });

  it('hears a turn that is only just about it', async () => {
    const { store } = memoryStore([KILN]);
    const near: RetrievalEmbedder = async (texts, role) =>
      role === 'query' ? [[0, 0.71, 0, 0.7]] : embed(texts, role);
    const { ask } = await start(store, { embed: near });
    expect(await ask('it happened again, would you believe it')).toContain('kiln');
  });

  it('quotes a passage once a turn, and again on a later turn that asks', async () => {
    const { store } = memoryStore([KILN]);
    const { recall, ask } = await start(store);
    expect(await ask('did I tell you about my kiln')).toContain('kiln');
    expect(recall.take()).toBeNull();
    expect(await ask('did I tell you about my kiln')).toContain('kiln');
    expect(await ask('the kiln is on my mind today')).toBeNull();
  });

  it('never quotes a deleted call, a forgotten topic, or anything when topics are unreadable', async () => {
    const calls = [BOOK, KILN];
    const { store } = memoryStore(calls);
    await start(store);
    const forgot = await start(store, { forgotten: async () => ['kiln'] });
    expect((await forgot.ask('did I tell you about my kiln')) ?? '').not.toContain('kiln cracked');
    const blind = await start(store, { forgotten: async () => null });
    expect(await blind.ask(ASK)).toBeNull();
    calls.shift();
    expect((await (await start(store)).ask(ASK)) ?? '').not.toContain('Lighthouse');
  });

  it('stops quoting a topic the moment it is forgotten, in the same call', async () => {
    const { store } = memoryStore([KILN]);
    const userId = 'u-said-forgets';
    const { ask } = await start(store, { userId });
    expect(await ask('did I tell you about my kiln')).toContain('kiln cracked');
    const nothingStored: ForgetStore = {
      facts: async () => [],
      markForgotten: async () => undefined,
      addTopic: async () => undefined,
      topics: async () => [],
    };
    await forgetTopic(userId, 'kiln', nothingStored);
    expect(await ask('did I tell you about my kiln')).toBeNull();
  });

  it('saves nothing to search for a topic that was already forgotten', async () => {
    const { store, index } = memoryStore([BOOK, KILN]);
    await start(store, { forgotten: async () => ['kiln'] });
    expect(index.get('c-kiln')?.places).toEqual([]);
    expect(index.get('c-book')?.places).toHaveLength(2);
  });

  it('takes a deleted call, a deleted turn and a topic forgotten since out of the index', async () => {
    const TRIP = call(
      'c-trip',
      21,
      ['caller', 'The ferry to the island was late.'],
      ['ferni', 'Pottery on an island sounds like a fine weekend.'],
      ['caller', 'I read a whole novel on the ferry.']
    );
    const calls = [BOOK, KILN, TRIP];
    const { store, index, reads } = memoryStore(calls);
    await start(store);
    calls.splice(0, 1);
    calls[1] = { ...TRIP, turns: TRIP.turns.slice(0, 2) };
    await start(store, { forgotten: async () => ['pottery'] });
    expect([...index.keys()].sort()).toEqual(['c-kiln', 'c-trip']);
    const left = index.get('c-trip')!;
    expect(left.places.map((p) => p.turn)).toEqual(['t0']);
    expect(left.vectors).toHaveLength(1);
    expect(index.get('c-kiln')?.places).toHaveLength(1);
    // Checked once for each forget, not on every call
    reads.length = 0;
    await start(store, { forgotten: async () => ['pottery'] });
    expect(reads).toEqual([]);
  });

  it('takes a deleted call out of the index when nothing was forgotten since', async () => {
    const calls = [BOOK, KILN];
    const { store, index } = memoryStore(calls);
    await start(store);
    calls.shift();
    await start(store);
    expect([...index.keys()]).toEqual(['c-kiln']);
  });

  it('does not check again a call indexed after the topic was forgotten', async () => {
    const { store, reads } = memoryStore([BOOK, KILN]);
    const forgotten = async () => ['ferry'];
    await start(store, { forgotten });
    reads.length = 0;
    await start(store, { forgotten });
    expect(reads).toEqual([]);
  });

  it('keeps an indexed call when its turns could not be read', async () => {
    const { store, index } = memoryStore([KILN]);
    await start(store);
    const unreadable: SaidStore = {
      ...store,
      call: async () => {
        throw new Error('unavailable');
      },
    };
    await start(unreadable, { forgotten: async () => ['ferry'] });
    expect(index.get('c-kiln')?.places).toHaveLength(1);
  });

  it('tries a call again when its passages could not be embedded', async () => {
    const { store, index } = memoryStore([KILN]);
    const failing: RetrievalEmbedder = async (texts, role) => {
      if (texts.some((t) => t.includes('kiln'))) throw new Error('quota');
      return embed(texts, role);
    };
    await start(store, { embed: failing });
    expect(index.size).toBe(0);
    const partly: RetrievalEmbedder = async (texts, role) =>
      (await embed(texts, role)).map((v, i) => (texts[i].includes('kiln') ? [] : v));
    await start(store, { embed: partly });
    expect(index.size).toBe(0);
    await start(store);
    expect(index.size).toBe(1);
  });
});

describe('placesIn', () => {
  it('covers a long turn in whole sentences and drops the tiny ones', () => {
    const text = `${'We walked along the old harbour wall. '.repeat(12)}Yeah.`;
    const turn = { id: 't', who: 'caller' as const, text };
    const parts = placesIn(turn).map((p) => text.slice(p.from, p.to));
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) {
      expect(p.length).toBeLessThanOrEqual(300);
      expect(p.trim()).toMatch(/\.$/);
    }
    expect(parts.join('')).toBe(text);
    expect(placesIn({ ...turn, text: 'Yeah, okay.' })).toEqual([]);
    expect(passageText({ at: '2026-01-02T00:00:00Z' }, turn, { turn: 't', from: 0, to: 9 })).toBe(
      '2026-01-02, I said: We walked'
    );
  });
});
