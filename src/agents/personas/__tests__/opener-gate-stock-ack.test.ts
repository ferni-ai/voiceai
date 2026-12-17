/**
 * STOCK_ACK_OPENER on the opener gate (#5337): "Fair enough." opened three Alex
 * replies running on dev (rt-1215-alex-customer-service). On, it counts like a
 * reaction word, one kept every OPENER_EVERY stripped replies. Off, the gate is
 * exactly as before: every "Fair enough." goes through.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  OPENER_EVERY,
  OpenerGate,
  openingDecidable,
  PLAYFUL_INTERJECTION,
  withStockAcks,
} from '../opener-gate.js';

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

describe('openingDecidable with stock acknowledgements', () => {
  const words = withStockAcks(PLAYFUL_INTERJECTION);

  it('waits while a reply may still become "Fair enough."', () => {
    expect(openingDecidable('Fair ', words)).toBe(false);
    expect(openingDecidable('Fair enou', words)).toBe(false);
    expect(openingDecidable('Fair enough. W', words)).toBe(false);
    expect(openingDecidable('Fair enough. What ', words)).toBe(true);
    expect(openingDecidable('Fair point about ', words)).toBe(true);
  });

  it('off: decides on the first real word, as before', () => {
    expect(openingDecidable('Fair ')).toBe(true);
    expect(openingDecidable('Fair ', PLAYFUL_INTERJECTION)).toBe(true);
  });
});
