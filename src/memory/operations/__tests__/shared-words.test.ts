/** Words of their own (SHARED_WORDS): what the after-call summary keeps, and what recall reads back. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InsideJokeRef } from '../../../types/profile/inside-joke.js';
import { formatRecall, loadRecallSnapshot } from '../../recall/session-recall.js';
import { INSIDE_JOKES_PROMPT_TAIL } from '../inside-jokes.js';
import { askSharedWords } from '../shared-words.js';
import { summarizeWithLLM, type ConversationTurn } from '../summarizer.js';

/** What this module logs */
const logged = vi.hoisted((): unknown[][] => []);
vi.mock('../../../utils/safe-logger.js', async (original) => {
  const real = await original<typeof import('../../../utils/safe-logger.js')>();
  const keep = (...args: unknown[]): void => void logged.push(args);
  return {
    ...real,
    createLogger: (context: { module?: string }) =>
      context.module === 'SharedWords' ? { info: keep, warn: keep } : real.createLogger(context),
  };
});

const turns: ConversationTurn[] = [
  { role: 'user', content: 'She keeps bumping her collar into every door, poor thing.' },
  { role: 'assistant', content: "Oh, that's the cone life for you. She'll be a pro by Friday." },
  { role: 'user', content: 'Haha, cone life is right. And my desk is a complete junk drawer.' },
];
const coneLife = {
  bit: 'cone life',
  quote: "that's the cone life for you",
  speaker: 'assistant',
  when: ['Collar', 'vet', 'stitches', 'doorframe'],
};
const joke = { bit: 'the junk drawer', quote: 'a complete junk drawer', speaker: 'user' };
const base = { mainTopics: ['dog'], keyPoints: [], emotionalArc: 'light' };

afterEach(() => vi.unstubAllEnvs());

/** The summary, and what the model was asked; `words` answers the question about their own words. */
const summarize = async (reply: object, words: (prompt: string) => Promise<string>) => {
  const prompts: string[] = [];
  const model = async (prompt: string): Promise<string> => {
    prompts.push(prompt);
    return prompt.includes('ourWords') ? words(prompt) : JSON.stringify({ ...base, ...reply });
  };
  const summary = await summarizeWithLLM('s1', turns, model, { generateEmbedding: false });
  return { prompts, summary };
};
const reports =
  (...ourWords: unknown[]) =>
  async () =>
    JSON.stringify({ ourWords });

describe('the summary with SHARED_WORDS', () => {
  it('off: asks the model one question, the one it asked before, and keeps no phrase', async () => {
    vi.stubEnv('SHARED_WORDS', 'off');
    const { prompts, summary } = await summarize({ insideJokes: [joke] }, reports(coneLife));
    expect(prompts).toHaveLength(1);
    expect(prompts[0].endsWith(INSIDE_JOKES_PROMPT_TAIL)).toBe(true);
    expect(summary.insideJokes?.map((j) => j.bit)).toEqual(['the junk drawer']);
  });

  it('on: asks for them apart and keeps them beside the jokes, with subject and expiry', async () => {
    vi.stubEnv('SHARED_WORDS', 'on');
    const { prompts, summary } = await summarize({ insideJokes: [joke] }, reports(coneLife));
    expect(prompts).toHaveLength(2);
    expect(prompts[0].endsWith(INSIDE_JOKES_PROMPT_TAIL)).toBe(true); // the summary's is unchanged
    expect(prompts[1]).toContain('USER: She keeps bumping her collar');
    expect(summary.mainTopics).toEqual(['dog']);
    expect(summary.insideJokes).toEqual([
      { ...joke, expireAt: expect.any(String) },
      {
        ...coneLife,
        when: ['collar', 'vet', 'stitches', 'doorframe'],
        expireAt: expect.any(String),
      },
    ]);
    // The sweep that removes a bit after a year finds the summary by the first to expire
    const expiries = (summary.insideJokes ?? []).map((j) => j.expireAt ?? '').sort();
    expect(summary).toHaveProperty('insideJokesExpireAt', expiries[0]);
  });

  it('on: both questions go out together, and none for the phrases when they are not wanted', async () => {
    vi.stubEnv('SHARED_WORDS', 'on');
    const asked: string[] = [];
    let answer = (_reply: string): void => {};
    const model = async (prompt: string) => {
      asked.push(prompt);
      return new Promise<string>((resolve) => {
        answer = resolve;
      });
    };
    void summarizeWithLLM('s1', turns, model, { generateEmbedding: false });
    expect(asked).toHaveLength(2);
    asked.length = 0;
    const plain = summarizeWithLLM('s1', turns, model, {
      generateEmbedding: false,
      sharedWords: false,
    });
    expect(asked).toHaveLength(1);
    answer(JSON.stringify(base));
    expect((await plain).mainTopics).toEqual(['dog']);
  });

  it.each([
    ['none', reports()],
    ['no JSON', async () => 'I could not find any.'],
    ['broken JSON', async () => '{"ourWords": [}'],
    ['a list that is not one', async () => '{"ourWords": "cone life"}'],
    ['an error', async () => Promise.reject(new Error('429'))],
  ])('on, with %s for an answer: the summary is as before', async (_what, words) => {
    vi.stubEnv('SHARED_WORDS', 'on');
    const { summary } = await summarize({ insideJokes: [joke] }, words);
    expect(summary.mainTopics).toEqual(['dog']);
    expect(summary.insideJokes?.map((j) => j.bit)).toEqual(['the junk drawer']);
  });

  it('on, with no answer: the summary waits six seconds, not for ever', async () => {
    vi.stubEnv('SHARED_WORDS', 'on');
    vi.useFakeTimers();
    try {
      let done = false;
      const late = summarize({}, async () => new Promise<string>(() => {})).then((r) => {
        done = true;
        return r;
      });
      await vi.advanceTimersByTimeAsync(5900);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(200);
      expect((await late).summary.mainTopics).toEqual(['dog']);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('which phrases are kept', () => {
  const ask = async (...ourWords: unknown[]) =>
    askSharedWords(turns, reports(...ourWords), {}, { SHARED_WORDS: 'on' });
  const kept = async (...ourWords: unknown[]) => (await ask(...ourWords)).map((w) => w.bit);

  it.each([
    ['a phrase that is not in its line', { ...coneLife, bit: 'collar club' }],
    ['one the caller said, but in another line', { ...coneLife, bit: 'poor thing' }],
    ['a line nobody said', { ...coneLife, quote: 'welcome to the cone life club' }],
    ['the wrong speaker', { ...coneLife, speaker: 'user' }],
    [
      "a line of Ferni's the caller never used",
      { ...coneLife, bit: 'a pro by Friday', quote: "She'll be a pro by Friday" },
    ],
    ['a two-word line', { ...coneLife, quote: 'cone life' }],
    ['part of a word', { ...coneLife, bit: 'one life' }],
    ['no words for its subject', { ...coneLife, when: [] }],
    ['a whole sentence', { ...coneLife, bit: turns[1].content, quote: turns[1].content }],
    ['a bare string', 'cone life'],
  ])('leaves out %s', async (_what, raw) => {
    expect(await kept(raw)).toEqual([]);
    expect(await kept(coneLife, raw)).toEqual(['cone life']);
  });

  it('keeps one the caller came up with, and one of Ferni they used back without its article', async () => {
    const drawer = { ...joke, bit: 'complete junk drawer', when: ['desk'] };
    const theCone = { ...coneLife, bit: 'the cone life' };
    expect(await kept(drawer, theCone)).toEqual(['complete junk drawer', 'the cone life']);
    expect(await kept(theCone, coneLife)).toEqual(['the cone life']);
  });

  it('keeps a long line from where its phrase still fits', async () => {
    const long = `So ${'we went on and on about it '.repeat(5)}and that is the cone life now`;
    const said = [{ role: 'user' as const, content: long }];
    const raw = { ...coneLife, quote: long, speaker: 'user' };
    const [kept] = await askSharedWords(said, reports(raw), {}, { SHARED_WORDS: 'on' });
    expect(kept.quote).toContain('that is the cone life');
    expect(kept.quote.length).toBeLessThanOrEqual(80);
  });

  it('leaves out a phrase that is only there once its line is cut short', async () => {
    // 80 characters in, the cut falls after "/cone/life"
    const link = `look at https://example.com/dog/${'p'.repeat(37)}/cone/lifestyle/album`;
    const said = [
      { role: 'user' as const, content: link },
      { role: 'user' as const, content: 'ha, cone life' },
    ];
    const raw = { ...coneLife, quote: link, speaker: 'user' };
    expect(await askSharedWords(said, reports(raw), {}, { SHARED_WORDS: 'on' })).toEqual([]);
  });

  it('logs how many, never the words', async () => {
    logged.length = 0;
    await ask(coneLife);
    await askSharedWords(
      turns,
      async () => '{"ourWords": [cone life]}',
      {},
      { SHARED_WORDS: 'on' }
    );
    expect(logged).toHaveLength(2);
    expect(JSON.stringify(logged)).not.toMatch(/cone|collar/i);
  });

  it('keeps at most three, with at most ten words for the subject', async () => {
    const line = turns[0].content;
    const mine = (bit: string) => ({ bit, quote: line, speaker: 'user', when: ['dog'] });
    const many = ['her collar', 'every door', 'poor thing', 'bumping her collar'].map(mine);
    expect(await kept(...many)).toEqual(['her collar', 'every door', 'poor thing']);
    const when = Array.from({ length: 14 }, (_, i) => `word${i}`);
    expect((await ask({ ...coneLife, when }))[0].when).toHaveLength(10);
  });
});

describe('recall with a stored phrase', () => {
  const load = async (
    insideJokes: unknown[],
    env: Record<string, string>,
    forgotten: string[] = []
  ) => {
    const store = {
      facts: async () => [],
      summaries: async () => [{ insideJokes }],
      forgotten: async () => forgotten,
    };
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    return (await loadRecallSnapshot(store, 'u1')).insideJokes ?? [];
  };
  const ON = { SHARED_WORDS: 'on' };

  it('reads it only with the flag on; jokes come back either way', async () => {
    expect(await load([joke, coneLife], { SHARED_WORDS: 'off' })).toEqual([joke]);
    expect(await load([joke, coneLife], ON)).toEqual([joke, coneLife]);
  });

  it('three phrases never crowd out the jokes', async () => {
    const more = ['one', 'two', 'three', 'four'].map((n) => ({
      ...coneLife,
      bit: `phrase ${n}`,
      quote: `they said phrase ${n}`,
    }));
    const bits = (await load([...more, joke], ON)).map((b) => b.bit);
    expect(bits).toEqual(['phrase one', 'phrase two', 'phrase three', 'the junk drawer']);
  });

  it('leaves out an expired one, and one whose subject the caller asked to forget', async () => {
    const expired = { ...coneLife, expireAt: '2020-01-01T00:00:00.000Z' };
    expect(await load([expired], ON)).toEqual([]);
    expect(await load([coneLife], ON, ['stitches'])).toEqual([]);
  });

  it('is worded apart from the jokes, with the line it was said in', () => {
    const note = (...insideJokes: InsideJokeRef[]) =>
      formatRecall([], [], 'Sam', Date.now(), { insideJokes, env: { INSIDE_JOKES: 'on' } }) ?? '';
    const cone = { ...coneLife, speaker: 'assistant' as const };
    expect(note(cone)).toContain('"cone life" (you said: "that\'s the cone life for you")');
    expect(note(cone)).not.toContain('Bits you two actually share');
    expect(note({ ...cone, speaker: 'user' })).toContain('"cone life" (they said:');
    expect(note({ ...joke, speaker: 'user' })).toContain('explain it:\n- the junk drawer\n');
  });
});
