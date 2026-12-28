/**
 * Ferni never states a memory he can't point to (memory-claim-guard.ts, memory-claims.ts).
 * Nightly sweep Dec 2026 (#4580): invented history on 2 to 4 calls a night, mostly the
 * memory quiz ("How did my move to Seattle go?" with no Seattle on record). Fictional
 * callers and facts only.
 */
import { ReadableStream } from 'node:stream/web';
import { describe, expect, it } from 'vitest';

import { withMemoryClaimGuard } from '../memory-claim-guard.js';
import {
  asksAboutSelf,
  claimGrounded,
  groundingOf,
  memoryClaimOf,
  specificsOf,
} from '../memory-claims.js';

const ON = { MEMORY_SPEECH_GROUNDED: 'on' };

type Ctx = { items: unknown[] };
const msg = (role: string, text: string): unknown => ({ type: 'message', role, content: [text] });

/** A call: instructions with a recall note, an earlier exchange, and the caller's latest words. */
function callWith(
  latest: string,
  recall = 'Recalled: mom lives in Tucson. Moving to Austin in March for Brightline.'
): Ctx {
  return {
    items: [
      msg('system', `You are Ferni.\n${recall}`),
      msg('user', 'Hey, it is me again.'),
      msg('assistant', 'Hey Dana! Your sister Priya sounds great.'),
      msg('user', latest),
    ],
  };
}

function replyOf(chunks: string[]): ReadableStream<string> {
  return new ReadableStream<string>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
}

async function spoken(
  chunks: string[],
  ctx: Ctx,
  env: Record<string, string> = ON
): Promise<string> {
  const out = await withMemoryClaimGuard(replyOf(chunks), ctx, env);
  const reader = (out as unknown as ReadableStream<string>).getReader();
  let text = '';
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    text += typeof next.value === 'string' ? next.value : '';
  }
  return text;
}

describe('memory claims', () => {
  it('reads names, places, numbers, months and days as specifics', () => {
    expect(specificsOf('You said your interview with Brightline is on Thursday at 3.')).toEqual([
      'brightline',
      'thursday',
      '3',
    ]);
    expect(specificsOf('Oh, I remember that.')).toEqual([]);
  });

  it('knows a question about the caller own life', () => {
    expect(asksAboutSelf('Where does my mom live?')).toBe(true);
    expect(asksAboutSelf('When am I moving to Austin?')).toBe(true);
    expect(asksAboutSelf('What is the capital of France?')).toBe(false);
  });

  it('a question is never a claim', () => {
    expect(memoryClaimOf('Did you tell me about Lisbon?', true)).toBeUndefined();
  });

  it('a cited claim stands on the record, not on Ferni own earlier words', () => {
    const grounding = groundingOf(callWith('How are things?'));
    const tucson = memoryClaimOf('You told me your mom lives in Tucson.', false);
    const priya = memoryClaimOf('You mentioned your sister Priya.', false);
    expect(tucson && claimGrounded(tucson, grounding)).toBe(true);
    // Priya is only in Ferni's own earlier reply: a memory he invented stays invented.
    expect(priya && claimGrounded(priya, grounding)).toBe(false);
  });

  it('matches a small number to its word', () => {
    const grounding = groundingOf(callWith('Hi', 'Recalled: has three kids.'));
    const claim = memoryClaimOf('You told me you have 3 kids.', false);
    expect(claim && claimGrounded(claim, grounding)).toBe(true);
  });
});

describe('withMemoryClaimGuard', () => {
  it('turns an invented cited memory into a question and ends the reply', async () => {
    const text = await spoken(
      ['Oh nice. ', 'You told me your trip to Lisbon was in June. ', 'How was it?'],
      callWith('I just got back from a trip.')
    );
    expect(text).toContain('Oh nice.');
    expect(text).not.toMatch(/You told me your trip/);
    expect(text).toContain('did you tell me your trip to Lisbon was in June?');
    expect(text).not.toContain('How was it?');
  });

  it('keeps a cited memory the record holds', async () => {
    const reply = ['You told me your mom lives in Tucson. ', 'Is she doing okay?'];
    expect(await spoken(reply, callWith('My mom called today.'))).toBe(reply.join(''));
  });

  it('a question about my life cannot ground its own answer', async () => {
    const text = await spoken(
      ['Your move to Seattle went really well, ', 'you loved the new place.'],
      callWith('How did my move to Seattle go?')
    );
    expect(text).not.toContain('went really well');
    expect(text).toContain("I don't think you've told me that one yet.");
  });

  it('answers from the record pass untouched', async () => {
    const reply = ['Your mom lives in Tucson.'];
    expect(await spoken(reply, callWith('Where does my mom live?'))).toBe(reply.join(''));
  });

  it('a statement with no specifics is never cut on a self question', async () => {
    const reply = ['You have a lot on your plate right now.'];
    expect(await spoken(reply, callWith('What should I do about my week?'))).toBe(reply.join(''));
  });

  it('shadow changes nothing', async () => {
    const reply = ['You told me your trip to Lisbon was in June. ', 'How was it?'];
    const text = await spoken(reply, callWith('Hi'), { MEMORY_SPEECH_GROUNDED: 'shadow' });
    expect(text).toBe(reply.join(''));
  });

  it('off changes nothing', async () => {
    const reply = ['You told me your trip to Lisbon was in June. ', 'How was it?'];
    expect(await spoken(reply, callWith('Hi'), {})).toBe(reply.join(''));
  });

  it('a claim found in a tool result stands', async () => {
    const ctx = callWith('What did I say about my dentist?', 'Recalled: nothing.');
    ctx.items.push({
      type: 'function_call_output',
      output: 'dentist appointment with Dr Okafor on Friday',
    });
    const reply = ['You said your appointment with Okafor is on Friday.'];
    expect(await spoken(reply, ctx)).toBe(reply.join(''));
  });
});
