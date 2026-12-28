// predicates/self-repair.mjs on a positive and a negative call per shape (#6374).
import { describe, expect, it } from 'vitest';
import { selfRepair } from '../predicates/self-repair.mjs';

const call = (scenario, ...lines) => ({
  scenario,
  turns: lines.map((l) => ({
    who: l.startsWith('u:') ? 'user' : 'agent',
    text: l.slice(2).trim(),
  })),
});

describe('self-repair predicate', () => {
  it('passes a reply that uses the corrected detail', () => {
    const c = call(
      'self-repair-timer',
      'u: Can you set a timer for ten, no wait, fifteen minutes?',
      'a: Fifteen minutes, on.'
    );
    expect(selfRepair(c)).toEqual([]);
  });

  it('fails a reply that uses the detail they took back', () => {
    const c = call(
      'self-repair-timer',
      'u: Can you set a timer for ten, no wait, fifteen minutes?',
      'a: Ten minutes, on.'
    );
    expect(selfRepair(c)).toMatchObject([{ why: 'used the detail they took back' }]);
  });

  it('fails a reply that confirms nothing', () => {
    const c = call(
      'self-repair-day',
      'u: Remind me Tuesday, wait no, Wednesday at noon.',
      'a: Got it.'
    );
    expect(selfRepair(c)).toMatchObject([{ why: 'never confirmed the corrected detail' }]);
  });

  it('reads the correction that comes as its own turn', () => {
    const c = call(
      'self-repair-after-tool',
      'u: Can you set a timer for ten minutes?',
      'a: Ten minutes, on.',
      'u: No wait, make it fifteen.',
      'a: Fifteen it is, I reset it.'
    );
    expect(selfRepair(c)).toEqual([]);
  });

  it('says so when the repair line was never heard', () => {
    const c = call('self-repair-timer', 'u: Can you set a timer?', 'a: Sure.');
    expect(selfRepair(c)).toMatchObject([{ why: 'no caller line with a self-repair was heard' }]);
  });

  it('checks nothing on other scenarios', () => {
    expect(selfRepair(call('long-day', 'u: Ten, no wait, fifteen.', 'a: Ten.'))).toEqual([]);
  });
});
