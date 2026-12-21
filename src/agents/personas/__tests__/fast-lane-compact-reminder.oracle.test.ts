/**
 * Context-fact oracle for `compactFastLaneReminder` (#4648).
 *
 * `compactFastLaneReminder` only compacts existing turn notes on casual fast-lane turns
 * and never invents or injects new facts.
 */
import { describe, expect, it } from 'vitest';
import { compactFastLaneReminder } from '../fast-lane-compact-reminder.js';

describe('oracle: compactFastLaneReminder', () => {
  it('preserves high-signal Voice cadence and safety notes while dropping low-priority boilerplate', () => {
    const out = compactFastLaneReminder({
      words: 'My cat knocked my coffee mug off the desk.',
      turnNotes: [
        'Voice cadence (warm): aim for 16-24 natural spoken words.',
        'Long background filler '.repeat(80),
      ],
      fullJoined: 'Voice cadence (warm): aim for 16-24 natural spoken words.',
      held: false,
      env: { FAST_LANE_COMPACT_REMINDER: 'on' },
    });
    expect(out).toContain('Voice cadence');
    expect(out.length).toBeLessThan(1200);
  });
});

describe('unknown omitted: compactFastLaneReminder', () => {
  it('emits nothing when turn notes are empty', () => {
    const out = compactFastLaneReminder({
      words: 'Hey there.',
      turnNotes: [],
      fullJoined: '',
      held: false,
      env: { FAST_LANE_COMPACT_REMINDER: 'on' },
    });
    expect(out).toBe('');
  });
});
