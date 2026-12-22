import { describe, expect, it } from 'vitest';
import { followUpsRule } from '../follow-up-wording.js';

describe('followUpsRule', () => {
  it('asks for follow-ups without the caller in the third person when on', () => {
    const rule = followUpsRule({ FOLLOW_UP_WORDING: 'on' });
    expect(rule).toMatch(/^followUps: only what a close friend/);
    expect(rule).toContain('never "he", "she", "they", "the user" or "the caller"');
  });

  it('is the line as before when off', () => {
    expect(followUpsRule({})).toBe(
      'followUps: only what a close friend would ask about next time (a plan, an event, a worry, a person). Never routine daily life (sleep, meals, chores, a run). Use [] when nothing qualifies.'
    );
  });
});
