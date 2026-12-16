import { afterEach, describe, expect, it, vi } from 'vitest';

const logCalls = vi.hoisted(() => [] as Array<{ level: string; args: unknown[] }>);

vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: () => ({
    debug: (...args: unknown[]) => logCalls.push({ level: 'debug', args }),
    info: (...args: unknown[]) => logCalls.push({ level: 'info', args }),
    warn: (...args: unknown[]) => logCalls.push({ level: 'warn', args }),
    error: (...args: unknown[]) => logCalls.push({ level: 'error', args }),
  }),
}));

import { createQuirkBudgetLedger } from '../quirk-budget.js';
import type { PlayfulGateSnapshot } from '../quirk-gate.js';

const STACK_WINDOW_MS = 3_000;
const VOCAL_QUIRK_GAP_MS = 8 * 60 * 1_000;
import {
  evaluateVoicedReaction,
  PostLaughWarmthTracker,
  voicedReactionTriggersEnabled,
} from '../voiced-reaction-triggers.js';

const ENV_OFF = { VOICED_REACTION_TRIGGERS: 'off', QUIRK_BUDGET_V1: 'on' } as const;
const ENV_ON = { VOICED_REACTION_TRIGGERS: 'on', QUIRK_BUDGET_V1: 'on' } as const;
const ENV_ON_NO_BUDGET = { VOICED_REACTION_TRIGGERS: 'on', QUIRK_BUDGET_V1: 'off' } as const;

const OPEN_SNAPSHOT: PlayfulGateSnapshot = {
  state: 'none',
  suppressPlayfulSounds: false,
  suppressCelebrations: false,
  heavyCallSticky: false,
  sessionPlayfulness: 'subtle',
};

const T0 = 1_700_000_000_000;

afterEach(() => {
  logCalls.length = 0;
});

describe('voiced-reaction-triggers: Flag-Off Byte-Identical Parity', () => {
  it('stays strictly off when VOICED_REACTION_TRIGGERS is off or unset', () => {
    expect(voicedReactionTriggersEnabled({})).toBe(false);
    expect(voicedReactionTriggersEnabled(ENV_OFF)).toBe(false);
    expect(voicedReactionTriggersEnabled(ENV_ON)).toBe(true);

    const ledger = createQuirkBudgetLedger();
    const resSurprised = evaluateVoicedReaction({
      at: T0,
      snapshot: OPEN_SNAPSHOT,
      surprised: { pitchRelSt: 4.5, valence: 'bright' },
      budget: ledger,
      env: ENV_OFF,
    });
    expect(resSurprised).toEqual({ trigger: null, reason: 'flag_off' });

    const resSigh = evaluateVoicedReaction({
      at: T0,
      snapshot: OPEN_SNAPSHOT,
      contentSigh: { reliefExhale: true, utterance: 'Whew, finally done!' },
      budget: ledger,
      env: {},
    });
    expect(resSigh).toEqual({ trigger: null, reason: 'flag_off' });

    const tracker = new PostLaughWarmthTracker();
    expect(
      tracker.recordLaughClip({
        at: T0,
        callerLaughDurationMs: 1_500,
        snapshot: OPEN_SNAPSHOT,
        env: ENV_OFF,
      })
    ).toBe(false);
    expect(
      tracker.consume({
        at: T0 + 500,
        snapshot: OPEN_SNAPSHOT,
        env: ENV_ON,
      })
    ).toBe(false);
    expect(logCalls).toHaveLength(0);
  });
});

describe('voiced-reaction-triggers: surprised (Adversarial 1 — Distress Pitch-Jump Trap)', () => {
  it('fires on sudden bright pitch jump >= +3.5 st paired with bright/positive valence', () => {
    for (const valence of [
      'bright',
      'positive',
      'happy',
      'joyful',
      'excited',
      'amused',
      'delighted',
    ]) {
      const res = evaluateVoicedReaction({
        at: T0,
        snapshot: OPEN_SNAPSHOT,
        surprised: { pitchRelSt: 3.5, valence },
        env: ENV_ON_NO_BUDGET,
      });
      expect(res).toEqual({ trigger: 'surprised', reason: 'ok', budgetCategory: 'surprised' });
    }
  });

  it('rejects pitch jumps below +3.5 st or non-finite values', () => {
    for (const pitchRelSt of [
      3.49,
      2.0,
      0,
      -4.0,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      undefined,
    ]) {
      const res = evaluateVoicedReaction({
        at: T0,
        snapshot: OPEN_SNAPSHOT,
        surprised: { pitchRelSt, valence: 'bright' },
        env: ENV_ON_NO_BUDGET,
      });
      expect(res.trigger).toBeNull();
    }
  });

  it('NEVER fires on +4.5 st with tense, distressed, heavy, neutral, or missing valence', () => {
    for (const valence of [
      'tense',
      'distressed',
      'sad',
      'anxious',
      'fearful',
      'scared',
      'angry',
      'grief',
      'heavy',
      'negative',
      'panicked',
      'stressed',
      'neutral',
      '',
      undefined,
    ]) {
      const res = evaluateVoicedReaction({
        at: T0,
        snapshot: OPEN_SNAPSHOT,
        surprised: { pitchRelSt: 4.5, valence },
        env: ENV_ON_NO_BUDGET,
      });
      expect(res.trigger).toBeNull();
    }

    // Explicit tense/distressed booleans override even a bright valence label.
    expect(
      evaluateVoicedReaction({
        at: T0,
        snapshot: OPEN_SNAPSHOT,
        surprised: { pitchRelSt: 4.5, valence: 'bright', tense: true },
        env: ENV_ON_NO_BUDGET,
      })
    ).toEqual({ trigger: null, reason: 'tense_or_distressed' });

    expect(
      evaluateVoicedReaction({
        at: T0,
        snapshot: OPEN_SNAPSHOT,
        surprised: { pitchRelSt: 4.5, valence: 'bright', distressed: true },
        env: ENV_ON_NO_BUDGET,
      })
    ).toEqual({ trigger: null, reason: 'tense_or_distressed' });
  });

  it('NEVER fires on +4.5 st bright valence when quirksAllowed() blocks (state !== none, heavyCallSticky, suppressed, missing)', () => {
    const blockedSnapshots: Array<PlayfulGateSnapshot | null | undefined> = [
      null,
      undefined,
      { ...OPEN_SNAPSHOT, state: 'watch' },
      { ...OPEN_SNAPSHOT, state: 'elevated' },
      { ...OPEN_SNAPSHOT, state: 'acute' },
      { ...OPEN_SNAPSHOT, state: 'post_crisis_deescalation' },
      { ...OPEN_SNAPSHOT, state: undefined },
      { ...OPEN_SNAPSHOT, heavyCallSticky: true },
      { ...OPEN_SNAPSHOT, suppressPlayfulSounds: true },
      { ...OPEN_SNAPSHOT, suppressCelebrations: true },
      { ...OPEN_SNAPSHOT, sessionPlayfulness: 'quiet' },
    ];
    for (const snapshot of blockedSnapshots) {
      const res = evaluateVoicedReaction({
        at: T0,
        snapshot,
        surprised: { pitchRelSt: 4.5, valence: 'bright' },
        env: ENV_ON_NO_BUDGET,
      });
      expect(res).toEqual({ trigger: null, reason: 'gate_blocked' });
    }
  });
});

describe('voiced-reaction-triggers: content-sigh', () => {
  it('fires on caller relief exhale + relaxed completion cue', () => {
    const phrases = [
      'Whew, finally done with that project.',
      'What a relief, we made it.',
      'Weight off my shoulders.',
      "So glad that's over.",
      'That went really well.',
    ];
    for (const utterance of phrases) {
      const res = evaluateVoicedReaction({
        at: T0,
        snapshot: OPEN_SNAPSHOT,
        contentSigh: { reliefExhale: true, utterance },
        env: ENV_ON_NO_BUDGET,
      });
      expect(res).toEqual({
        trigger: 'content-sigh',
        reason: 'ok',
        budgetCategory: 'content_sigh',
      });
    }

    // Explicit pre-classified completion flag also qualifies.
    expect(
      evaluateVoicedReaction({
        at: T0,
        snapshot: OPEN_SNAPSHOT,
        contentSigh: { reliefExhale: true, relaxedCompletion: true },
        env: ENV_ON_NO_BUDGET,
      })
    ).toEqual({ trigger: 'content-sigh', reason: 'ok', budgetCategory: 'content_sigh' });
  });

  it('requires BOTH relief exhale and relaxed completion without distress', () => {
    expect(
      evaluateVoicedReaction({
        at: T0,
        snapshot: OPEN_SNAPSHOT,
        contentSigh: { reliefExhale: false, utterance: 'Whew, finally done!' },
        env: ENV_ON_NO_BUDGET,
      }).trigger
    ).toBeNull();

    expect(
      evaluateVoicedReaction({
        at: T0,
        snapshot: OPEN_SNAPSHOT,
        contentSigh: { reliefExhale: true, utterance: 'Let us check Tuesday.' },
        env: ENV_ON_NO_BUDGET,
      }).trigger
    ).toBeNull();

    expect(
      evaluateVoicedReaction({
        at: T0,
        snapshot: OPEN_SNAPSHOT,
        contentSigh: {
          reliefExhale: true,
          utterance: 'Finally done, I am so overwhelmed and scared.',
        },
        env: ENV_ON_NO_BUDGET,
      }).trigger
    ).toBeNull();

    expect(
      evaluateVoicedReaction({
        at: T0,
        snapshot: OPEN_SNAPSHOT,
        contentSigh: { reliefExhale: true, relaxedCompletion: true, valence: 'distressed' },
        env: ENV_ON_NO_BUDGET,
      })
    ).toEqual({ trigger: null, reason: 'tense_or_distressed' });
  });

  it('respects QuirkBudgetLedger cooldown, anti-stacking window, cap, and mute', () => {
    const ledger = createQuirkBudgetLedger();
    // Adjacent backchannel within STACK_WINDOW_MS (3,000ms) blocks.
    ledger.recordAdjacentEvent('backchannel', T0);
    expect(
      evaluateVoicedReaction({
        at: T0 + STACK_WINDOW_MS - 1,
        snapshot: OPEN_SNAPSHOT,
        contentSigh: { reliefExhale: true, relaxedCompletion: true },
        budget: ledger,
        env: ENV_ON,
      })
    ).toEqual({ trigger: null, reason: 'budget_blocked', budgetCategory: 'content_sigh' });

    // After stack window passes, allowed.
    const t1 = T0 + STACK_WINDOW_MS;
    expect(
      evaluateVoicedReaction({
        at: t1,
        snapshot: OPEN_SNAPSHOT,
        contentSigh: { reliefExhale: true, relaxedCompletion: true },
        budget: ledger,
        env: ENV_ON,
      })
    ).toEqual({ trigger: 'content-sigh', reason: 'ok', budgetCategory: 'content_sigh' });

    // Consume slot 1, then check 8-minute cooldown blocks surprised.
    expect(
      ledger.tryAcquire({ category: 'content_sigh', now: t1, snapshot: OPEN_SNAPSHOT, env: ENV_ON })
        .allowed
    ).toBe(true);
    expect(
      evaluateVoicedReaction({
        at: t1 + VOCAL_QUIRK_GAP_MS - 1,
        snapshot: OPEN_SNAPSHOT,
        surprised: { pitchRelSt: 4.0, valence: 'bright' },
        budget: ledger,
        env: ENV_ON,
      })
    ).toEqual({ trigger: null, reason: 'budget_blocked', budgetCategory: 'surprised' });
  });
});

describe('voiced-reaction-triggers: PostLaughWarmthTracker (One-Shot <= 2,000 ms)', () => {
  it('arms only for sustained caller laughter > 1.0 s and fires strictly once within <= 2,000 ms', () => {
    const tracker = new PostLaughWarmthTracker();

    // Boundary: 1,000 ms does NOT arm (must be strictly > 1.0 s).
    expect(
      tracker.recordLaughClip({
        at: T0,
        callerLaughDurationMs: 1_000,
        snapshot: OPEN_SNAPSHOT,
        env: ENV_ON,
      })
    ).toBe(false);

    // 1,001 ms arms.
    expect(
      tracker.recordLaughClip({
        at: T0,
        callerLaughDurationMs: 1_001,
        snapshot: OPEN_SNAPSHOT,
        env: ENV_ON,
      })
    ).toBe(true);

    // Exact boundary: 2,000 ms still fires, and strictly clears (one-shot).
    expect(tracker.consume({ at: T0 + 2_000, snapshot: OPEN_SNAPSHOT, env: ENV_ON })).toBe(true);
    expect(tracker.consume({ at: T0 + 2_000, snapshot: OPEN_SNAPSHOT, env: ENV_ON })).toBe(false);

    // Re-arm and expire past 2,000 ms.
    expect(
      tracker.recordLaughClip({
        at: T0 + 5_000,
        callerLaughDurationMs: 1_400,
        snapshot: OPEN_SNAPSHOT,
        env: ENV_ON,
      })
    ).toBe(true);
    expect(tracker.consume({ at: T0 + 7_001, snapshot: OPEN_SNAPSHOT, env: ENV_ON })).toBe(false);
  });

  it('fails closed and clears if gate becomes blocked before consume', () => {
    const tracker = new PostLaughWarmthTracker();
    expect(
      tracker.recordLaughClip({
        at: T0,
        callerLaughDurationMs: 1_600,
        snapshot: OPEN_SNAPSHOT,
        env: ENV_ON,
      })
    ).toBe(true);

    // Gate transitions to watch -> consume fails closed AND clears the armed window.
    expect(
      tracker.consume({
        at: T0 + 400,
        snapshot: { ...OPEN_SNAPSHOT, state: 'watch' },
        env: ENV_ON,
      })
    ).toBe(false);
    expect(tracker.consume({ at: T0 + 500, snapshot: OPEN_SNAPSHOT, env: ENV_ON })).toBe(false);
  });
});

describe('voiced-reaction-triggers: Zero-PII Logger-Spy Proof', () => {
  it('never logs caller transcript text or personal details across match, block, or warmth flows', () => {
    const canaries = ['Kowalski', '8900', '412 Elm Street', 'tax audit', 'John Doe', 'biopsy'];

    evaluateVoicedReaction({
      at: T0,
      snapshot: OPEN_SNAPSHOT,
      contentSigh: {
        reliefExhale: true,
        utterance: "Whew, finally done with Dr. Kowalski's $8900 tax audit at 412 Elm Street!",
      },
      env: ENV_ON_NO_BUDGET,
    });
    evaluateVoicedReaction({
      at: T0,
      snapshot: OPEN_SNAPSHOT,
      surprised: { pitchRelSt: 4.5, valence: 'distressed', distressed: true },
      contentSigh: {
        reliefExhale: true,
        utterance: "Finally done worrying about John Doe's biopsy",
      },
      env: ENV_ON_NO_BUDGET,
    });

    const tracker = new PostLaughWarmthTracker();
    tracker.recordLaughClip({
      at: T0,
      callerLaughDurationMs: 1_800,
      snapshot: OPEN_SNAPSHOT,
      env: ENV_ON,
    });
    tracker.consume({ at: T0 + 300, snapshot: OPEN_SNAPSHOT, env: ENV_ON });

    expect(logCalls.length).toBeGreaterThan(0);
    const serialized = JSON.stringify(logCalls);
    for (const token of canaries) {
      expect(serialized).not.toContain(token);
    }
  });
});
