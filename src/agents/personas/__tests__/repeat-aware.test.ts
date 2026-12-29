/**
 * REPEAT_AWARE (#6571): a three-word phrase the agent has said in two replies of the call is
 * named in the turn reminder, unless the caller said it or the turn is careful. Fictional lines.
 */
import { describe, expect, it } from 'vitest';

import { TURN_CONTEXT_HEADER } from '../../multi-agent/turn-context-header.js';
import { repeatNoteFor } from '../repeat-aware.js';

const ON = { REPEAT_AWARE: 'on' };
const ferni = (textContent: string) => ({ type: 'message', role: 'assistant', textContent });
const caller = (textContent: string) => ({ type: 'message', role: 'user', textContent });
/** The phrases the note names, in order ([] when there is no note). */
const named = (items: Parameters<typeof repeatNoteFor>[0]): string[] =>
  [...repeatNoteFor(items, { careful: false, env: ON }).matchAll(/"([^"]+)"/g)].map((m) => m[1]);

const LOOPED = [
  caller('I finally signed up for the ceramics class.'),
  ferni("That's such a brilliant step, really."),
  caller('And I told my boss I need Fridays off.'),
  ferni('Wow, such a brilliant step for you.'),
  caller('Yeah, we will see how it goes.'),
];

describe('REPEAT_AWARE', () => {
  it('names a phrase said in two replies, once per stretch of words', () => {
    expect(named(LOOPED)).toEqual(['such a brilliant']);
    expect(repeatNoteFor(LOOPED, { careful: false, env: ON })).toBe(
      `You've already said "such a brilliant" more than once on this call. Put it another way this time, or leave it out.`
    );
  });

  it('is silent when off, on a careful turn, or with nothing repeated', () => {
    expect(repeatNoteFor(LOOPED, { careful: false, env: {} })).toBe('');
    expect(repeatNoteFor(LOOPED, { careful: true, env: ON })).toBe('');
    expect(repeatNoteFor(LOOPED.slice(0, 3), { careful: false, env: ON })).toBe('');
  });

  it('never names the caller’s own words, glue words, or a turn note', () => {
    const echo = [
      caller('The garden project keeps slipping.'),
      ferni('The garden project keeps slipping, huh.'),
      ferni('So the garden project, what is next?'),
    ];
    const glue = [
      ferni('I think it would be about right.'),
      ferni('I think it would be about time.'),
    ];
    const notes = [
      ferni(`${TURN_CONTEXT_HEADER} remember the caller planner notes`),
      ferni(`${TURN_CONTEXT_HEADER} remember the caller planner notes`),
    ];
    expect(named(echo)).toEqual([]);
    expect(named(glue)).toEqual([]);
    expect(named(notes)).toEqual([]);
  });

  it('names at most three, the most recent first', () => {
    const many = [
      'lovely little garden',
      'quiet sunday morning',
      'brave little choice',
      'proper night sleep',
    ];
    const items = [...many, ...many].map((p) => ferni(`What a ${p} plan.`));
    const looped = named(items);
    expect(looped).toHaveLength(3);
    expect(looped[0]).toContain('proper');
  });
});
