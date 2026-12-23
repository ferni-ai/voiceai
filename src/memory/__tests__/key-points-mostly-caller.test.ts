/**
 * KEY_POINTS_MOSTLY_CALLER: a key point the model wrote is kept when it is mostly the caller's
 * own words, not only when every word is. What Ferni or a teammate raised stays out, threads
 * and follow-ups keep the strict rule, and off changes nothing.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { withModelSummaryProvenance } from '../caller-assertions.js';
import { summarizeConversation, summarizeWithLLM } from '../operations/summarizer.js';

const turns = [
  { role: 'assistant' as const, content: "Hey, good to hear you. How's your week going?" },
  {
    role: 'user' as const,
    content: "Rough. My sister's flight got cancelled and I had to drive to Boston to get her.",
  },
  { role: 'assistant' as const, content: 'Ugh. So are you still weighing the career offer?' },
  { role: 'user' as const, content: 'What offer? My career is fine.' },
];
const PARAPHRASED = 'Drove to Boston to pick up their sister after her flight was cancelled';
const on = { KEY_POINTS_MOSTLY_CALLER: 'on' };
const kept = (keyPoints: string[], env: Record<string, string> = on): string[] =>
  withModelSummaryProvenance({ mainTopics: [], keyPoints }, turns, env).keyPoints;

afterEach(() => vi.unstubAllEnvs());

describe('KEY_POINTS_MOSTLY_CALLER', () => {
  it('keeps a paraphrase of what the caller said, and only when on', () => {
    expect(kept([PARAPHRASED])).toEqual([PARAPHRASED]);
    expect(kept([PARAPHRASED], {})).toEqual([]);
  });

  it('keeps out what Ferni raised, even with one word the caller also said', () => {
    // "career" is Ferni's first; the sister line shares one word out of two, then one of four
    for (const point of [
      'Weighing a career offer',
      'Sister offer',
      'Sister starting nursing school soon',
    ]) {
      expect(kept([point]), point).toEqual([]);
    }
  });

  it("keeps a one-word point that is the caller's, as it does when off", () => {
    expect(kept(['Boston'])).toEqual(['Boston']);
    expect(kept(['Boston'], {})).toEqual(['Boston']);
    expect(kept(['Career'])).toEqual([]);
  });

  it('keeps out a point that is less than half theirs', () => {
    expect(kept(['Sister in Boston planning birthday dinner reservations'])).toEqual([]);
  });

  it('keeps out a point holding a phone number', () => {
    expect(kept(["Sister's flight to Boston was cancelled, her number is 617-555-0142"])).toEqual(
      []
    );
    expect(kept(["Sister's flight to Boston was cancelled"])).toHaveLength(1);
  });

  it('still needs every word for follow-ups and open questions', () => {
    const out = withModelSummaryProvenance(
      {
        mainTopics: [],
        keyPoints: [],
        followUpItems: [PARAPHRASED],
        questionsRemaining: [PARAPHRASED],
      },
      turns,
      on
    );
    expect(out.followUpItems).toEqual([]);
    expect(out.questionsRemaining).toEqual([]);
    expect(out.assistantRaisedItems).toEqual([PARAPHRASED]);
  });

  it('reaches the summary the model writes', async () => {
    const reply = async (): Promise<string> =>
      JSON.stringify({ mainTopics: [], keyPoints: [PARAPHRASED] });
    const points = async (): Promise<string[]> =>
      (await summarizeWithLLM('s-1', turns, reply, { generateEmbedding: false })).keyPoints;
    vi.stubEnv('KEY_POINTS_MOSTLY_CALLER', 'on');
    expect(await points()).toEqual([PARAPHRASED]);
    vi.stubEnv('KEY_POINTS_MOSTLY_CALLER', 'off');
    expect(await points()).toEqual([]);
  });

  it("never lets one of Ferni's own sentences in through the extraction fallback", async () => {
    vi.stubEnv('KEY_POINTS_MOSTLY_CALLER', 'on');
    const ferni = 'One thing, your sister in Boston sounds lucky about that flight';
    const out = await summarizeConversation(
      's-1',
      [...turns, { role: 'assistant', content: `${ferni}.` }],
      { generateEmbedding: false }
    );
    expect(out.keyPoints).not.toContain(ferni);
    expect((out as { assistantRaisedItems?: string[] }).assistantRaisedItems).toContain(ferni);
  });
});
