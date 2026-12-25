/**
 * checkIntentionCompletion in small-wins.ts: a completion word ("finally", "actually", "i did",
 * "did it") completes a pending intention only when the turn also names something from that
 * intention. Before, it completed whichever intention was open first. Fictional callers only.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../data-layer/integrations/trust-integration.js', () => ({
  indexSmallWin: vi.fn(),
}));

import { detectIntention, detectSmallWin, forgetSmallWinsUser } from '../small-wins.js';

const USER = 'member-intent-robin';

afterEach(() => {
  forgetSmallWinsUser(USER);
});

/** The stored intention, or a thrown error naming the phrasing, so a row fails loudly. */
function intend(text: string) {
  const intention = detectIntention(USER, text);
  if (!intention) throw new Error(`expected an intention from "${text}"`);
  return intention;
}

const OFF_TOPIC = [
  'I finally got groceries',
  'I actually got groceries',
  'I did get the groceries',
  'Did it, the groceries are put away',
];

describe('a completion word completes only the intention the turn is about', () => {
  it.each(OFF_TOPIC)('"%s" leaves "call the dentist" open', (text) => {
    const dentist = intend("I'll call the dentist");
    detectSmallWin(USER, text);
    expect(dentist.status).toBe('pending');
  });

  it('"i did call the dentist" completes it', () => {
    const dentist = intend("I'll call the dentist");
    const win = detectSmallWin(USER, 'i did call the dentist');
    expect(dentist.status).toBe('completed');
    expect(win?.id).toBe(dentist.linkedWinId);
  });

  it('a short shared word counts: "I finally fixed the car" completes "fix the car"', () => {
    const car = intend("I'll fix the car");
    detectSmallWin(USER, 'I finally fixed the car');
    expect(car.status).toBe('completed');
  });

  it('a shared word without a completion word completes nothing', () => {
    const car = intend("I'll fix the car");
    detectSmallWin(USER, 'the car is making a weird noise again');
    expect(car.status).toBe('pending');
  });

  it('with two open, only the one the turn names completes', () => {
    const dentist = intend("I'll call the dentist");
    const car = intend("I'm going to fix the car");
    detectSmallWin(USER, 'I finally fixed the car');
    expect(dentist.status).toBe('pending');
    expect(car.status).toBe('completed');
  });
});
