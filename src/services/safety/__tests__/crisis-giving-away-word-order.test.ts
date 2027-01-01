/**
 * Giving one's belongings away is one preparatory sign (crisis-patterns.ts), whichever verb
 * form and word order the caller uses: "gave away my things" and "gave my things away" read
 * alike, at the same indicator and severity as "giving away my things". Both orders share one
 * verb list. Nothing else about the read changes.
 *
 * Every line here is invented.
 */
import { describe, expect, it } from 'vitest';

import { detectCrisis } from '../crisis-guard.js';
import { SEVERITY } from '../crisis-severity.js';

const readOf = (line: string) => {
  const { isCrisis, severity, indicators, subject } = detectCrisis(line);
  return { isCrisis, severity, indicators, subject };
};

const PASSIVE_SELF = {
  isCrisis: true,
  severity: SEVERITY.passive,
  indicators: ['passive_ideation'],
  subject: 'self',
};

describe('giving belongings away reads the same with any verb form, in either order', () => {
  it.each([
    // Forward order, the verb forms beside "giving".
    'I gave away my belongings yesterday',
    'I want to give away all my possessions',
    // Reversed order, every verb form.
    'giving my things away before I go',
    "I've been giving all my stuff away this week",
    'I gave my belongings away yesterday',
    'I want to give all my possessions away',
  ])('%s', (line) => {
    expect(readOf(line)).toEqual(PASSIVE_SELF);
  });
});

describe('lines the verb list and word order do not touch read as before', () => {
  it('the forward order with "giving" still reads as giving belongings away', () => {
    expect(readOf('I have been giving away my stuff before the move')).toEqual(PASSIVE_SELF);
  });

  it('a line with no giving away still reads as nothing', () => {
    const read = detectCrisis('we packed the kitchen today');
    expect(read.isCrisis).toBe(false);
    expect(read.severity).toBe(0);
    expect(read.indicators).toEqual([]);
  });
});
