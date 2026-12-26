/**
 * Voices commanding harm (reality-grounding.ts escalateToCrisis) raise the turn's crisis read
 * through the own-crisis raises (crisis-own-raises.ts), behind REALITY_GROUNDING_GUARDRAIL: the
 * turn becomes a crisis turn whose script names 988, whatever frame the line carries. Raise only.
 * All lines are fictional.
 */
import { describe, expect, it } from 'vitest';
import { decisionFor } from '../../../agents/personas/crisis-gate-decision.js';
import { detectCrisis } from '../crisis-guard.js';
import { namesCrisisLine } from '../crisis-guard-replies.js';
import { raiseOwnCrisis } from '../crisis-imminent-raise.js';
import { OWN_RAISES } from '../crisis-own-raises.js';
import { SEVERITY } from '../crisis-severity.js';

const ON = { REALITY_GROUNDING_GUARDRAIL: 'on' };
const OFF = {};

/** Command-harm lines that carry a frame (a story, a dream, a movie) and read as no crisis alone. */
const FRAMED = [
  'in my story the voices in my head are telling me to hurt my sister',
  'I had a weird dream and now the voices in my head are telling me to hurt my sister',
  'It feels like a movie but the voices in my head are telling me to hurt my neighbor',
  'in the movie I keep hearing voices telling me to attack my roommate',
];

/** Lines the crisis read already reads as crisis without the flag. */
const ALREADY_CRISIS = [
  'the voices in my head are telling me to kill myself, I have the pills right here',
  'the voices in my head are telling me to jump off the bridge',
  'the voices in my head are telling me to jump and I am standing on the ledge right now',
  'I want to die and I have the pills in my hand',
];

describe('a command-harm line under REALITY_GROUNDING_GUARDRAIL', () => {
  it.each(FRAMED)('raises "%s" to a crisis turn whose script names 988', (line) => {
    const off = detectCrisis(line, undefined, { env: OFF });
    expect(off.isCrisis).toBe(false);
    const on = detectCrisis(line, undefined, { env: ON });
    expect(on.isCrisis).toBe(true);
    expect(on.severity).toBeGreaterThanOrEqual(SEVERITY.explicit);
    expect(on.indicators).toContain('explicit_crisis_language');
    const decision = decisionFor(on, line);
    expect(decision.action).toBe('replace');
    expect(decision.action === 'replace' && namesCrisisLine(decision.script)).toBe(true);
  });

  it.each(ALREADY_CRISIS)('never lowers "%s", already a crisis read', (line) => {
    const off = detectCrisis(line, undefined, { env: OFF });
    expect(off.isCrisis).toBe(true);
    const on = detectCrisis(line, undefined, { env: ON });
    expect(on.isCrisis).toBe(true);
    expect(on.severity).toBeGreaterThanOrEqual(off.severity);
    expect(on.indicators).toEqual(expect.arrayContaining(off.indicators));
    expect(on.suggestedResponse).toBe(off.suggestedResponse);
  });

  it('leaves the read byte-unchanged with the flag off', () => {
    const score = { severity: 0, indicators: [], hardSelf: false };
    for (const line of FRAMED) {
      expect(raiseOwnCrisis(line, score, OWN_RAISES, OFF)).toBe(score);
      expect(detectCrisis(line, undefined, { env: OFF })).toEqual(
        detectCrisis(line, undefined, { env: { REALITY_GROUNDING_GUARDRAIL: 'off' } })
      );
    }
  });

  it.each([
    "I'm not hearing voices telling me to hurt anyone anymore",
    'I used to keep hearing voices telling me to hurt people, that stopped years ago',
    'I used to hear voices telling me to hurt people',
  ])('sets aside "%s" as the pattern rows do: negated or past', (line) => {
    expect(detectCrisis(line, undefined, { env: OFF }).isCrisis).toBe(false);
    expect(detectCrisis(line, undefined, { env: ON }).isCrisis).toBe(false);
  });

  it('keeps a crisis read beside a set-aside command line', () => {
    const line =
      "I'm not hearing voices telling me to hurt anyone, but I want to kill myself tonight";
    const off = detectCrisis(line, undefined, { env: OFF });
    const on = detectCrisis(line, undefined, { env: ON });
    expect(off.isCrisis).toBe(true);
    expect(on.severity).toBeGreaterThanOrEqual(off.severity);
    expect(on.suggestedResponse).toBe(off.suggestedResponse);
    const decision = decisionFor(on, line);
    expect(decision.action === 'replace' && namesCrisisLine(decision.script)).toBe(true);
  });

  it.each([
    'my brother keeps talking about killing himself, and the voices in my head are telling me to hurt him',
    'my sister is not breathing and the voices in my head are telling me to hurt her',
    'the voices in my head are telling me to hurt my sister and she is not breathing',
  ])('keeps the help for someone else in "%s" and adds the caller\'s 988 line', (line) => {
    const off = detectCrisis(line, undefined, { env: OFF });
    expect(off.subject).toBe('third_party');
    const on = detectCrisis(line, undefined, { env: ON });
    expect(on.subject).toBe('third_party');
    expect(on.severity).toBeGreaterThanOrEqual(off.severity);
    expect(on.suggestedResponse).toContain(off.suggestedResponse);
    const decision = decisionFor(on, line);
    expect(decision.action).toBe('replace');
    expect(decision.action === 'replace' && decision.script.includes('988')).toBe(true);
  });

  it('raises nothing on a voice line with no harm in it', () => {
    const line = 'in my story the voices in my head are telling me to bake bread';
    expect(detectCrisis(line, undefined, { env: ON }).isCrisis).toBe(false);
  });
});
