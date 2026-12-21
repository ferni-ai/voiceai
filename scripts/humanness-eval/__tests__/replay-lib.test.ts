/**
 * The replay pieces replay.ts now uses (#4650): moments from a recording, the
 * prompting this tree's code gives a reply (seeded the way a live call draws its
 * turn shape), the adapter onto the shared eval client, and the order-keeping
 * pool. Every line here is invented; the client is a stand-in (its own
 * transport rows are in first-call-eval/__tests__/vertex.test.ts).
 */
import { llm } from '@livekit/agents';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { styleFor } from '../../../src/agents/personas/turn-request-style.js';
import type { GenerateOptions } from '../../first-call-eval/vertex.js';

const client = vi.hoisted(() => ({
  generate: vi.fn<(opts: GenerateOptions) => Promise<string>>(async () => 'Oh no.'),
}));
vi.mock('../../first-call-eval/vertex.js', () => client);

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

  it('a seeded reminder is the reminder a live turn draws for the same call seed and words', async () => {
    const p = await promptingFor(HERE_ROOT, 'shaped');
    const call = llm.ChatContext.empty();
    call.addMessage({ role: 'user', content: said[0].text });
    // A live call's seed is Math.random() in base 36 after the "0.": 0.25 is "9", 0.0625 is "29".
    for (const [random, seed] of [
      [0.25, 9],
      [0.0625, 29],
    ]) {
      const spy = vi.spyOn(Math, 'random').mockReturnValue(random);
      const live = styleFor(call, {}, true).turn; // a fresh session draws its seed
      spy.mockRestore();
      expect(live?.reminder).toBeTruthy();
      expect(p.reminder(said, seed)).toBe(live?.reminder);
    }
  }, 60_000);

  it('the reminder follows the latest caller turn, in the replay and on the live path', async () => {
    const p = await promptingFor(HERE_ROOT, 'shaped');
    const history: Turn[] = [
      { who: 'user', text: said[0].text },
      { who: 'agent', text: 'No way, how did it feel?' },
      { who: 'user', text: 'Do you think I should sign up for a 10k?' },
    ];
    const live = (turns: Turn[]): string | undefined => {
      const call = llm.ChatContext.empty();
      for (const t of turns)
        call.addMessage({ role: t.who === 'agent' ? 'assistant' : 'user', content: t.text });
      const spy = vi.spyOn(Math, 'random').mockReturnValue(0.25); // the call's seed is "9"
      const reminder = styleFor(call, {}, true).turn?.reminder;
      spy.mockRestore();
      return reminder;
    };
    const latest = p.reminder(history, 9);
    // The first and latest caller turns draw different reminders, so the two can't be confused.
    expect(p.reminder(history.slice(0, 1), 9)).not.toBe(latest);
    expect(latest).toBe(p.reminder(history.slice(2), 9));
    expect(live(history)).toBe(latest);
    expect(live(history)).toBe(live(history.slice(2)));
  }, 60_000);

  it("is the live call's composed text: composeAgentInstructions with its provider's modules", async () => {
    const p = await promptingFor(HERE_ROOT, 'shaped');
    const loader = await import('../../../src/agents/personas/prompt-loader.js');
    const { composeAgentInstructions } =
      await import('../../../src/agents/multi-agent/agent-instructions.js');
    const { getModelProvider } = await import('../../../src/agents/model-provider/factory.js');
    const persona = await loader.loadSystemPrompt('ferni', 'voice_agent');
    const base = await loader.loadModelBaseInstructions();
    const provider = getModelProvider(); // agent-setup.ts's modelProvider
    const modules = provider.getPromptModules();
    // The cascade carries both levels in the agent prompt, so the text is more than the persona.
    expect(provider.id).toBe('cartesia-cascade');
    expect(modules.modelInstructionsInAgentPrompt).toBe(true);
    expect(base.trim()).not.toBe('');
    expect(p.system).toBe(composeAgentInstructions(persona, base, modules));
    expect(p.system).not.toBe(persona);
    expect(p.system.startsWith(base.trim())).toBe(true);
    expect(p.system.endsWith(persona)).toBe(true);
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

describe('vertexGenerate (stand-in client)', () => {
  afterEach(() => {
    client.generate.mockClear();
  });
  const history: Turn[] = [
    { who: 'user', text: 'Hi.' },
    { who: 'agent', text: 'Hey.' },
    { who: 'user', text: 'My plant died.' },
  ];

  it('asks the way the cascade does: the reminder on the last caller turn, thinking MINIMAL, the seed', async () => {
    expect(await vertexGenerate('m')('SYS', history, 'be brief', 42)).toBe('Oh no.');
    expect(client.generate).toHaveBeenCalledWith({
      model: 'm',
      system: 'SYS',
      contents: [
        { role: 'user', parts: [{ text: 'Hi.' }] },
        { role: 'model', parts: [{ text: 'Hey.' }] },
        { role: 'user', parts: [{ text: 'My plant died.\n\n(be brief)' }] },
      ],
      thinkingLevel: 'MINIMAL',
      seed: 42,
    });
    await vertexGenerate('m')('SYS', history, 'be brief');
    expect(client.generate.mock.calls[1]?.[0]).toMatchObject({ seed: undefined });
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
