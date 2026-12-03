/**
 * The replay pieces replay.ts now uses (#4650): moments from a recording, the
 * prompting this tree's code gives a reply (seeded the way a live call draws its
 * turn shape), the model call, and the order-keeping pool. Every line here is
 * invented; the model call is a stand-in fetch.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('google-auth-library', () => ({
  GoogleAuth: class {
    getAccessToken(): Promise<string> {
      return Promise.resolve('test-token');
    }
  },
}));

import {
  HERE_ROOT,
  momentsOf,
  pooled,
  promptingFor,
  turnsOf,
  vertexGenerate,
  type Turn,
} from '../replay-lib.js';

describe('turnsOf and momentsOf', () => {
  it('turns a recording into moments: greeting dropped, segments joined, one per reply', () => {
    const turns = turnsOf({
      userSpeech: [[100, 900]],
      events: [
        { t: 50, who: 'agent', text: 'Hey.' },
        { t: 1000, who: 'user', text: 'My bike' },
        { t: 1100, who: 'user', text: 'My bike got a flat.' },
        { t: 1200, who: 'agent', text: 'Oh no.' },
        { t: 1300, who: 'agent', text: 'Front or back?' },
        { t: 1400, who: 'user', text: 'Back.' },
        { t: 1500, who: 'agent', text: 'Easier, at least.' },
      ],
    });
    expect(turns).toEqual([
      { who: 'user', text: 'My bike got a flat.' },
      { who: 'agent', text: 'Oh no. Front or back?' },
      { who: 'user', text: 'Back.' },
      { who: 'agent', text: 'Easier, at least.' },
    ]);
    expect(momentsOf(turns).map((m) => m.length)).toEqual([1, 3]);
  });
});

describe('promptingFor (this tree, no model call)', () => {
  const said: Turn[] = [{ who: 'user', text: 'I ran my first 5k on Saturday!' }];

  it('draws the same shaped reminder for the same seed and words, and varies with the seed', async () => {
    const p = await promptingFor(HERE_ROOT, 'shaped');
    expect(p.system.length).toBeGreaterThan(1000);
    const draw = () => Array.from({ length: 12 }, (_, s) => p.reminder(said, s));
    const seeds = draw();
    expect(draw()).toEqual(seeds);
    expect(new Set(seeds).size).toBeGreaterThan(1);
    expect(typeof p.reminder(said)).toBe('string');
  }, 60_000);

  it('a seeded reminder is the shape a live turn draws from the same seed and words', async () => {
    const shape = await import('../../../src/agents/personas/turn-shape.js');
    const p = await promptingFor(HERE_ROOT, 'shaped');
    for (const seed of [0, 5, 9]) {
      const said0 = said[0].text;
      expect(p.reminder(said, seed)).toBe(
        shape.turnShapeFor(said0, shape.rngFor(`${seed}:${said0}`)).reminder
      );
    }
  }, 60_000);

  it('loads the prompt code from the tree it is given, so a tree without it fails', async () => {
    await expect(promptingFor('/nonexistent-tree', 'shaped')).rejects.toThrow();
  });

  it('the current variant is the one style reminder, whatever the seed', async () => {
    const { TURN_STYLE_REMINDER } = await import('../../../src/agents/personas/turn-style.js');
    const p = await promptingFor(HERE_ROOT, 'current');
    expect(p.reminder(said)).toBe(TURN_STYLE_REMINDER);
    expect(p.reminder(said, 3)).toBe(TURN_STYLE_REMINDER);
  }, 60_000);
});

describe('vertexGenerate (stand-in fetch)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  const reply = (text: string) =>
    new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }));
  const history: Turn[] = [
    { who: 'user', text: 'Hi.' },
    { who: 'agent', text: 'Hey.' },
    { who: 'user', text: 'My plant died.' },
  ];

  it('asks the way the cascade does: the reminder on the last caller turn, the seed in the config', async () => {
    const fetch = vi.fn(async () => reply(' Oh no. '));
    vi.stubGlobal('fetch', fetch);
    expect(await vertexGenerate('p', 'm')('SYS', history, 'be brief', 42)).toBe('Oh no.');
    const [url, init] = fetch.mock.calls[0] as unknown as [string, { body: string }];
    expect(url).toContain(
      '/projects/p/locations/global/publishers/google/models/m:generateContent'
    );
    const body = JSON.parse(init.body) as {
      contents: Array<{ role: string; parts: Array<{ text: string }> }>;
      systemInstruction: { parts: Array<{ text: string }> };
      generationConfig: Record<string, unknown>;
    };
    expect(body.systemInstruction.parts[0].text).toBe('SYS');
    expect(body.contents.map((c) => c.role)).toEqual(['user', 'model', 'user']);
    expect(body.contents[2].parts[0].text).toBe('My plant died.\n\n(be brief)');
    expect(body.generationConfig).toMatchObject({ temperature: 0.8, seed: 42 });
    expect(init).toMatchObject({ headers: { Authorization: 'Bearer test-token' } });
    expect((body as { labels?: Record<string, string> }).labels).toMatchObject({
      ferni_env: 'local',
    });
    expect(typeof (body as { labels?: Record<string, string> }).labels?.ferni_job).toBe('string');
    await vertexGenerate('p', 'm')('SYS', history, 'be brief');
    const unseeded = JSON.parse(
      (fetch.mock.calls[1] as unknown as [string, { body: string }])[1].body
    ) as {
      generationConfig: Record<string, unknown>;
    };
    expect(unseeded.generationConfig).not.toHaveProperty('seed');
  });

  it('retries a 429 or 5xx, and is empty after four tries', async () => {
    vi.useFakeTimers();
    const flaky = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockResolvedValueOnce(reply('Fine.'));
    vi.stubGlobal('fetch', flaky);
    const first = vertexGenerate('p', 'm')('S', history, 'r');
    await vi.runAllTimersAsync();
    expect(await first).toBe('Fine.');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 429 }))
    );
    const never = vertexGenerate('p', 'm')('S', history, 'r');
    await vi.runAllTimersAsync();
    expect(await never).toBe('');
  });
});

describe('pooled', () => {
  it('keeps the jobs order whatever order they finish in, with at most width in flight', async () => {
    let inFlight = 0;
    let most = 0;
    const jobs = [30, 5, 20, 1, 10].map((ms, i) => async () => {
      most = Math.max(most, ++inFlight);
      await new Promise((r) => {
        setTimeout(r, ms);
      });
      inFlight--;
      return i;
    });
    expect(await pooled(jobs, 2)).toEqual([0, 1, 2, 3, 4]);
    expect(most).toBe(2);
  });
});
