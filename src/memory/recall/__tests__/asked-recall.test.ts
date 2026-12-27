/** RECALL_ASKED: a question about the caller's own life gets the nearest facts, uncut. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryRecall } from '../../../agents/multi-agent/memory-recall-hook.js';
import { asksWhatTheyTold, turnLimits } from '../asked-recall.js';
import type { RetrievalEmbedder } from '../semantic-recall.js';

const ON = { RECALL_ASKED: 'on' };
/** Heard as a question about the caller's own life: it gets more room than small talk. */
const asks = (text: string): boolean => turnLimits(text, ON).facts > turnLimits('hm', ON).facts;

describe('turnLimits', () => {
  it.each([
    'where do I usually buy my yarn',
    "what's my dentist called",
    "hey Ferni who's coming with us in June",
    'do you remember the recipe we talked about',
    'did I tell you about the leak',
    'how long have I been at this job',
    'when is my piano recital',
    "what was my sister's plan for the summer",
    'remind me what my choir director wanted',
    'am I allergic to anything',
  ])('asks: %s', (text) => expect(asks(text)).toBe(true));

  it.each([
    'how are you doing today',
    'what should I make for dinner',
    'can you play some music',
    "that's so funny",
    'I had a long day at work',
    'what do you think I should say to her',
    'who won the game last night',
    'how do I fix a flat tire',
    "what's the weather like",
    'give me a second',
    "I don't know what to say",
    'yeah my week was fine',
    'could you help me with something',
    'tell me a joke',
  ])('does not: %s', (text) => expect(asks(text)).toBe(false));

  it('off by default, and every other turn keeps the usual cuts', () => {
    const asked = 'where do I usually buy my yarn';
    expect(turnLimits(asked, {})).toEqual(turnLimits('nice weather', ON));
    expect(turnLimits(asked, {}).match).toBeUndefined();
    expect(turnLimits(asked, ON).facts).toBeGreaterThan(turnLimits(asked, {}).facts);
  });
});

describe('asksWhatTheyTold', () => {
  it.each([
    'What sport did I play in school again?',
    'what class did I sign up for',
    "who's my teacher again",
    'whats my favorite color',
    'Guess what sport I played in school',
    'okay Ferni, guess what I drive',
    'do you remember what I’m allergic to',
    "what's the name of my dog",
    'did I tell you about the leak',
    'am I allergic to anything',
  ])('only they can have told: %s', (text) => expect(asksWhatTheyTold(text)).toBe(true));

  it.each([
    'what was that book for my trip',
    'do you remember the recipe we talked about',
    'how do I fix a flat tire',
    'what do I need for that soup',
    'do you remember what I should read next',
    'I guess I know what my sister wants',
    'my kiln cracked again',
  ])('not: %s', (text) => expect(asksWhatTheyTold(text)).toBe(false));
});

describe('through the live recall hook', () => {
  afterEach(() => vi.unstubAllEnvs());

  // Five facts about the caller, all a little nearer the question than the answer is
  const others = ['likes jazz', 'owns a kayak', 'drives a van', 'plays chess', 'bakes bread'];
  const fact = (value: string) => ({ entityName: 'user', key: 'note', value, confidence: 0.9, extractedAt: '2024-02-05T10:00:00.000Z' }); // prettier-ignore
  const store = {
    facts: async () => [...others, 'gets yarn at the Larkspur shop'].map(fact),
    summaries: async () => [],
    forgotten: async () => [],
  };
  const embed: RetrievalEmbedder = async (texts) =>
    texts.map((t) => {
      if (/usually|weather/.test(t)) return [1, 0];
      const near = others.some((o) => t.includes(o)) ? 0.62 : t.includes('Larkspur') ? 0.6 : 0.5;
      return [near, Math.sqrt(1 - near * near)];
    });

  const settle = async (): Promise<void> =>
    new Promise((resolve) => {
      setTimeout(resolve, 0);
    });

  async function noteOn(question: string, flag: string): Promise<string> {
    vi.stubEnv('RECALL_ASKED', flag);
    const recall = createMemoryRecall({ userId: 'u1', store, embed, semantic: true, vectorIndex: false, ledgerStore: { save: async () => undefined, recent: async () => [] } }); // prettier-ignore
    await recall.ready;
    await settle();
    recall.noteFor(question, { final: false });
    await settle();
    return recall.noteFor(question, { final: true }) ?? '';
  }

  it('gives the answer when the caller asks', async () => {
    expect(await noteOn('where do I usually go for wool', 'on')).toContain('Larkspur');
  });

  it('off: the answer is cut, as on main', async () => {
    expect(await noteOn('where do I usually go for wool', 'off')).not.toContain('Larkspur');
  });

  it('a turn that asks nothing still recalls nothing', async () => {
    expect(await noteOn('such lovely weather out there', 'on')).not.toContain('Larkspur');
  });
});
