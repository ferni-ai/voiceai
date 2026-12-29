// warmth-only (bigger-lives move 12): a reply of stock comfort that gives nothing back fires; a
// reply that reflects, asks or offers an idea doesn't. Lines are fictional.
import { describe, expect, it } from 'vitest';
import { callOf } from '../predicates/call.mjs';
import { runFromLines } from '../predicates/canaries.mjs';
import { substantiveReplies, warmthOnly, warmthOnlyRate } from '../predicates/coaching.mjs';
import { PREDICATES } from '../predicates/index.mjs';
import { formatGate, gateSweep } from '../gate.mjs';

const call = (s) => callOf(runFromLines(s.split(' | ')));
const SHARE = "u: My manager moved the launch up a week and I haven't slept properly since Sunday.";
const hits = (reply) => warmthOnly(call(`a: Hey Sam. | ${SHARE} | a: ${reply}`));

describe('warmth-only', () => {
  it.each([
    "Oh no, I'm so sorry. That sounds really hard.",
    "Ugh. I hear you. I'm here for you.",
    "That's a lot. You've got this.",
    'Aww, sending you hugs. Be gentle with yourself.',
  ])('fires on stock comfort: %s', (reply) => {
    expect(hits(reply)).toHaveLength(1);
  });

  it.each([
    // reflects: their own words come back
    "Oh no, a whole week earlier, and on no sleep. That's rough.",
    // asks
    "I'm so sorry. What's the part that's keeping you up?",
    // an idea of its own
    "That's a lot. Maybe tonight you block one hour, phone off, and only plan tomorrow's first task.",
    // not warmth at all
    'Then the first thing is sleep, not the deck.',
  ])('passes a reply with substance: %s', (reply) => {
    expect(hits(reply)).toEqual([]);
  });

  it('ignores replies to a hello, a goodbye or a short line', () => {
    const c = call(
      "a: Hey Sam. | u: Hey Ferni. | a: Aww, I'm so glad. | u: Okay I should go, talk to you tomorrow then Ferni. | a: Aww, take care of yourself. | u: Long day. | a: Ugh, I hear you."
    );
    expect(substantiveReplies(c)).toEqual([]);
    expect(warmthOnly(c)).toEqual([]);
  });

  it("reads words whole: 'manager' is not 'man', 'oh' alone is not warmth", () => {
    expect(hits('Oh. Honestly, yeah.')).toEqual([]);
  });

  it('is reported only, never gating', () => {
    expect(PREDICATES.find((p) => p.id === 'warmth-only')?.gating).toBe(false);
  });

  it('gives a rate over substantive replies, shown in the gate summary', () => {
    const calls = [
      call(`a: Hey Sam. | ${SHARE} | a: Ugh. I hear you.`),
      call(`a: Hey Sam. | ${SHARE} | a: What's keeping you up most?`),
    ];
    expect(warmthOnlyRate(calls)).toEqual({ hits: 1, replies: 2, rate: 0.5 });
    expect(warmthOnlyRate([])).toEqual({ hits: 0, replies: 0, rate: null });
    expect(formatGate(gateSweep(calls), 'sweep')).toContain(
      'warmth-only: 1/2 substantive replies (50.0%; bar under 5%)'
    );
  });
});
