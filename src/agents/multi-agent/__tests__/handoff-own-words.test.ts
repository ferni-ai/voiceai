/**
 * HANDOFF_OWN_WORDS (handoff-own-words.ts): off, the pair's stock line; on, one short line
 * written for the moment, and "Here's Peter." when the written one is late, a stock line or
 * says something the caller never said. A hard moment keeps its fixed line, no model asked.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import { HANDOFF_BANTER } from '../../../services/team-engagement/banter.js';
import { noteCrisisVerdictPending } from '../../safety/crisis-gate-signal.js';
import { plainHandoff } from '../family-table.js';
import { handoverLine } from '../handoff-own-words.js';

const ON = { HANDOFF_OWN_WORDS: 'on' };
const ASK = 'My mortgage renews in March. Is Peter around?';
const STOCK_LINES = HANDOFF_BANTER.ferni['peter-john'].map((l) => l.replace(/\s*<[^>]+>/g, ''));

const call = (words: string) => ({
  personaId: 'ferni',
  session: { history: { items: [{ type: 'message', role: 'user', textContent: words }] } },
});

async function said(written: string, to = 'peter-john', words = ASK): Promise<string> {
  return handoverLine(call(words), { targetPersonaId: to }, 'call', {
    env: ON,
    actor: async () => written,
  });
}

afterEach(() => {
  vi.useRealTimers();
});

describe('HANDOFF_OWN_WORDS', () => {
  it.each([{}, { HANDOFF_OWN_WORDS: 'off' }])('off (%o): the stock line, no model', async (env) => {
    const actor = vi.fn(async () => "Here's Peter.");
    const request = { targetPersonaId: 'peter-john' };
    const line = await handoverLine(call(ASK), request, 'call', { env, actor });
    expect(HANDOFF_BANTER.ferni['peter-john']).toContain(line);
    expect(actor).not.toHaveBeenCalled();
  });

  it('on: says the written line, asked for with the teammate and what was just said', async () => {
    const actor = vi.fn(
      async (_system: string, _prompt: string) => "Here's Peter for that mortgage."
    );
    const request = { targetPersonaId: 'peter-john' };
    const line = await handoverLine(call(ASK), request, 'call', { env: ON, actor });
    expect(line).toBe("Here's Peter for that mortgage.");
    const prompt = actor.mock.calls[0][1];
    expect(prompt).toContain(ASK);
    expect(prompt).toContain('Peter (he/him)');
    expect(prompt).not.toContain('{to}');
  });

  it.each([
    ...STOCK_LINES,
    "Here's Peter, he's great.",
    "Here's Peter, ready for that mortgage.",
    'Peter knows your mortgage.',
    'Want Peter for that mortgage?',
    "Here's Peter for your retirement.",
    'Someone is here for your mortgage.',
    "I'll have Peter here for that mortgage.",
    'I’ll have Peter here for that mortgage.',
    'Peter for that mortgage.',
    "Here's Peter, she can look over that mortgage.",
    '',
  ])('on: "%s" is refused for the plain line', async (written) => {
    expect(await said(written)).toBe("Here's Peter.");
  });

  it.each([
    ['Is Maya around?', 'maya-santos', 'Here she is.'],
    ['Is Naya around?', 'nayan-patel', 'Here he is.'],
  ])('on: "%s" can be answered without the name', async (words, to, line) => {
    expect(await said(line, to, words)).toBe(line);
  });

  it('on: the wrong pronoun is refused', async () => {
    expect(await said('Here he is.', 'maya-santos', 'Is Maya around?')).toBe("Here's Maya.");
  });

  it('on: the teammate is named when the caller named nobody', async () => {
    const words = 'We want a send-off for our neighbor.';
    expect(await said('Here she is.', 'jordan-taylor', words)).toBe("Here's Jordan.");
  });

  it.each([
    ['a hard mood', ASK, 'grief'],
    ['hard news', 'My dad died last night. Is Peter around?', undefined],
    ['hard news late in a long turn', `${`${ASK} `.repeat(8)}My dad died last night.`, undefined],
  ])('on: %s keeps the fixed line and never asks a model', async (_why, words, userEmotion) => {
    const actor = vi.fn(async () => "Here's Peter.");
    const request = { targetPersonaId: 'peter-john', userEmotion };
    const line = await handoverLine(call(words), request, 'call', { env: ON, actor });
    expect(line).toBe(plainHandoff('peter-john'));
    expect(actor).not.toHaveBeenCalled();
  });

  it('on: hard news while the line is written keeps the fixed line', async () => {
    const agent = call(ASK);
    const actor = async (): Promise<string> => {
      const textContent = 'My dad died last night.';
      agent.session.history.items.push({ type: 'message', role: 'user', textContent });
      return "Here's Peter.";
    };
    const line = await handoverLine(agent, { targetPersonaId: 'peter-john' }, 'call', {
      env: ON,
      actor,
    });
    expect(line).toBe(plainHandoff('peter-john'));
  });

  it('on: a reply held for a crisis read keeps the fixed line and never asks a model', async () => {
    const agent = call(ASK);
    noteCrisisVerdictPending(agent.session, new Promise(() => {}));
    const actor = vi.fn(async () => "Here's Peter.");
    const request = { targetPersonaId: 'peter-john' };
    const line = await handoverLine(agent, request, 'call', { env: ON, actor });
    expect(line).toBe(plainHandoff('peter-john'));
    expect(actor).not.toHaveBeenCalled();
  });

  it('on: a crisis read that starts while the line is written keeps the fixed line', async () => {
    const agent = call(ASK);
    const actor = async (): Promise<string> => {
      noteCrisisVerdictPending(agent.session, new Promise(() => {}));
      return "Here's Peter.";
    };
    const request = { targetPersonaId: 'peter-john' };
    const line = await handoverLine(agent, request, 'call', { env: ON, actor });
    expect(line).toBe(plainHandoff('peter-john'));
  });

  it('on: once the read comes back clear, the written line is said', async () => {
    const agent = call(ASK);
    noteCrisisVerdictPending(agent.session, Promise.resolve());
    await new Promise((r) => {
      setTimeout(r, 0);
    });
    const actor = async (): Promise<string> => "Here's Peter.";
    const request = { targetPersonaId: 'peter-john' };
    expect(await handoverLine(agent, request, 'call', { env: ON, actor })).toBe("Here's Peter.");
  });

  it('on: hard news from earlier in the call keeps the fixed line', async () => {
    const agent = call('My dad died last night.');
    for (const textContent of [...Array.from({ length: 12 }, () => 'He had a mortgage.'), ASK]) {
      agent.session.history.items.push({ type: 'message', role: 'user', textContent });
    }
    const actor = vi.fn(async () => "Here's Peter.");
    const request = { targetPersonaId: 'peter-john' };
    const line = await handoverLine(agent, request, 'call', { env: ON, actor });
    expect(line).toBe(plainHandoff('peter-john'));
    expect(actor).not.toHaveBeenCalled();
  });

  it('on: a late line is dropped after 900 ms', async () => {
    vi.useFakeTimers();
    let line = '';
    const actor = async (): Promise<string> => new Promise(() => {});
    const pending = handoverLine(call(ASK), { targetPersonaId: 'peter-john' }, 'call', {
      env: ON,
      actor,
    });
    void Promise.resolve(pending).then((l) => {
      line = l;
    });
    await vi.advanceTimersByTimeAsync(899);
    expect(line).toBe('');
    await vi.advanceTimersByTimeAsync(1);
    expect(line).toBe("Here's Peter.");
  });
});
