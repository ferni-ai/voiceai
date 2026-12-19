import { describe, expect, it } from 'vitest';
import { compactFastLaneReminder } from '../../personas/fast-lane-compact-reminder.js';
import { BreathValleyBackchannelArbiter } from '../breath-valley-backchannel.js';
import { buildHumanDelightCue } from '../human-delight-engine.js';

describe('Frontier v17 — Sub-Second Fast-Lane Compact Reminder, Zero-Step-On Valley & Human Delight Texture', () => {
  it('compacts verbose boilerplate on safe casual fast-lane turns while failing closed on crisis/tool/guard turns', () => {
    const turnNotes = [
      'You are Ferni, speaking warmly.',
      'Current time is 2:10 PM.',
      `First call instructions: ${'x'.repeat(2400)}`,
      `Team directory overview: ${'y'.repeat(1800)}`,
      'Voice cadence (warm): aim for 16-28 words.',
      'Human delight: Add a touch of cozy mischief.',
    ];
    const fullJoined = turnNotes.join(' ');
    expect(fullJoined.length).toBeGreaterThan(4000);

    // Flag off -> unchanged
    expect(
      compactFastLaneReminder({
        words: 'my cat knocked water onto my keyboard again',
        turnNotes,
        fullJoined,
        held: false,
        env: { FAST_LANE_COMPACT_REMINDER: 'off' },
      })
    ).toBe(fullJoined);

    // Flag on + casual chit-chat -> compacted under 1100 chars preserving priority notes
    const compacted = compactFastLaneReminder({
      words: 'my cat knocked water onto my keyboard again',
      turnNotes,
      fullJoined,
      held: false,
      env: { FAST_LANE_COMPACT_REMINDER: 'on' },
    });
    expect(compacted.length).toBeLessThanOrEqual(1100);
    expect(compacted).toContain('You are Ferni');
    expect(compacted).toContain('Voice cadence');
    expect(compacted).toContain('Human delight');

    // Tool request -> fail closed (full reminder untouched)
    expect(
      compactFastLaneReminder({
        words: 'set a timer for ten minutes',
        turnNotes,
        fullJoined,
        held: false,
        env: { FAST_LANE_COMPACT_REMINDER: 'on' },
      })
    ).toBe(fullJoined);

    // Held/crisis turn -> fail closed
    expect(
      compactFastLaneReminder({
        words: 'my cat knocked water onto my keyboard again',
        turnNotes,
        fullJoined,
        held: true,
        env: { FAST_LANE_COMPACT_REMINDER: 'on' },
      })
    ).toBe(fullJoined);

    // Safety/privacy/guest guard note present -> fail closed
    const withGuard = [
      ...turnNotes,
      'Room guest present: unverified speaker privacy guard active.',
    ];
    const joinedGuard = withGuard.join(' ');
    expect(
      compactFastLaneReminder({
        words: 'my cat knocked water onto my keyboard again',
        turnNotes: withGuard,
        fullJoined: joinedGuard,
        held: false,
        env: { FAST_LANE_COMPACT_REMINDER: 'on' },
      })
    ).toBe(joinedGuard);
  });

  it('blocks Rust breath-valley backchannels on imminent VAP turn shifts and aborts clips if caller resumes within 320 ms post-fire', () => {
    const arbiter = new BreathValleyBackchannelArbiter('ferni');
    const valleyReport = {
      silenceMs: 200,
      voicedMs: 2200,
      energyTrendDbPerS: -5,
      hasTrailingInhale: true,
      isDoubleTalk: false,
    };

    // Imminent VAP turn-shift (>= 0.55) blocks arming
    const blocked = arbiter.observeFrame({
      report: valleyReport,
      nowMs: 1000,
      agentSpeaking: false,
      vapEndProb: 0.72,
    });
    expect(blocked.action).toBe('skip');
    expect(blocked.reason).toBe('vap_turn_shift_imminent');

    // Safe valley arms at t=1000 and fires at t=1100
    const armed = arbiter.observeFrame({
      report: valleyReport,
      nowMs: 1000,
      agentSpeaking: false,
      vapEndProb: 0.2,
    });
    expect(armed.reason).toBe('armed_in_breath_valley');

    const fired = arbiter.observeFrame({
      report: { ...valleyReport, silenceMs: 260 },
      nowMs: 1100,
      agentSpeaking: false,
      vapEndProb: 0.2,
    });
    expect(fired.action).toBe('fire');
    expect(fired.token).toBe('Mm');

    // Caller resumes speaking 120 ms AFTER firing -> immediately emits abort_resumed to cancel clip!
    const aborted = arbiter.observeFrame({
      report: { ...valleyReport, silenceMs: 0 },
      nowMs: 1220,
      agentSpeaking: false,
      vapEndProb: 0.1,
    });
    expect(aborted.action).toBe('abort_resumed');
    expect(aborted.reason).toBe('caller_resumed_post_fire');
  });

  it('weaves organic spoken thinking markers and persona flair into HUMAN_DELIGHT_PRESENCE cues', () => {
    const ferniCue = buildHumanDelightCue({
      personaId: 'ferni',
      mood: 'playful',
      turnIndex: 2,
      transcript: 'my cat knocked water onto my keyboard again',
      env: { HUMAN_DELIGHT_PRESENCE: 'on' },
    });
    expect(ferniCue).toContain('hmm,');
    expect(ferniCue).toContain('honoring the turn length budget');

    const mayaCue = buildHumanDelightCue({
      personaId: 'maya-santos',
      mood: 'casual',
      turnIndex: 1,
      transcript: 'she said yes on the hike',
      env: { HUMAN_DELIGHT_PRESENCE: 'on' },
    });
    expect(mayaCue).toContain('Wait, no way');
    expect(mayaCue).toContain('matching the turn length budget');
    expect(mayaCue).not.toContain('hmm,');

    // Heavy mood still stays null (never force levity)
    expect(
      buildHumanDelightCue({
        personaId: 'ferni',
        mood: 'heavy',
        turnIndex: 2,
        transcript: 'I had a really hard day',
        env: { HUMAN_DELIGHT_PRESENCE: 'on' },
      })
    ).toBeNull();
  });
});
