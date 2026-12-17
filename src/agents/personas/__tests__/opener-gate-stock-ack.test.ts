/**
 * STOCK_ACK_OPENER on the opener gate (#5337): "Fair enough." opened three Alex
 * replies running on dev (rt-1215-alex-customer-service). On, it counts like a
 * reaction word, one kept every OPENER_EVERY stripped replies. Off, the gate is
 * exactly as before: every "Fair enough." goes through.
 */
import { ReadableStream, type ReadableStreamDefaultController } from 'node:stream/web';
import { setImmediate as nextTick } from 'node:timers/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { OPENER_EVERY, OpenerGate } from '../opener-gate.js';

// The three replies Alex opened with "Fair enough." on dev, 2026-12-15.
const ALEX = [
  'Fair enough. What does he actually like?',
  'Fair enough. My brother Kev would tell me to just hand him fifty bucks.',
  'Fair enough. What does he actually do all day?',
];

const run = (gate: OpenerGate, replies: string[]): string[] => replies.map((r) => gate.decide(r));

describe('OpenerGate with STOCK_ACK_OPENER', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('off: every "Fair enough." goes through, and reaction words thin as before', () => {
    const replies = [...ALEX, 'Oh, that is wild.', 'Ha! No way.', 'Oh, sure.', 'Yeah, fine.'];
    expect(run(new OpenerGate(OPENER_EVERY, false, false, false), replies)).toEqual([
      ...ALEX,
      'Oh, that is wild.',
      'No way.',
      'Sure.',
      'Fine.',
    ]);
  });

  it('off by default: an unset env reads as off', () => {
    vi.stubEnv('STOCK_ACK_OPENER', '');
    expect(run(new OpenerGate(OPENER_EVERY, false, false), ALEX)).toEqual(ALEX);
  });

  it('on: keeps the first "Fair enough." and drops it from the next two', () => {
    expect(run(new OpenerGate(OPENER_EVERY, false, false, true), ALEX)).toEqual([
      ALEX[0],
      'My brother Kev would tell me to just hand him fifty bucks.',
      'What does he actually do all day?',
    ]);
  });

  it('on: reads the flag from the env', () => {
    vi.stubEnv('STOCK_ACK_OPENER', 'on');
    expect(run(new OpenerGate(OPENER_EVERY, false, false), ALEX)[1]).toBe(
      'My brother Kev would tell me to just hand him fifty bucks.'
    );
  });

  it('on: shares the one-in-OPENER_EVERY budget with reaction words', () => {
    const gate = new OpenerGate(OPENER_EVERY, false, false, true);
    expect(gate.decide('Oh, that is wild.')).toBe('Oh, that is wild.');
    expect(gate.decide("That's fair, I'll drop it.")).toBe("I'll drop it.");
    expect(gate.decide('Ha! Fair point. Go on.')).toBe('Go on.');
  });

  it('on: leaves "fair" alone when it is the content, not a stock reply', () => {
    const gate = new OpenerGate(OPENER_EVERY, false, false, true);
    gate.decide('Fair enough. Okay.'); // the kept one: what follows is not due
    for (const real of [
      'Fair point about the rent, though.',
      "That's fair to say about him.",
      'Fair enough that you were mad at him.',
    ]) {
      expect(gate.decide(real)).toBe(real);
    }
  });
});

describe('OpenerGate early decision with stock acknowledgements', () => {
  /** Stream `pieces` through the gate; how many went in before the first came out. */
  async function firstOutAfter(gate: OpenerGate, pieces: string[]): Promise<number> {
    let push!: ReadableStreamDefaultController<string>;
    const input = new ReadableStream<string>({ start: (c) => void (push = c) });
    const out: string[] = [];
    const reading = (async () => {
      for await (const chunk of gate.wrap(input) as unknown as AsyncIterable<string>)
        out.push(chunk);
    })();
    let after = pieces.length + 1;
    for (const [i, piece] of pieces.entries()) {
      push.enqueue(piece);
      // eslint-disable-next-line no-await-in-loop -- one piece at a time, as the model streams
      await nextTick();
      if (after > pieces.length && out.length > 0) after = i + 1;
    }
    push.close();
    await reading;
    return after;
  }

  // early (OPENER_GATE_EARLY), playful, stockAck: the production gate with the flag on.
  const gate = (stockAck: boolean, playful = true) =>
    new OpenerGate(OPENER_EVERY, true, playful, stockAck);

  it('on: waits while a reply may still become "Fair enough."', async () => {
    // "Fair ", "Fair enou" and "Fair enough. W" are undecided; "Fair enough. What " decides.
    expect(
      await firstOutAfter(gate(true), ['Fair ', 'enou', 'gh. W', 'hat ', 'does he like?'])
    ).toBe(4);
    // "Fair point" may still be a stock reply; "Fair point about " is content.
    expect(await firstOutAfter(gate(true), ['Fair', ' point', ' about ', 'the rent.'])).toBe(3);
  });

  it('off: decides on the first real word, as before', async () => {
    expect(await firstOutAfter(gate(false), ['Fair ', 'enough. What'])).toBe(1);
    expect(await firstOutAfter(gate(false, false), ['Fair ', 'enough. What'])).toBe(1);
  });
});
