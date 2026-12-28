/** The small-talk gate (ONE_STORE_VECTORS), alone and inside the index. */
import { describe, expect, it } from 'vitest';
import { createSemanticIndex, type RetrievalEmbedder } from '../semantic-recall.js';
import { smallTalkGate } from '../small-talk-gate.js';

describe('smallTalkGate', () => {
  it('asks for a wider margin the more facts there are', () => {
    expect(smallTalkGate.clears(0.02, 50)).toBe(true);
    expect(smallTalkGate.clears(0.02, 1200)).toBe(false);
    expect(smallTalkGate.clears(0.04, 1200)).toBe(true);
  });
});

describe('an index with the gate', () => {
  /** Kites point one way, small talk another; the other facts lie between. */
  const embed: RetrievalEmbedder = async (texts) =>
    texts.map((t) => (/kite/i.test(t) ? [1, 0] : /^fact/.test(t) ? [0.8, 0.6] : [0, 1]));
  const items = [
    ...Array.from({ length: 6 }, (_, i) => ({ id: `f${i}`, text: `fact ${i}` })),
    { id: 'kite', text: 'I fly a kite.' },
  ];
  const settle = () =>
    new Promise((r) => {
      setTimeout(r, 1);
    });
  const matchesFor = async (said: string, smallTalk = smallTalkGate) => {
    const index = createSemanticIndex(items, embed, undefined, { smallTalk });
    await index.ready;
    index.observe(said);
    await settle();
    return [...index.matches().keys()];
  };

  it('gives the nearest four on a turn about something remembered', async () => {
    const found = await matchesFor('we took the kite out today');
    expect(found[0]).toBe('kite');
    expect(found).toHaveLength(4);
  });

  it('gives nothing on small talk', async () => {
    expect(await matchesFor('yeah that sounds good to me')).toEqual([]);
  });

  it('embeds the gate lines, not the usual ones', async () => {
    const seen: string[] = [];
    const spy: RetrievalEmbedder = async (texts, role) => {
      seen.push(...texts);
      return embed(texts, role);
    };
    await createSemanticIndex(items, spy, undefined, { smallTalk: smallTalkGate }).ready;
    expect(seen.slice(items.length)).toEqual([...smallTalkGate.lines]);
  });

  it('with `among`, searches as if the index held nothing else', async () => {
    // "extra" is nearest to everything said; the facts must be judged and ranked without it
    const vectorOf = (t: string): number[] => {
      if (t === 'line') return [0.6, 0.8, 0];
      if (t === 'extra' || t === 'about the fact') return [1, 0, 0];
      return t === 'fact one' ? [0.9, 0.44, 0] : [0.5, 0, 0.87];
    };
    const embedder = async (texts: string[]) => texts.map(vectorOf);
    const judged: Array<[number, number]> = [];
    const smallTalk = {
      lines: ['line'],
      clears: (margin: number, facts: number) => {
        judged.push([Number(margin.toFixed(1)), facts]);
        return true;
      },
    };
    const facts = ['fact one', 'fact two'].map((text) => ({ id: text, text }));
    const search = async (held: Array<{ id: string; text: string }>) => {
      const index = createSemanticIndex(held, embedder, undefined, { smallTalk });
      await index.ready;
      index.observe('about the fact');
      await new Promise((r) => {
        setTimeout(r, 0);
      });
      const limits = { minMargin: 0.1, nearBest: 0.05, max: 4 };
      return [...index.matches({ ...limits, among: (id) => id !== 'extra' })];
    };
    const without = await search(facts);
    expect(without.map(([id]) => id)).toContain('fact one');
    expect(await search([{ id: 'extra', text: 'extra' }, ...facts])).toEqual(without);
    expect(judged).toEqual([
      [0.3, 2],
      [0.3, 2],
    ]);
  });
});
