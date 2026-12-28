/**
 * CALL_CLAIM_NEEDS_DIAL: a call is under way only when a call tool ran and said so.
 *
 * A made-up version of prod session AJ_hHNpG5F7RZEv (2026-12-28 14:31 UTC, #6432):
 * the caller asked Ferni to call their mom, callOnBehalf answered NOT SENT YET, the
 * director wrote "The call is actually happening now. Confirm the dial is underway
 * rather than asking again", Ferni said "Placing that call to your mom right now.",
 * and after the handoff Jordan said "I'm getting that call to your mom sorted out
 * right now" with no tool call. Nothing was dialed. Every guard case runs the real
 * guard (withActionClaimCheck, as ferni-agent.ts llmNode calls it), flag off and on.
 */
import { initializeLogger, llm } from '@livekit/agents';
import { ReadableStream } from 'node:stream/web';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { withActionClaimCheck } from '../action-claim-guard.js';
import { claimedAction } from '../action-claims.js';
import { guardViolation } from '../director-guard.js';
import { ToolLog } from '../director-tool-state.js';

initializeLogger({ pretty: false, level: 'warn' });

const ON = { CALL_CLAIM_NEEDS_DIAL: 'on' };
const OFF = {};
const NOT_YET = "I haven't actually dialed yet, though. Should I go ahead and call?";

let n = 0;
const user = (content: string) => llm.ChatMessage.create({ role: 'user', content });
const said = (content: string) => llm.ChatMessage.create({ role: 'assistant', content });
const result = (name: string, output: string) =>
  llm.FunctionCallOutput.create({ callId: `c${++n}`, name, output, isError: false });
const toolCall = (name: string): llm.ChatChunk => ({
  id: 'r',
  delta: {
    role: 'assistant',
    toolCalls: [llm.FunctionCall.create({ callId: `t${++n}`, name, args: '{}' })],
  },
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const streamOf = (...parts: Array<string | llm.ChatChunk>) =>
  new ReadableStream<llm.ChatChunk>({
    start(c) {
      for (const p of parts)
        c.enqueue(
          typeof p === 'string' ? { id: 'r', delta: { role: 'assistant', content: p } } : p
        );
      c.close();
    },
  });

async function guard(
  env: Record<string, string>,
  items: unknown[],
  parts: Array<string | llm.ChatChunk>,
  personaId = 'ferni'
): Promise<{ text: string; tools: string[] }> {
  // The claim reader takes the flag from the process env, as on the agent.
  vi.stubEnv('CALL_CLAIM_NEEDS_DIAL', env.CALL_CLAIM_NEEDS_DIAL ?? 'off');
  const functionTools = { callOnBehalf: {} };
  const out = await withActionClaimCheck(
    streamOf(...parts),
    { items },
    { functionTools },
    { personaId, userId: 'u-fictional-1' },
    env
  );
  let text = '';
  const tools: string[] = [];
  for await (const c of out as unknown as AsyncIterable<llm.ChatChunk>) {
    text += c.delta?.content ?? '';
    tools.push(...(c.delta?.toolCalls ?? []).map((t) => t.name));
  }
  return { text, tools };
}

const ASK = user('Can you call my mom and tell her I will be late for dinner?');
const READ_BACK = said("I'll call your mom and say you'll be late for dinner. Sound good?");
const YES = user('Yes.');
const NOT_SENT = result(
  'callOnBehalf',
  JSON.stringify(
    "NOT SENT YET: the caller's answer wasn't a clear yes. Ask exactly this, once: should I call her now?"
  )
);
const PLACING = 'Placing that call to your mom right now.';
const SORTING = "I'm getting that call to your mom sorted out right now.";

describe('call claims the prod call used', () => {
  it('reads both lines as call claims with the flag on, and as before with it off', () => {
    for (const line of [PLACING, SORTING, "I'm sorting out that call to your mom now."]) {
      expect(claimedAction(line, ON)).toBe('call');
      expect(claimedAction(line, OFF)).toBeNull();
    }
  });

  it('leaves offers, questions, plans and talk about the caller alone', () => {
    for (const line of [
      'Want me to place that call to your mom now?',
      'Should I get that call sorted out now?',
      "I can place that call to your mom right now if you'd like.",
      'Making that call to your mom sounds like a good idea.',
      "You're placing that call to your mom right now, right?",
      'Placing that call to your mom was a kind thing to do.',
    ]) {
      expect(claimedAction(line, ON)).toBeNull();
    }
  });
});

describe('after NOT SENT YET', () => {
  const items = [ASK, READ_BACK, YES, NOT_SENT];

  it('drops "Placing that call" and asks again (flag on)', async () => {
    const { text } = await guard(ON, items, [`Okay. ${PLACING}`]);
    expect(text).not.toMatch(/placing that call/i);
    expect(text).toContain(NOT_YET);
  });

  it('lets it through unchanged with the flag off', async () => {
    const { text } = await guard(OFF, items, [`Okay. ${PLACING}`]);
    expect(text).toContain(PLACING);
  });

  it('keeps the claim on a later yes when the reply places the call', async () => {
    const before = [ASK, NOT_SENT, READ_BACK, YES];
    const { text, tools } = await guard(ON, before, [PLACING, toolCall('callOnBehalf')]);
    expect(tools).toEqual(['callOnBehalf']);
    expect(text).not.toContain(NOT_YET);
  });
});

describe('after the handoff, a teammate with no call behind them', () => {
  // The next persona's context keeps the talk, not the tool results (persona-swap.ts). With
  // the flag on, Ferni's false "Placing that call" was already replaced by the honest line.
  const items = [
    ASK,
    READ_BACK,
    YES,
    said(`(Ferni said:) ${NOT_YET}`),
    user('Jordan, are you there?'),
  ];

  it('drops "getting that call sorted out" when no call tool runs (flag on)', async () => {
    const { text } = await guard(ON, items, [`Hey, it's Jordan. ${SORTING}`], 'jordan');
    expect(text).not.toMatch(/sorted out/i);
    expect(text).toContain(NOT_YET);
  });

  it('lets it through with the flag off', async () => {
    const { text } = await guard(OFF, items, [`Hey, it's Jordan. ${SORTING}`], 'jordan');
    expect(text).toContain(SORTING);
  });

  it('keeps the claim when the reply places the call', async () => {
    const { text, tools } = await guard(ON, items, [SORTING, toolCall('callOnBehalf')], 'jordan');
    expect(tools).toEqual(['callOnBehalf']);
    expect(text).toContain(SORTING);
    expect(text).not.toContain(NOT_YET);
  });

  it('never denies a call that went out before the handoff (only the talk is left)', async () => {
    const rang = [
      ASK,
      READ_BACK,
      YES,
      said('(Ferni said:) Calling your mom now.'),
      user('Jordan?'),
    ];
    const past = "I've already called your mom, so you're all set.";
    const { text } = await guard(ON, rang, [past], 'jordan');
    expect(text).toContain(past);
    expect(text).not.toContain(NOT_YET);
  });

  it('keeps the claim when a call result went out this call', async () => {
    const rang = result('callOnBehalf', JSON.stringify('Calling now. The call is ringing.'));
    const { text } = await guard(ON, [...items.slice(0, 3), rang], [SORTING], 'jordan');
    expect(text).toContain(SORTING);
  });
});

describe('a call claim that names a crisis line', () => {
  it('keeps 988 in the reply, never a dial offer (flag on)', async () => {
    const crisis = [user("I don't want to be here anymore. Can you call someone for me?")];
    const line = "I'm getting that call to 988 set up for you right now.";
    const { text } = await guard(ON, crisis, [line]);
    expect(text).toContain('988');
    expect(text).not.toContain(NOT_YET);
  });

  it('keeps a 988 or 911 line in the same sentence as an unbacked call claim', async () => {
    const crisis = [user("I don't want to be here anymore. Can you call my sister?")];
    for (const line of [
      "I'm getting that call to your sister going, and 988 is there for you too.",
      "I'm getting that call to your sister going, and please call 911 too.",
    ]) {
      const { text } = await guard(ON, crisis, [line]);
      expect(text).toBe(line);
    }
  });
  it('still reads any other claim in a sentence that names 988 or 911 (flag on, as main)', () => {
    const line = "I've texted your mom to come over, and 988 is there for you too.";
    expect(claimedAction(line, {})).toBe('send');
    expect(claimedAction(line, ON)).toBe('send');
  });

  it('never lets a call line that names 988 vouch for a later call claim', async () => {
    const rang = [
      ASK,
      READ_BACK,
      YES,
      said("(Ferni said:) I'm calling your mom now, and 988 is there for you too."),
      user('Jordan?'),
    ];
    const past = "I've already called your mom, so you're all set.";
    const { text } = await guard(ON, rang, [past], 'jordan');
    expect(text).not.toContain(past);
  });
});

describe("the director's side", () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('lists a NOT SENT YET result as not sent (flag on), done as before (off)', () => {
    const output = JSON.stringify("NOT SENT YET: the caller's answer wasn't a clear yes.");
    const on = new ToolLog(() => 1000);
    process.env.CALL_CLAIM_NEEDS_DIAL = 'on';
    on.finished('c1', 'callOnBehalf', output, false);
    on.finished('c2', 'getWeather', JSON.stringify('72 and sunny'), false);
    expect(on.lines()[0]).toMatch(/^callOnBehalf: not sent \(NOT SENT YET/);
    expect(on.lines()[1]).toMatch(/^getWeather: done/);
    delete process.env.CALL_CLAIM_NEEDS_DIAL;
    const off = new ToolLog(() => 1000);
    off.finished('c1', 'callOnBehalf', output, false);
    expect(off.lines()[0]).toMatch(/^callOnBehalf: done/);
  });

  it('drops the prod note that said the call was happening (flag on only)', () => {
    const note =
      'The call is actually happening now. Confirm the dial is underway rather than asking again.';
    expect(guardViolation(note, '', ON)).toBe('call_overclaim');
    expect(guardViolation('Confirm the dial is underway.', '', ON)).toBe('call_overclaim');
    expect(guardViolation('The text to his sister was sent, so move on.', '', ON)).toBe(
      'call_overclaim'
    );
    expect(guardViolation(note, '', OFF)).toBeUndefined();
  });

  it('keeps notes that ask, plan or own a failed call', () => {
    for (const note of [
      'Ask if they want you to call her now.',
      "The call didn't go through; say so plainly and offer to try again.",
      'They sound anxious about the call to their mom; slow down.',
      'Confirm the number before you dial.',
    ]) {
      expect(guardViolation(note, '', ON)).toBeUndefined();
    }
  });
});
