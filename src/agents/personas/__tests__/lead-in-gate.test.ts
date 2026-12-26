/**
 * LEAD_IN_GATE (#6302): a stock lead-in stays once per 8 replies of the call and
 * is otherwise dropped where it drops cleanly. Replies are from the dev nightly of 2026-12-26.
 */
import { ReadableStream } from 'node:stream/web';
import { describe, expect, it } from 'vitest';

import { TURN_CONTEXT_HEADER } from '../../multi-agent/turn-context-header.js';
import { withLeadInGate } from '../lead-in-gate.js';
import type { HistoryItem } from '../name-gate.js';

const ON = { LEAD_IN_GATE: 'on' };

function streamOf(pieces: string[]): ReadableStream<string> {
  return new ReadableStream<string>({
    start(c) {
      for (const p of pieces) c.enqueue(p);
      c.close();
    },
  });
}

async function readAll(s: ReadableStream<unknown>): Promise<string> {
  let out = '';
  for await (const chunk of s) out += String(chunk);
  return out;
}

const said = (...texts: string[]): HistoryItem[] =>
  texts.map((t) => ({ type: 'message', role: 'assistant', textContent: t }));

/** The reply through the gate, whole and split into 1-3 character pieces. */
async function gate(
  reply: string,
  history: HistoryItem[],
  env: Record<string, string> = ON
): Promise<string> {
  const whole = await readAll(withLeadInGate(streamOf([reply]), { history, env }));
  const pieces = reply.match(/[\s\S]{1,3}/g) ?? [];
  const split = await readAll(withLeadInGate(streamOf(pieces), { history, env }));
  expect(split).toBe(whole);
  return whole;
}

const USED = said('Honestly, it was a lot.', "I mean, you actually did it, that's literally huge.");

describe('LEAD_IN_GATE', () => {
  it('off: nothing changes', async () => {
    const r = 'Good for you. Honestly, sometimes practical makes no sense at all.';
    expect(await gate(r, USED, {})).toBe(r);
  });

  it('keeps a lead-in the last replies did not say, once in the reply', async () => {
    expect(await gate('Honestly, that is a big deal. Honestly, it is.', [])).toBe(
      'Honestly, that is a big deal. It is.'
    );
  });

  it('shares one budget: any lead-in in the last replies holds back every other kind', async () => {
    expect(await gate('Actually, that is a big deal.', said('Honestly, it was a lot.'))).toBe(
      'That is a big deal.'
    );
    expect(await gate('Honestly, that is a big deal. I mean, you did it.', [])).toBe(
      'Honestly, that is a big deal. You did it.'
    );
  });

  it.each([
    [
      'Good for you. Honestly, sometimes practical makes no sense at all.',
      'Good for you. Sometimes practical makes no sense at all.',
    ],
    [
      'Yeah, honestly, some days that is the best possible plan.',
      'Yeah, some days that is the best possible plan.',
    ],
    ['Honestly, been there. No big deal.', 'Been there. No big deal.'],
    ['I was just thinking about that resume, actually.', 'I was just thinking about that resume.'],
    [
      'I was just thinking about that resume, actually, and hoping it went well.',
      'I was just thinking about that resume, and hoping it went well.',
    ],
    ["Uh, you actually sent it, that's huge.", "Uh, you sent it, that's huge."],
    ["Ah, that's actually a classic myth.", "Ah, that's a classic myth."],
    ['I mean, an early night sounds pretty great.', 'An early night sounds pretty great.'],
    ['Well, I mean, Lisbon is beautiful.', 'Well, Lisbon is beautiful.'],
    ['And, uh, honestly, that you sounded a bit heavy.', 'And, uh, that you sounded a bit heavy.'],
  ])('drops a repeat: %s', async (reply, want) => {
    expect(await gate(reply, USED)).toBe(want);
  });

  it.each([
    'Honestly? No idea.',
    'I mean what I said.',
    'Actually doing it is the hard part.',
    'How are you, actually?',
    'I think so. I really do.',
  ])('leaves a word that is content, not a lead-in: %s', async (reply) => {
    expect(await gate(reply, USED)).toBe(reply);
  });

  it('a lead-in may come back once 8 replies have gone without it', async () => {
    const quiet = said(...Array.from({ length: 8 }, () => 'Sounds good.'));
    const history = [...said('Honestly, it was a lot.'), ...quiet];
    expect(await gate('Honestly, I would go.', history)).toBe('Honestly, I would go.');
    const recent = [...said('Honestly, it was a lot.'), ...quiet.slice(1)];
    expect(await gate('Honestly, I would go.', recent)).toBe('I would go.');
  });

  it("counts only replies, not the caller's words", async () => {
    const caller: HistoryItem[] = [
      { type: 'message', role: 'user', textContent: 'Honestly, I actually loved it.' },
      ...said('That is great.'),
    ];
    expect(await gate('Honestly, I would go.', caller)).toBe('Honestly, I would go.');
  });

  it.each(['Honestly, yes.', 'I mean, yes.', 'You actually did it.', "That's literally huge."])(
    'counts a lead-in wherever it was said: %s',
    async (earlier) => {
      expect(await gate('Honestly, I would go.', said(earlier))).toBe('I would go.');
    }
  );

  it('a background note does not spend the budget', async () => {
    const note = said(`${TURN_CONTEXT_HEADER}\nHonestly, they had a long day.`);
    expect(await gate('Honestly, that is fair.', note)).toBe('Honestly, that is fair.');
  });

  it('an intensifier before a name stays: dropping it there reads wrong', async () => {
    const r = 'That was literally Ferni at his best.';
    expect(await gate(r, USED)).toBe(r);
  });

  it('words before a tool call stay before it', async () => {
    const tool = { id: 'c', delta: { role: 'assistant', toolCalls: [{ name: 'timer' }] } };
    const input = new ReadableStream<unknown>({
      start(c) {
        for (const p of ['Good for you, honestly,', tool, ' it helps.']) c.enqueue(p);
        c.close();
      },
    });
    const out: unknown[] = [];
    for await (const c of withLeadInGate(input as never, { history: USED, env: ON })) out.push(c);
    const at = out.indexOf(tool);
    expect(out.slice(0, at).join('')).toBe('Good for you, ');
    expect(out.slice(at + 1).join('')).toBe(' it helps.');
  });

  it('never touches a reply carrying crisis guidance', async () => {
    const r = 'Honestly, I am really glad you told me.';
    const out = await readAll(
      withLeadInGate(streamOf([r]), { history: USED, guided: true, env: ON })
    );
    expect(out).toBe(r);
  });

  it('holds nothing back when no lead-in is coming', async () => {
    const outs: string[] = [];
    const s = withLeadInGate(streamOf(['That sounds ', 'like a big ', 'job for one ', 'day. ']), {
      history: USED,
      env: ON,
    });
    for await (const c of s) outs.push(String(c));
    expect(outs[0]).toBe('That ');
    expect(outs.join('')).toBe('That sounds like a big job for one day. ');
  });
});
